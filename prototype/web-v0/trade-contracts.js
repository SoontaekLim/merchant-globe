(function(global){
  'use strict';
  const Core=typeof module!=='undefined'&&module.exports?require('./game-core.js'):global.MerchantGlobeCore;
  if(!Core)throw Error('경제 상품 및 도시 정의가 필요합니다.');
  const RULE_VERSION='delivery-v1';
  const WINDOW_DAYS=7, HISTORY_LIMIT=16, BASIC_CAPACITY=20;
  const REWARD_PLANS=Object.freeze({A:Object.freeze({percent:5,cap:600}),B:Object.freeze({percent:10,cap:1200})});
  const cities=Object.keys(Core.CITIES).sort();
  const products=Core.PRODUCTS.slice().sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const knownCity=id=>typeof id==='string'&&cities.includes(id);
  const knownProduct=id=>products.find(p=>p.id===id);
  function integer(v,label,min=0,max=Number.MAX_SAFE_INTEGER){
    if(!Number.isSafeInteger(v)||v<min||v>max)throw Error(label+' 값이 올바르지 않습니다.');
    return v;
  }
  function validSeed(seed){
    if(!(typeof seed==='string'&&seed.length>0||Number.isFinite(seed)))throw Error('의뢰 시드가 올바르지 않습니다.');
    return seed;
  }
  function validPlan(plan){
    if(typeof plan!=='string'||!Object.hasOwn(REWARD_PLANS,plan))throw Error('의뢰 보상 후보가 올바르지 않습니다.');
    return plan;
  }
  function dayNumber(day){return integer(day,'게임일',1,Number.MAX_SAFE_INTEGER-8);}
  function windowOf(day){return Math.floor((dayNumber(day)-1)/WINDOW_DAYS);}
  // Separate deterministic hash; never calls the economy RNG or price functions.
  function hash(parts){
    const str=JSON.stringify(parts);let h=2166136261;
    for(let i=0;i<str.length;i++)h=Math.imul(h^str.charCodeAt(i),16777619);
    h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);return (h^(h>>>16))>>>0;
  }
  function rewardFor(productId,qty,plan){
    const p=knownProduct(productId),rule=REWARD_PLANS[validPlan(plan)];
    if(!p)throw Error('의뢰 상품이 올바르지 않습니다.');
    integer(qty,'납품 수량',3,Math.min(8,Math.floor(BASIC_CAPACITY/(p.cargoSize||1))));
    return Math.min(rule.cap,Math.round(p.basePrice*qty*rule.percent/1000)*10);
  }
  // Choose only direct origin/destination/product pairs with either a source
  // production identity or a destination consumption identity. Static definitions.
  function offerFor(seed,day,originId,plan='A'){
    validSeed(seed);validPlan(plan);
    if(!knownCity(originId))throw Error('의뢰 발행 도시가 올바르지 않습니다.');
    const issueWindow=windowOf(day),pairs=[];
    for(const destinationId of cities){
      const route=Core.ROUTES[originId]?.[destinationId];
      if(destinationId===originId||!route)continue;
      for(const p of products){
        if((Core.CITIES[originId].production?.[p.id]||1)>1||
           (Core.CITIES[destinationId].consumption?.[p.id]||1)>1){
          pairs.push({destinationId,productId:p.id,baseRouteDays:route[1],cargoSize:p.cargoSize||1});
        }
      }
    }
    if(!pairs.length)throw Error('가능한 의뢰가 없습니다.');
    // Same task in A/B, so only the reward differs in paired experiments.
    const key=[RULE_VERSION,seed,issueWindow,originId];
    const pair=pairs[hash([...key,'pair'])%pairs.length];
    const maxQty=Math.min(8,Math.floor(BASIC_CAPACITY/pair.cargoSize));
    const targetQty=3+hash([...key,'qty'])%(maxQty-2);
    return Object.freeze({id:[RULE_VERSION,plan,issueWindow,originId,hash([...key,'id']).toString(16)].join(':'),
      ruleVersion:RULE_VERSION,issueWindow,originId,destinationId:pair.destinationId,productId:pair.productId,
      baseRouteDays:pair.baseRouteDays,targetQty,reward:rewardFor(pair.productId,targetQty,plan)});
  }
  function createState({seed,day=1,rewardPlan='A'}={}){
    return Object.freeze({ruleVersion:RULE_VERSION,seed:validSeed(seed),rewardPlan:validPlan(rewardPlan),day:dayNumber(day),
      lastAcceptedWindow:-1,active:null,completed:0,failed:0,totalReward:0,history:Object.freeze([])});
  }
  function finish(state,status,day){
    const a=state.active;
    if(!a)throw Error('진행 중 의뢰가 없습니다.');
    const reward=status==='completed'?a.offer.reward:0;
    const record=Object.freeze({offer:a.offer,acceptedDay:a.acceptedDay,deadlineDay:a.deadlineDay,
      deliveredQty:a.deliveredQty,status,endedDay:day,reward});
    return Object.freeze({...state,active:null,completed:integer(state.completed+Number(status==='completed'),'완료 횟수'),
      failed:integer(state.failed+Number(status!=='completed'),'실패 횟수'),totalReward:integer(state.totalReward+reward,'누적 보상'),
      history:Object.freeze([record,...state.history].slice(0,HISTORY_LIMIT))});
  }
  function advance(state,day){
    dayNumber(day);
    if(day<state.day)throw Error('의뢰 날짜를 되돌릴 수 없습니다.');
    if(day===state.day)return state;
    let next=Object.freeze({...state,day});
    // A long offline gap has the same expiry date as daily ticks.
    if(next.active&&day>next.active.deadlineDay)next=finish(next,'expired',next.active.deadlineDay+1);
    return next;
  }
  function availableOffer(state,{day=state.day,cityId,inTransit=false}={}){
    if(!knownCity(cityId)||typeof inTransit!=='boolean')throw Error('의뢰 위치가 올바르지 않습니다.');
    const next=advance(state,day);
    if(inTransit||next.active||next.lastAcceptedWindow===windowOf(day))return null;
    return offerFor(next.seed,day,cityId,next.rewardPlan);
  }
  // Pure transitions. A trusted session calls buy/sell ONLY after a successful
  // economy action, once, with its actual quantity and post-trade holding.
  // This module does not mutate cash, inventory, market, game clock or RNG.
  // It returns the reward delta for the caller to apply atomically in that action.
  function transition(state,event){
    if(!event||!['tick','accept','abandon','buy','sell'].includes(event.type))throw Error('알 수 없는 의뢰 행동입니다.');
    const next=advance(state,event.day);
    const result=(s,reward=0)=>Object.freeze({state:s,reward});
    if(event.type==='tick')return result(next);
    if(!knownCity(event.cityId)||event.inTransit!==false)throw Error('정박 중에만 의뢰 행동이 가능합니다.');
    if(event.type==='accept'){
      const offer=availableOffer(next,{cityId:event.cityId});
      if(!offer||event.offerId!==offer.id)throw Error('수락 가능한 의뢰가 아닙니다.');
      return result(Object.freeze({...next,lastAcceptedWindow:offer.issueWindow,
        active:Object.freeze({offer,acceptedDay:next.day,deadlineDay:dayNumber(next.day+offer.baseRouteDays+4),
          eligibleQty:0,deliveredQty:0})}));
    }
    if(event.type==='abandon'){
      if(!next.active||event.offerId!==next.active.offer.id)throw Error('포기할 의뢰가 없습니다.');
      return result(finish(next,'abandoned',next.day));
    }
    const p=knownProduct(event.productId);
    if(!p)throw Error('거래 상품이 올바르지 않습니다.');
    const qty=integer(event.qty,'실제 거래 수량',1,9999);
    const heldAfter=integer(event.heldAfter,'실제 거래 후 보유량');
    const before=integer(event.type==='buy'?heldAfter-qty:heldAfter+qty,'실제 거래 전 보유량');
    const a=next.active;
    if(!a||p.id!==a.offer.productId)return result(next);
    if(a.eligibleQty>before)throw Error('납품 자격이 실제 보유량을 초과합니다.');
    let eligibleQty=a.eligibleQty,deliveredQty=a.deliveredQty;
    if(event.type==='buy'){
      if(event.cityId===a.offer.originId)eligibleQty=integer(eligibleQty+qty,'납품 자격');
    }else{
      const used=Math.min(qty,eligibleQty);eligibleQty-=used;
      if(event.cityId===a.offer.destinationId)deliveredQty=Math.min(a.offer.targetQty,deliveredQty+used);
    }
    if(eligibleQty>heldAfter)throw Error('납품 자격이 실제 보유량을 초과합니다.');
    const updated=Object.freeze({...next,active:Object.freeze({...a,eligibleQty,deliveredQty})});
    return deliveredQty===a.offer.targetQty?result(finish(updated,'completed',next.day),a.offer.reward):result(updated);
  }
  const api=Object.freeze({RULE_VERSION,WINDOW_DAYS,HISTORY_LIMIT,REWARD_PLANS,windowOf,rewardFor,offerFor,createState,availableOffer,transition});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  global.MerchantGlobeContracts=api;
})(typeof window!=='undefined'?window:globalThis);

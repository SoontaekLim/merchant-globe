'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Core=require('../game-core.js');
const C=require('../trade-contracts.js');
function test(n,f){f();console.log('✓ '+n);}
const start=(seed='contracts-test',plan='A',day=1)=>C.createState({seed,rewardPlan:plan,day});
const event=(s,type,fields={})=>C.transition(s,{type,day:s.day,cityId:'seoul',inTransit:false,...fields});
const accept=(s,cityId='seoul')=>event(s,'accept',{cityId,offerId:C.availableOffer(s,{cityId}).id}).state;
const trade=(s,type,cityId,qty,heldAfter,day=s.day,productId=s.active?.offer.productId||'rice')=>event(s,type,{cityId,qty,heldAfter,day,productId});
const plain=x=>JSON.parse(JSON.stringify(x));
test('발행은 동일 시드/도시/구간에서 결정적이고 모든 후보가 실제 상품·직항·기본 용량 범위에 있다',()=>{
  const seen=new Set(),routes=new Set();
  for(let i=0;i<100;i++)for(const city of Object.keys(Core.CITIES))for(const day of [1,8,15,365]){
    const a=C.offerFor('offer-'+i,day,city),b=C.offerFor('offer-'+i,day,city,'B');
    assert.deepEqual(a,C.offerFor('offer-'+i,day,city));
    assert.deepEqual(a,C.offerFor('offer-'+i,Math.floor((day-1)/7)*7+7,city));
    const {id:aid,reward:ar,...restA}=a,{id:bid,reward:br,...restB}=b;
    assert.deepEqual(restA,restB);assert.notEqual(aid,bid);assert.ok(br>=ar);
    assert.notEqual(a.destinationId,city);
    assert.equal(a.baseRouteDays,Core.ROUTES[city][a.destinationId][1]);
    const p=Core.PRODUCTS.find(x=>x.id===a.productId);assert.ok(p);
    assert.ok(a.targetQty>=3&&a.targetQty<=8&&a.targetQty*p.cargoSize<=20);
    assert.ok((Core.CITIES[city].production?.[p.id]||1)>1||(Core.CITIES[a.destinationId].consumption?.[p.id]||1)>1);
    seen.add(p.id);routes.add(city+'->'+a.destinationId);
  }
  assert.ok(seen.size>=8);assert.ok(routes.size>=15);
  assert.notEqual(C.offerFor('x',1,'seoul').id,C.offerFor('x',8,'seoul').id);
  assert.equal(C.windowOf(7),0);assert.equal(C.windowOf(8),1);
});
test('보상 후보 A/B 반올림과 상한 및 잘못된 입력 거부',()=>{
  assert.equal(C.rewardFor('rice',5,'A'),160);assert.equal(C.rewardFor('rice',5,'B'),310);
  assert.equal(C.rewardFor('ginseng',5,'A'),480);assert.equal(C.rewardFor('ginseng',5,'B'),950);
  assert.equal(C.rewardFor('ginseng',8,'A'),600);assert.equal(C.rewardFor('ginseng',8,'B'),1200);
  for(const f of [()=>C.rewardFor('rice',2,'A'),()=>C.rewardFor('rice',9,'B'),()=>C.rewardFor('bad',5,'A'),
    ()=>C.createState({seed:''}),()=>C.createState({seed:'x',rewardPlan:'bad'}),()=>C.offerFor('x',0,'seoul'),()=>C.offerFor('x',1,'bad')])assert.throws(f);
});
test('수락 전 재고 제외 및 잘못된 도시·오래된 후보·운송 중·중복 수락 거부',()=>{
  const s=start(),offer=C.availableOffer(s,{cityId:'seoul'}),before=plain(s);
  for(const fields of [{cityId:'busan',offerId:offer.id},{offerId:offer.id,inTransit:true},{offerId:'fake'},{day:8,offerId:offer.id}]){
    assert.throws(()=>event(s,'accept',fields));assert.deepEqual(s,before);
  }
  const pre=trade(s,'buy','seoul',5,5,1,offer.productId).state;
  const a=accept(pre);assert.equal(a.active.eligibleQty,0);assert.equal(a.active.deliveredQty,0);
  assert.equal(a.active.deadlineDay,1+offer.baseRouteDays+4);
  assert.equal(C.availableOffer(a,{cityId:'busan'}),null);
  assert.throws(()=>event(a,'accept',{offerId:offer.id}));
  assert.equal(C.availableOffer(s,{cityId:'seoul',inTransit:true}),null);
});
test('부분 납품, 혼합 재고, 다른 도시 판매, 목적지 재매입 및 초과 판매의 회계',()=>{
  let s=accept(start());const o=s.active.offer;
  const other=Object.keys(Core.CITIES).find(x=>x!==o.originId&&x!==o.destinationId);
  let held=3; // pre-existing goods do not qualify.
  s=trade(s,'buy',o.originId,o.targetQty,held+=o.targetQty).state;
  assert.equal(s.active.eligibleQty,o.targetQty);
  s=trade(s,'sell',other,1,--held).state;assert.equal(s.active.deliveredQty,0);assert.equal(s.active.eligibleQty,o.targetQty-1);
  s=trade(s,'buy',o.destinationId,1,++held).state;assert.equal(s.active.eligibleQty,o.targetQty-1);
  let r=trade(s,'sell',o.destinationId,1,--held);s=r.state;
  assert.equal(r.reward,0);assert.equal(s.active.deliveredQty,1);
  r=trade(s,'sell',o.destinationId,held,0);s=r.state;
  assert.equal(r.reward,0);assert.equal(s.active.deliveredQty,o.targetQty-1);assert.equal(s.active.eligibleQty,0);
  s=trade(s,'buy',o.originId,2,2).state;
  r=trade(s,'sell',o.destinationId,2,0,s.active.deadlineDay);s=r.state;
  assert.equal(r.reward,o.reward);assert.equal(s.totalReward,o.reward);assert.equal(s.completed,1);assert.equal(s.active,null);
  assert.equal(s.history[0].deliveredQty,o.targetQty);assert.equal(s.history[0].status,'completed');
  r=trade(s,'sell',o.destinationId,1,0,s.day,o.productId);assert.equal(r.reward,0);assert.equal(r.state.totalReward,o.reward);
});
test('목적지에서 수락 상품 재매입만으로 납품 보상을 생성할 수 없다',()=>{
  let s=accept(start('resell'));const o=s.active.offer;
  s=trade(s,'buy',o.destinationId,o.targetQty,o.targetQty).state;
  const r=trade(s,'sell',o.destinationId,o.targetQty,0);
  assert.equal(r.reward,0);assert.equal(r.state.active.deliveredQty,0);
});
test('기한 경계와 장기 오프라인 만료가 동일하며 구간 내 재수락을 금지한다',()=>{
  let s=accept(start('expiry'));const o=s.active.offer,deadline=s.active.deadlineDay;
  s=trade(s,'buy',o.originId,o.targetQty,o.targetQty).state;
  const valid=trade(s,'sell',o.destinationId,o.targetQty,0,deadline);assert.equal(valid.reward,o.reward);
  const late=trade(s,'sell',o.destinationId,o.targetQty,0,deadline+1);assert.equal(late.reward,0);assert.equal(late.state.failed,1);
  const far=event(s,'tick',{day:1000}).state;
  let daily=s;for(let day=2;day<=1000;day++)daily=event(daily,'tick',{day}).state;
  assert.deepEqual(far,daily);assert.equal(far.history[0].endedDay,deadline+1);
  assert.equal(far.totalReward,0);assert.equal(far.active,null);
  assert.ok(C.availableOffer(far,{cityId:'osaka'}));
  const abandon=event(s,'abandon',{offerId:o.id}).state;
  assert.equal(abandon.failed,1);assert.equal(abandon.totalReward,0);
  assert.equal(C.availableOffer(abandon,{cityId:'busan'}),null);
  assert.throws(()=>event(abandon,'accept',{cityId:'seoul',offerId:o.id}));
  assert.ok(C.availableOffer(abandon,{day:8,cityId:'seoul'}));
});
test('잘못된 거래 알림 및 날짜 거부는 원본 상태를 수정하지 않는다',()=>{
  let s=accept(start());const o=s.active.offer;s=trade(s,'buy',o.originId,2,2).state;
  const before=plain(s);
  for(const f of [
    ()=>event(s,'buy',{productId:o.productId,qty:0,heldAfter:2}),
    ()=>event(s,'sell',{productId:o.productId,qty:1,heldAfter:0}),
    ()=>event(s,'buy',{productId:o.productId,qty:2,heldAfter:1}),
    ()=>event(s,'sell',{productId:'bad',qty:1,heldAfter:1}),
    ()=>event(s,'sell',{productId:o.productId,qty:1,heldAfter:1,inTransit:true}),
    ()=>event(s,'tick',{day:0}),()=>event(s,'abandon',{offerId:'fake'})]){
    assert.throws(f);assert.deepEqual(s,before);
  }
  assert.ok(Object.isFrozen(s)&&Object.isFrozen(s.active)&&Object.isFrozen(s.active.offer)&&Object.isFrozen(s.history));
});
test('활성 의뢰가 다음 구간까지 계속되면 새 수락 금지 및 종료 후 현재 구간에서만 발행',()=>{
  let s=accept(start('cross-window','B',7));const o=s.active.offer;
  s=event(s,'tick',{day:8}).state;assert.equal(C.availableOffer(s,{cityId:'seoul'}),null);
  s=event(s,'abandon',{offerId:o.id}).state;
  const next=accept(s);assert.equal(next.lastAcceptedWindow,1);
  assert.equal(next.active.acceptedDay,8);
});
test('최근 이력은 제한되지만 완료·실패·보상 누계는 유지된다',()=>{
  let s=start('bounded'),expected=0;
  for(let i=0;i<40;i++){
    s=event(s,'tick',{day:1+i*14}).state;s=accept(s);const o=s.active.offer;
    if(i%2===0){s=trade(s,'buy',o.originId,o.targetQty,o.targetQty).state;
      const r=trade(s,'sell',o.destinationId,o.targetQty,0,s.day+o.baseRouteDays);s=r.state;expected+=o.reward;
    }else s=event(s,'abandon',{offerId:o.id}).state;
  }
  assert.equal(s.completed,20);assert.equal(s.failed,20);assert.equal(s.totalReward,expected);
  assert.equal(s.history.length,C.HISTORY_LIMIT);assert.equal(s.history[0].status,'abandoned');
});
test('의뢰 조회와 미연결 상태 전이는 실제 경제 체크포인트와 난수를 변경하지 않는다',()=>{
  const g=new Core.GameV091({seed:'isolation'}),before=g.exportCheckpoint();
  let s=accept(start('isolation'));
  for(const cityId of Object.keys(Core.CITIES))C.offerFor('isolation',1,cityId,'B');
  s=event(s,'abandon',{offerId:s.active.offer.id}).state;
  assert.deepEqual(g.exportCheckpoint(),before);assert.equal(s.totalReward,0);
});
test('브라우저 전역 모듈과 Node 모듈의 발행·상태 전이가 일치한다',()=>{
  const ctx=vm.createContext({});ctx.window=ctx;
  for(const file of ['game-core.js','trade-contracts.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),ctx);
  const B=ctx.MerchantGlobeContracts;
  const a=start('browser','B'),b=B.createState({seed:'browser',rewardPlan:'B'});
  const o=C.availableOffer(a,{cityId:'seoul'});
  const act={type:'accept',day:1,cityId:'seoul',inTransit:false,offerId:o.id};
  assert.deepEqual(plain(B.transition(b,act)),plain(C.transition(a,act)));
  assert.deepEqual(plain(B.offerFor('browser',15,'osaka','B')),plain(C.offerFor('browser',15,'osaka','B')));
});

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Game, GameV091, PRODUCTS, CITIES } = require('../game-core.js');
const { RealtimeSession } = require('../realtime-core.js');
const TradeUX = require('../trade-ux.js');

const POLICIES = Object.freeze(['baseline','cargo','intel','logistics']);
// Additional policies are diagnostic only. The original standard batch is unchanged.
const DIAGNOSTIC_POLICIES = Object.freeze([...POLICIES,
  'cargo_first','intel_first','logistics_first','cargo_delayed','intel_delayed',
  'logistics_delayed','logistics_payback','mixed_first','baseline_no_ginseng','intel_no_ginseng']);
const ADAPTIVE_POLICIES=Object.freeze(['cargo_adaptive','adaptive_mixed']);
const PAYBACK_POLICIES=Object.freeze(['cargo_payback_90','cargo_payback_180']);
// Research options are independent of investment policy and never used by the UI.
const TRADE_MODES=Object.freeze(['profit_day','return_day','freshness_cautious']);
const RESERVE = 6000;
const START = 100000;
const SPEED = 1000;
const STARTING_CASH = 10000;
const cityIds = Object.keys(CITIES);
const sum = values => values.reduce((a,b)=>a+b,0);
const avg = values => sum(values)/Math.max(1,values.length);
const quantile = (values,p) => {
  const sorted = values.slice().sort((a,b)=>a-b);
  if (!sorted.length) return null;
  const i=(sorted.length-1)*p, lo=Math.floor(i), hi=Math.ceil(i);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
};
const bump = (map,key,value=1) => { map[key]=(map[key]||0)+value; };

function options(raw={}) {
  const runs=raw.runs??100, days=raw.days??60, seed=raw.seed??'realtime-balance';
  if (!Number.isSafeInteger(runs)||runs<1||runs>1000) throw Error('runs must be 1..1000');
  if (!Number.isSafeInteger(days)||days<1||days>365) throw Error('days must be 1..365');
  if (typeof seed!=='string'||!seed) throw Error('seed must be nonempty');
  return {runs,days,seed};
}

function investment(game,policy,context={}) {
  const table={
    cargo:['upgradeCargo',game.cargoUpgradeCost()],
    intel:['upgradeIntel',game.intelUpgradeCost()],
    logistics:['upgradeTransport',game.transportUpgradeCost()]
  };
  const levels={cargo:game.cargoUpgradeLevel,intel:game.intelLevel,logistics:game.transportUpgradeLevel};
  const cheapest=Math.min(...cityIds.filter(id=>id!==game.cityId).map(id=>game.routeInfo(game.cityId,id).cost));
  const delayed=policy.endsWith('_delayed')||policy==='mixed_first';
  const reserve=delayed?18000:RESERVE;
  const affordable=key=>table[key]&&table[key][1]!==null&&game.cash-table[key][1]>=reserve+cheapest;
  if(PAYBACK_POLICIES.includes(policy)){
    if(investment(game,'cargo_adaptive',context)!=='upgradeCargo') return null;
    const history=(context.paybackHistory||[]).filter(t=>t.level===levels.cargo).slice(-8);
    if(history.length<5)return null;
    const days=sum(history.map(t=>t.days));
    if(!(days>0))return null;
    // Conservative projection, not a measured marginal return: include idle/exploration
    // decisions, retain negative differences, discount the estimate by half.
    const expected=Math.max(0,Math.min(
      sum(history.map(t=>t.gainPerDay*t.days))/days*.5,
      sum(history.map(t=>t.net))/days));
    const horizon=policy==='cargo_payback_90'?90:180;
    return expected*horizon>=table.cargo[1]?'upgradeCargo':null;
  }
  if(ADAPTIVE_POLICIES.includes(policy)){
    // Only completed trades and routes, no future prices or knowledge of the experiment end.
    const recent=(context.tradeHistory||[]).slice(-8);
    const workingCapital=Math.max(RESERVE,Math.ceil(avg(recent.map(t=>t.buyCost))*1.5));
    const canInvest=key=>table[key][1]!==null&&game.cash-table[key][1]>=workingCapital+cheapest;
    if(policy==='adaptive_mixed'&&levels.intel===0&&canInvest('intel')) return table.intel[0];
    const current=recent.filter(t=>t.cargoLevel===levels.cargo);
    if(current.length>=5&&avg(current.map(t=>t.fill))>=.85&&
        avg(current.map(t=>Number(t.limit==='cargo')))>=.60&&
        avg(current.map(t=>Number(t.limit==='cash')))<=.20&&canInvest('cargo')) {
      // Current capital must also be enough for the extra five slots, estimated from actual buys.
      const perSlot=avg(current.map(t=>t.buyCost/Math.max(1,t.usedSlots)));
      if(game.cash-table.cargo[1]>=workingCapital+cheapest+Math.ceil(perSlot*5))
        return table.cargo[0];
    }
    if(policy==='adaptive_mixed'&&canInvest('logistics')){
      const trips=(context.routeHistory||[]).filter(t=>t.level===levels.logistics).slice(-10);
      if(trips.length>=5&&sum(trips.map(t=>t.nextSaving))/Math.max(1,sum(trips.map(t=>t.days)))*90>=table.logistics[1])
        return table.logistics[0];
    }
    return null;
  }
  if(policy==='mixed_first'){
    // Explicit fixed priority, not an optimal-policy claim.
    const key=['intel','cargo','logistics'].find(key=>levels[key]===0&&affordable(key));
    return key?table[key][0]:null;
  }
  const key=policy.split('_')[0];
  if(!affordable(key)) return null;
  if(policy.endsWith('_first')&&levels[key]!==0) return null;
  if(policy==='logistics_payback'){
    // Only completed trips at the current level; no future market information.
    const trips=(context.routeHistory||[]).filter(x=>x.level===levels.logistics).slice(-10);
    if(trips.length<5||!Number.isFinite(context.remaining)) return null;
    const perDay=sum(trips.map(x=>x.nextSaving))/Math.max(1,sum(trips.map(x=>x.days)));
    if(perDay*context.remaining<table.logistics[1]) return null;
  }
  return table[key][0];
}

// Decisions read ONLY the same local quotes, public routes and observed remote
// prices available to a player. No remote marketInfo/price/executionPrice calls.
function opportunities(game,remainingDays,excludeGinseng=false,mode='profit_day') {
  if(!TRADE_MODES.includes(mode))throw Error('unknown trade mode');
  const candidates=[];
  for (const id of cityIds) {
    if (id===game.cityId) continue;
    const route=game.routeInfo(game.cityId,id);
    if (!route||route.days>remainingDays||route.cost>=game.cash) continue;
    const info=game.remoteIntel(id);
    for (const entry of info.entries) {
      const product=game.getProduct(entry.productId);
      if (!product||(excludeGinseng&&product.id==='ginseng')||!Number.isFinite(entry.price)||entry.price<=0) continue;
      const max=TradeUX.maxBuyWithinBudget(game,product.id,game.cash-route.cost);
      if (!max) continue;
      const stock=Math.floor(game.getMarketState(game.cityId,product.id).stock);
      const cargo=Math.floor((game.capacity-game.cargoUsed())/(product.cargoSize||1));
      const limit=max<Math.min(stock,cargo,TradeUX.MAX_INPUT_QUANTITY)?'cash':
        cargo<=stock&&cargo<=TradeUX.MAX_INPUT_QUANTITY?'cargo':
        stock<=TradeUX.MAX_INPUT_QUANTITY?'stock':'input';
      // Try three sizes to account for local execution-price impact.
      for (const qty of new Set([1,Math.max(1,Math.floor(max/2)),max])) {
        const buy=game.executionPrice(game.cityId,product.id,qty,'buy')*qty;
        const quality=product.trait==='perishable'
          ? Math.max(product.freshnessFloor||0.5,1-(product.spoilageRate||0)*route.days) : 1;
        const agePenalty=mode==='freshness_cautious'?Math.min(.36,Math.max(0,entry.age)*.05):Math.min(0.18,Math.max(0,entry.age)*0.025);
        const unit=Math.max(10,Math.round(entry.price*0.985*quality*(1-agePenalty)/10)*10);
        const estimate=unit*qty-buy-route.cost;
        if (estimate>0) candidates.push({destinationId:id,productId:product.id,qty,estimate,
          score:mode==='return_day'?estimate/(buy+route.cost)/route.days:estimate/route.days,age:entry.age,days:route.days,limit});
      }
    }
  }
  return candidates.sort((a,b)=>b.score-a.score||b.estimate-a.estimate||
    a.destinationId.localeCompare(b.destinationId)||a.productId.localeCompare(b.productId)||a.qty-b.qty);
}

// Compare public/local quotes under the same present market, with upgrade
// cost removed from hypothetical cash. No writes or simulated future markets.
function cargoMarginalQuote(game,mode='profit_day'){
  const cost=game.cargoUpgradeCost();
  if(game.cash<cost)return {current:0,expanded:0,gainPerDay:0,affordable:false};
  const hypothetical=Object.create(game);
  Object.defineProperties(hypothetical,{capacity:{value:game.capacity+5},cash:{value:game.cash-cost}});
  const daily=g=>Math.max(0,...opportunities(g,Infinity,false,mode).map(c=>c.estimate/c.days));
  const current=daily(game),expanded=daily(hypothetical);
  return {current,expanded,gainPerDay:expanded-current,affordable:true};
}
function explore(game,remainingDays,visits) {
  return cityIds.filter(id=>id!==game.cityId).map(id=>{
    const route=game.routeInfo(game.cityId,id);
    const entries=game.remoteIntel(id).entries;
    return {id,route,age:entries.length?Math.max(...entries.map(e=>e.age)):Infinity};
  }).filter(x=>x.route.days<=remainingDays&&x.route.cost<=game.cash)
    .sort((a,b)=>(visits[a.id]||0)-(visits[b.id]||0)||
      (a.age===b.age?0:a.age>b.age?-1:1)||
      a.route.cost+a.route.days*180-b.route.cost-b.route.days*180||a.id.localeCompare(b.id))[0]||null;
}

function simulate({seed='realtime-balance-0',days=60,policy='baseline',GameClass=GameV091,tradeMode='profit_day',cargoCap=Infinity,collectDiversity=false,excludeGinseng=false}={}) {
  options({seed,days,runs:1});
  if(!TRADE_MODES.includes(tradeMode)||!(cargoCap===Infinity||Number.isSafeInteger(cargoCap)&&cargoCap>=0))throw Error('invalid research options');
  if (![...DIAGNOSTIC_POLICIES,...ADAPTIVE_POLICIES,...PAYBACK_POLICIES].includes(policy)) throw Error('unknown policy');
  const session=new RealtimeSession({GameClass,seed,startedAtMs:START,msPerDay:SPEED});
  const game=session.game;
  const end=START+days*SPEED;
  const result={seed,days,policy,trades:0,lossTrades:0,explorationTrips:0,explorationCost:0,idleDays:0,
    productNet:{},tradeRoutes:{},routePairs:{},investments:[],estimateError:[],informationAges:[],
    periodicAssets:[],routeSavings:0,visits:{seoul:1},cargoFill:[],tradeLimits:{cash:0,cargo:0,stock:0,input:0}};
  const routeHistory=[],tradeHistory=[],paybackHistory=[];
  const diversity=collectDiversity?{decisions:0,observedDecisions:{},opportunityDecisions:{},opportunityRoutes:{},selectedProducts:{},selectedRoutes:{},profitableProducts:{},realizedByProduct:{},alternativeDecisions:0,nonGinsengAlternativeDecisions:0,ginsengSelected:0,ginsengWithNonGinsengAlternative:0}:null;
  let nextSample=7;
  const sample=()=>{
    const elapsed=(session.nowMs-START)/SPEED;
    if(elapsed>=nextSample||session.nowMs===end){
      result.periodicAssets.push({elapsedDays:elapsed,assets:game.totalAssets()});
      nextSample=(Math.floor(elapsed/7)+1)*7;
    }
  };
  const travel=id=>{
    const from=game.cityId;
    const undiscounted=game.routeInfo(from,id,0).cost;
    const level=game.transportUpgradeLevel;
    const next=game.transportUpgradeCost()===null?null:game.routeInfo(from,id,level+1);
    const trip=session.perform('startTravel',{destinationId:id},session.nowMs);
    if(next) routeHistory.push({level,nextSaving:trip.cost-next.cost,days:trip.days});
    result.routeSavings+=undiscounted-trip.cost;
    session.advanceTo(trip.arriveAtMs);
    bump(result.visits,id);
    return trip;
  };
  while(session.nowMs<end){
    const remaining=(end-session.nowMs)/SPEED;
    // At most one upgrade per decision. Preserve operating capital and allow
    // repeated investment later; all policies share the same reserve rule.
    const action=investment(game,policy,{remaining,routeHistory,tradeHistory,paybackHistory});
    if(action&&!(action==='upgradeCargo'&&game.cargoUpgradeLevel>=cargoCap)){
      const upgrade=session.perform(action,{},session.nowMs);
      result.investments.push({type:action,day:game.day,cost:upgrade.cost});
    }
    const startDecision=session.nowMs;
    const quote=PAYBACK_POLICIES.includes(policy)?cargoMarginalQuote(game,tradeMode):null;
    const quoteLevel=game.cargoUpgradeLevel;
    let decisionNet=0;
    const candidates=opportunities(game,remaining,(excludeGinseng||policy.endsWith('_no_ginseng')),tradeMode);
    const best=candidates[0];
    if(diversity){
      diversity.decisions++;
      const observed=new Set(cityIds.filter(id=>id!==game.cityId).flatMap(id=>game.remoteIntel(id).entries.filter(e=>Number.isFinite(e.price)&&e.price>0).map(e=>e.productId)));
      const products=new Set(candidates.map(c=>c.productId));
      const routes=new Set(candidates.map(c=>[game.cityId,c.destinationId].sort().join('<->')));
      for(const id of observed)bump(diversity.observedDecisions,id);
      for(const id of products)bump(diversity.opportunityDecisions,id);
      for(const id of routes)bump(diversity.opportunityRoutes,id);
      if(products.size>=2)diversity.alternativeDecisions++;
      if([...products].some(id=>id!=='ginseng'))diversity.nonGinsengAlternativeDecisions++;
      if(best?.productId==='ginseng'){
        diversity.ginsengSelected++;
        if([...products].some(id=>id!=='ginseng'))diversity.ginsengWithNonGinsengAlternative++;
      }
    }
    if(best){
      const from=game.cityId;
      const purchase=session.perform('buy',{productId:best.productId,qty:best.qty},session.nowMs);
      const tradeObservation={buyCost:purchase.total,usedSlots:game.cargoUsed(),fill:game.cargoUsed()/game.capacity,cargoLevel:game.cargoUpgradeLevel,limit:best.limit};
      result.cargoFill.push(tradeObservation.fill);
      bump(result.tradeLimits,best.limit);
      const trip=travel(best.destinationId);
      const sale=session.perform('sell',{productId:best.productId,qty:best.qty},session.nowMs);
      tradeHistory.push(tradeObservation);
      const net=sale.profit-trip.cost;
      decisionNet=net;
      result.trades++;
      if(net<0) result.lossTrades++;
      bump(result.productNet,best.productId,net);
      if(diversity){
        bump(diversity.selectedProducts,best.productId);
        bump(diversity.selectedRoutes,[from,best.destinationId].sort().join('<->'));
        bump(diversity.realizedByProduct,best.productId,net);
        if(net>0)bump(diversity.profitableProducts,best.productId);
      }
      bump(result.tradeRoutes,from+'->'+best.destinationId);
      bump(result.routePairs,[from,best.destinationId].sort().join('<->'));
      result.estimateError.push(net-best.estimate);
      result.informationAges.push(best.age);
    }else{
      const destination=explore(game,remaining,result.visits);
      if(destination){
        const trip=travel(destination.id);
        result.explorationTrips++;
        result.explorationCost+=trip.cost;
        decisionNet=-trip.cost;
      }else{
        session.advanceTo(session.nowMs+SPEED);
        result.idleDays++;
      }
    }
    if(quote)paybackHistory.push({level:quoteLevel,days:(session.nowMs-startDecision)/SPEED,net:decisionNet,...quote});
    sample();
  }
  const totals=session.performanceTotals();
  return {...result,...(diversity?{diversity}:{}),...(PAYBACK_POLICIES.includes(policy)?{paybackHistory}:{}),finalDay:game.day,finalCash:game.cash,finalAssets:game.totalAssets(),
    cargoUsed:game.cargoUsed(),cargoLevel:game.cargoUpgradeLevel,intelLevel:game.intelLevel,
    transportLevel:game.transportUpgradeLevel,...totals};
}

function merge(rows,key) {
  const out={};
  for(const row of rows) for(const [id,value] of Object.entries(row[key])) bump(out,id,value);
  return out;
}
function topShare(map) {
  const entries=Object.entries(map).filter(([,v])=>v>0);
  entries.sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const total=sum(entries.map(([,v])=>v));
  return entries.length?{id:entries[0][0],share:entries[0][1]/total}:{id:null,share:null};
}
function summarize(rows) {
  if(!rows.length) throw Error('empty batch');
  const assets=rows.map(r=>r.finalAssets);
  const trades=sum(rows.map(r=>r.trades));
  const productNet=merge(rows,'productNet'),tradeRoutes=merge(rows,'tradeRoutes'),routePairs=merge(rows,'routePairs');
  const topProduct=topShare(productNet),topRoute=topShare(tradeRoutes),topPair=topShare(routePairs);
  const warnings=[];
  for(const [name,top,threshold] of [['상품 양의 순손익',topProduct,.35],['단방향 거래',topRoute,.30],['양방향 거래',topPair,.35]])
    if(top.share!==null&&top.share>=threshold) warnings.push(name+' 집중: '+top.id+' '+Math.round(top.share*100)+'%');
  if(!trades) warnings.push('실제 거래 없음');
  const medianFinalAssets=quantile(assets,.5);
  if(medianFinalAssets<=STARTING_CASH) warnings.push('중앙 최종 자산이 시작 자산 이하');
  const errors=rows.flatMap(r=>r.estimateError);
  const totalInvested=sum(rows.map(r=>r.investmentCost));
  const saving=sum(rows.map(r=>r.routeSavings));
  const fills=rows.flatMap(r=>r.cargoFill||[]);
  const limits=rows.reduce((out,r)=>{for(const [k,v] of Object.entries(r.tradeLimits||{})) bump(out,k,v);return out;},{});
  const firstDays=rows.filter(r=>r.investments.length).map(r=>r.investments[0].day);
  return {policy:rows[0].policy,runs:rows.length,medianFinalAssets,p10:quantile(assets,.1),p90:quantile(assets,.9),
    averageNetProfit:avg(rows.map(r=>r.netProfit)),averageTrades:trades/rows.length,
    lossTradeRate:trades?sum(rows.map(r=>r.lossTrades))/trades:null,
    noTradeRate:rows.filter(r=>!r.trades).length/rows.length,
    averageExplorationTrips:avg(rows.map(r=>r.explorationTrips)),averageIdleDays:avg(rows.map(r=>r.idleDays)),
    investmentRate:rows.filter(r=>r.investments.length).length/rows.length,
    averageInvestment:totalInvested/rows.length,averageRouteSavings:saving/rows.length,
    logisticsRecoveryRatio:rows[0].policy.startsWith('logistics')&&totalInvested>0?saving/totalInvested:null,
    averageCargoFill:fills.length?avg(fills):null,cashLimitShare:trades?(limits.cash||0)/trades:null,
    cargoLimitShare:trades?(limits.cargo||0)/trades:null,
    medianFirstInvestmentDay:quantile(firstDays,.5),
    averageInvestmentCount:avg(rows.map(r=>r.investments.length)),
    averageCargoLevel:avg(rows.map(r=>r.cargoLevel)),averageIntelLevel:avg(rows.map(r=>r.intelLevel)),
    averageTransportLevel:avg(rows.map(r=>r.transportLevel)),
    estimateMeanError:errors.length?avg(errors):null,
    estimateMeanAbsoluteError:errors.length?avg(errors.map(Math.abs)):null,
    averageIntelAge:trades?avg(rows.flatMap(r=>r.informationAges)):null,
    productNet,tradeRoutes,routePairs,topProduct,topRoute,topPair,warnings};
}
function runBatch(raw={},policies=POLICIES,GameClass=GameV091){
  const cfg=options(raw),results={},summaries={};
  if(!Array.isArray(policies)||!policies.includes('baseline')||new Set(policies).size!==policies.length||
    policies.some(p=>![...DIAGNOSTIC_POLICIES,...ADAPTIVE_POLICIES,...PAYBACK_POLICIES].includes(p))) throw Error('invalid policy set');
  for(const policy of policies){
    results[policy]=Array.from({length:cfg.runs},(_,i)=>simulate({seed:cfg.seed+'-'+i,days:cfg.days,policy,GameClass}));
    summaries[policy]=summarize(results[policy]);
  }
  for(const policy of policies){
    const deltas=results[policy].map((r,i)=>r.finalAssets-results.baseline[i].finalAssets);
    summaries[policy].pairedMedianAssetDelta=quantile(deltas,.5);
    summaries[policy].pairedWinRate=deltas.filter(d=>d>0).length/deltas.length;
  }
  return {format:1,economyVersion:GameClass===GameV091?'0.9.1':GameClass===Game?'0.9.0-control':'experimental',config:cfg,policies:policies.slice(),summaries,results};
}
function printReport(report){
  console.log('REALTIME BALANCE · '+report.config.runs+' matched seeds × '+report.config.days+' elapsed days');
  console.table(Object.values(report.summaries).map(s=>({
    policy:s.policy,median:Math.round(s.medianFinalAssets),p10:Math.round(s.p10),p90:Math.round(s.p90),
    net:Math.round(s.averageNetProfit),trades:s.averageTrades.toFixed(1),invest:Math.round(s.averageInvestment),
    saving:Math.round(s.averageRouteSavings),delta:Math.round(s.pairedMedianAssetDelta),
    win:(s.pairedWinRate*100).toFixed(1)+'%',loss:s.lossTradeRate===null?'n/a':(s.lossTradeRate*100).toFixed(1)+'%'
  })));
  for(const s of Object.values(report.summaries)){
    console.log(s.policy+': '+JSON.stringify({topProduct:s.topProduct,topRoute:s.topRoute,topPair:s.topPair,
      recovery:s.logisticsRecoveryRatio,estimateMAE:s.estimateMeanAbsoluteError,noTradeRate:s.noTradeRate,
      investmentRate:s.investmentRate,warnings:s.warnings}));
  }
}
function main(argv){
  const raw={}; let output;
  for(let i=0;i<argv.length;i++){
    const arg=argv[i];
    if(arg==='--runs'||arg==='--days') raw[arg.slice(2)]=Number(argv[++i]);
    else if(arg==='--seed') raw.seed=argv[++i];
    else if(arg==='--output') output=argv[++i];
    else throw Error('unknown argument: '+arg);
  }
  const report=runBatch(raw);
  printReport(report);
  if(output){
    const file=path.resolve(output);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify(report,null,2));
    console.log('Report: '+file);
  }
}
if(require.main===module) main(process.argv.slice(2));
module.exports={POLICIES,DIAGNOSTIC_POLICIES,ADAPTIVE_POLICIES,PAYBACK_POLICIES,TRADE_MODES,simulate,opportunities,cargoMarginalQuote,investment,summarize,runBatch,quantile};

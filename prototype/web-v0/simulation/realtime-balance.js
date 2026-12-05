'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Game, PRODUCTS, CITIES } = require('../game-core.js');
const { RealtimeSession } = require('../realtime-core.js');
const TradeUX = require('../trade-ux.js');

const POLICIES = Object.freeze(['baseline','cargo','intel','logistics']);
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

function investment(game,policy) {
  const table={
    cargo:['upgradeCargo',game.cargoUpgradeCost()],
    intel:['upgradeIntel',game.intelUpgradeCost()],
    logistics:['upgradeTransport',game.transportUpgradeCost()]
  };
  const entry=table[policy];
  if (!entry||entry[1]===null) return null;
  const cheapest=Math.min(...cityIds.filter(id=>id!==game.cityId).map(id=>game.routeInfo(game.cityId,id).cost));
  return game.cash-entry[1]>=RESERVE+cheapest ? entry[0] : null;
}

// Decisions read ONLY the same local quotes, public routes and observed remote
// prices available to a player. No remote marketInfo/price/executionPrice calls.
function opportunities(game,remainingDays) {
  const candidates=[];
  for (const id of cityIds) {
    if (id===game.cityId) continue;
    const route=game.routeInfo(game.cityId,id);
    if (!route||route.days>remainingDays||route.cost>=game.cash) continue;
    const info=game.remoteIntel(id);
    for (const entry of info.entries) {
      const product=game.getProduct(entry.productId);
      if (!product||!Number.isFinite(entry.price)||entry.price<=0) continue;
      const max=TradeUX.maxBuyWithinBudget(game,product.id,game.cash-route.cost);
      if (!max) continue;
      // Try three sizes to account for local execution-price impact.
      for (const qty of new Set([1,Math.max(1,Math.floor(max/2)),max])) {
        const buy=game.executionPrice(game.cityId,product.id,qty,'buy')*qty;
        const quality=product.trait==='perishable'
          ? Math.max(product.freshnessFloor||0.5,1-(product.spoilageRate||0)*route.days) : 1;
        const agePenalty=Math.min(0.18,Math.max(0,entry.age)*0.025);
        const unit=Math.max(10,Math.round(entry.price*0.985*quality*(1-agePenalty)/10)*10);
        const estimate=unit*qty-buy-route.cost;
        if (estimate>0) candidates.push({destinationId:id,productId:product.id,qty,estimate,
          score:estimate/route.days,age:entry.age,days:route.days});
      }
    }
  }
  return candidates.sort((a,b)=>b.score-a.score||b.estimate-a.estimate||
    a.destinationId.localeCompare(b.destinationId)||a.productId.localeCompare(b.productId)||a.qty-b.qty);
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

function simulate({seed='realtime-balance-0',days=60,policy='baseline'}={}) {
  options({seed,days,runs:1});
  if (!POLICIES.includes(policy)) throw Error('unknown policy');
  const session=new RealtimeSession({GameClass:Game,seed,startedAtMs:START,msPerDay:SPEED});
  const game=session.game;
  const end=START+days*SPEED;
  const result={seed,days,policy,trades:0,lossTrades:0,explorationTrips:0,explorationCost:0,idleDays:0,
    productNet:{},tradeRoutes:{},routePairs:{},investments:[],estimateError:[],informationAges:[],
    weeklyAssets:[],routeSavings:0,visits:{seoul:1}};
  let nextSample=7;
  const sample=()=>{
    const elapsed=(session.nowMs-START)/SPEED;
    if(elapsed>=nextSample||session.nowMs===end){
      result.weeklyAssets.push({elapsedDays:elapsed,assets:game.totalAssets()});
      nextSample=(Math.floor(elapsed/7)+1)*7;
    }
  };
  const travel=id=>{
    const from=game.cityId;
    const undiscounted=game.routeInfo(from,id,0).cost;
    const trip=session.perform('startTravel',{destinationId:id},session.nowMs);
    result.routeSavings+=undiscounted-trip.cost;
    session.advanceTo(trip.arriveAtMs);
    bump(result.visits,id);
    return trip;
  };
  while(session.nowMs<end){
    const remaining=(end-session.nowMs)/SPEED;
    // At most one upgrade per decision. Preserve operating capital and allow
    // repeated investment later; all policies share the same reserve rule.
    const action=investment(game,policy);
    if(action){
      const upgrade=session.perform(action,{},session.nowMs);
      result.investments.push({type:action,day:game.day,cost:upgrade.cost});
    }
    const best=opportunities(game,remaining)[0];
    if(best){
      const from=game.cityId;
      session.perform('buy',{productId:best.productId,qty:best.qty},session.nowMs);
      const trip=travel(best.destinationId);
      const sale=session.perform('sell',{productId:best.productId,qty:best.qty},session.nowMs);
      const net=sale.profit-trip.cost;
      result.trades++;
      if(net<0) result.lossTrades++;
      bump(result.productNet,best.productId,net);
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
      }else{
        session.advanceTo(session.nowMs+SPEED);
        result.idleDays++;
      }
    }
    sample();
  }
  const totals=session.performanceTotals();
  return {...result,finalDay:game.day,finalCash:game.cash,finalAssets:game.totalAssets(),
    cargoUsed:game.cargoUsed(),cargoLevel:game.cargoUpgradeLevel,intelLevel:game.intelLevel,
    transportLevel:game.transportUpgradeLevel,...totals};
}

function merge(rows,key) {
  const out={};
  for(const row of rows) for(const [id,value] of Object.entries(row[key])) bump(out,id,value);
  return out;
}
function topShare(map,positiveOnly=false) {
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
  return {policy:rows[0].policy,runs:rows.length,medianFinalAssets,p10:quantile(assets,.1),p90:quantile(assets,.9),
    averageNetProfit:avg(rows.map(r=>r.netProfit)),averageTrades:trades/rows.length,
    lossTradeRate:trades?sum(rows.map(r=>r.lossTrades))/trades:null,
    noTradeRate:rows.filter(r=>!r.trades).length/rows.length,
    averageExplorationTrips:avg(rows.map(r=>r.explorationTrips)),averageIdleDays:avg(rows.map(r=>r.idleDays)),
    investmentRate:rows.filter(r=>r.investments.length).length/rows.length,
    averageInvestment:totalInvested/rows.length,averageRouteSavings:saving/rows.length,
    logisticsRecoveryRatio:rows[0].policy==='logistics'&&totalInvested>0?saving/totalInvested:null,
    estimateMeanError:errors.length?avg(errors):null,
    estimateMeanAbsoluteError:errors.length?avg(errors.map(Math.abs)):null,
    averageIntelAge:trades?avg(rows.flatMap(r=>r.informationAges)):null,
    productNet,tradeRoutes,routePairs,topProduct,topRoute,topPair,warnings};
}
function runBatch(raw={}){
  const cfg=options(raw),results={},summaries={};
  for(const policy of POLICIES){
    results[policy]=Array.from({length:cfg.runs},(_,i)=>simulate({seed:cfg.seed+'-'+i,days:cfg.days,policy}));
    summaries[policy]=summarize(results[policy]);
  }
  for(const policy of POLICIES){
    const deltas=results[policy].map((r,i)=>r.finalAssets-results.baseline[i].finalAssets);
    summaries[policy].pairedMedianAssetDelta=quantile(deltas,.5);
    summaries[policy].pairedWinRate=deltas.filter(d=>d>0).length/deltas.length;
  }
  return {format:1,config:cfg,policies:POLICIES.slice(),summaries,results};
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
module.exports={POLICIES,simulate,opportunities,investment,summarize,runBatch,quantile};

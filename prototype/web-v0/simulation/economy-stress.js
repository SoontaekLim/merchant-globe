'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {GameV091,PRODUCTS,CITIES}=require('../game-core.js');
const RT=require('../realtime-core.js');
const TradeUX=require('../trade-ux.js');
const B=require('./realtime-balance.js');
const START=100000,SPEED=1000;
const SCENARIOS=['low_cash','market_shock','mixed_trades','congestion','offline_recovery'];
const POLICIES=['baseline','cargo','cargo_first','intel_first','mixed_first',...B.ADAPTIVE_POLICIES];
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-6*Math.max(1,Math.abs(a),Math.abs(b)),a+' != '+b);
const make=seed=>new RT.RealtimeSession({GameClass:GameV091,seed,startedAtMs:START,msPerDay:SPEED});
function check(s,initial=10000){
  const g=s.game,t=s.performanceTotals();
  assert.ok(Number.isFinite(g.cash)&&g.cash>=0,'cash');
  assert.ok(g.cargoUsed()>=0&&g.cargoUsed()<=g.capacity,'capacity');
  assert.ok(Number.isFinite(g.totalAssets())&&g.totalAssets()>=0,'assets');
  let basis=0,units=0;
  for(const p of PRODUCTS){
    const item=g.inventory[p.id];
    assert.ok(Number.isSafeInteger(item.qty)&&item.qty>=0,'quantity');
    assert.ok(Number.isFinite(item.avgCost)&&item.avgCost>=0,'average cost');
    assert.ok(item.freshness>=(p.freshnessFloor||1)-1e-9&&item.freshness<=1,'freshness');
    if(!item.qty){assert.equal(item.avgCost,0);assert.equal(item.freshness,1);}
    basis+=item.avgCost*item.qty;units+=item.qty;
    for(const city of Object.keys(CITIES)){
      const m=g.getMarketState(city,p.id);
      // Forced and ordinary events may exceed daily recovery caps (2.5/1.65).
      assert.ok(Number.isFinite(m.stock)&&m.stock>=0&&m.stock<=m.targetStock*2.7+1e-9,'stock');
      assert.ok(Number.isFinite(m.demand)&&m.demand>0&&m.demand<=m.targetDemand*1.75+1e-9,'demand');
      assert.ok(Number.isFinite(g.price(city,p.id))&&g.price(city,p.id)>=10,'price');
    }
  }
  assert.equal(g.stats.unitsBought-g.stats.unitsSold,units);
  close(t.netProfit,t.realizedProfit-t.transportCost-t.investmentCost);
  close(g.cash+basis,initial+t.netProfit);
}
function reject(s,type,data){
  const before=JSON.stringify({game:s.game.exportCheckpoint(),actions:s.actions,transit:s.transit,totals:s.performanceTotals()});
  assert.throws(()=>s.perform(type,data,s.nowMs));
  assert.equal(JSON.stringify({game:s.game.exportCheckpoint(),actions:s.actions,transit:s.transit,totals:s.performanceTotals()}),before,'rejected action mutated state');
}
function roundTrip(s,target){
  const payload=JSON.parse(JSON.stringify(s.toSave()));
  const restored=RT.restoreSave(payload,GameV091,target,{catchUpTicks:31});
  let n=0;
  while(restored.pendingSave||restored.nowMs<target){
    restored.advanceTowards(target,31);
    assert.ok(++n<1000,'catchup failed to finish');
  }
  s.advanceTo(target);
  assert.deepEqual(restored.game.exportCheckpoint(),s.game.exportCheckpoint());
  assert.deepEqual(restored.transit,s.transit);
  assert.deepEqual(restored.performanceTotals(),s.performanceTotals());
  assert.equal(restored.nextTickAtMs(),s.nextTickAtMs());
  assert.equal(restored.nowMs,s.nowMs);
  check(restored);
}
function scenario(seed,id){
  const s=make(seed),g=s.game;let checks=0;
  const verify=(cash=10000)=>{check(s,cash);checks++;};
  if(id==='low_cash'){
    // Explicit synthetic initial state: no injection into real games.
    g.cash=1;s.checkpointNow();
    reject(s,'buy',{productId:'rice',qty:1});
    reject(s,'startTravel',{destinationId:'busan'});
    for(const type of ['upgradeCargo','upgradeIntel','upgradeTransport'])reject(s,type,{});
    verify(1);
    s.advanceTo(START+30*SPEED);verify(1);
    assert.equal(g.cash,1);
  }else if(id==='market_shock'){
    for(let i=0;i<30;i++){
      for(const type of ['shortage','surplus','festival','trend'])g.createEvent(type);
      verify();
      s.advanceTo(s.nowMs+SPEED);verify();
    }
    // Forced events are fixture mutations; checkpoint before any replay.
    s.checkpointNow();roundTrip(s,s.nowMs+7*SPEED);
  }else if(id==='mixed_trades'){
    for(let i=0;i<60;i++){
      const p=PRODUCTS[i%PRODUCTS.length],held=g.inventory[p.id].qty;
      if(held)s.perform('sell',{productId:p.id,qty:Math.max(1,Math.floor(held/2))},s.nowMs);
      else {
        const qty=TradeUX.maxBuyWithinBudget(g,p.id,g.cash);
        if(qty)s.perform('buy',{productId:p.id,qty:Math.min(qty,1+i%4)},s.nowMs);
      }
      reject(s,'buy',{productId:p.id,qty:9999});
      reject(s,'sell',{productId:p.id,qty:g.inventory[p.id].qty+1});
      verify();
      s.advanceTo(s.nowMs+SPEED);
      verify();
    }
    for(const p of PRODUCTS)if(g.inventory[p.id].qty)s.perform('sell',{productId:p.id,qty:g.inventory[p.id].qty},s.nowMs);
    verify();roundTrip(s,s.nowMs);
  }else if(id==='congestion'){
    s.perform('upgradeTransport',{},s.nowMs);
    const normal=g.routeInfo('seoul','busan');
    g.createRouteEvent({from:'seoul',to:'busan',kind:'congestion'});
    const quote=g.routeInfo('seoul','busan');
    assert.ok(quote.cost>=normal.cost&&quote.days===normal.days+1);
    const qty=TradeUX.maxBuyWithinBudget(g,'rice',g.cash-quote.cost);
    assert.ok(qty>0);s.perform('buy',{productId:'rice',qty},s.nowMs);
    assert.ok(g.cash>=quote.cost);
    s.checkpointNow();
    const trip=s.perform('startTravel',{destinationId:'busan'},s.nowMs);
    assert.equal(trip.cost,quote.cost);assert.equal(trip.days,quote.days);
    reject(s,'buy',{productId:'rice',qty:1});
    reject(s,'upgradeCargo',{});
    verify();roundTrip(s,trip.arriveAtMs);
    assert.equal(g.cityId,'busan');assert.equal(s.transit,null);
    s.perform('sell',{productId:'rice',qty},s.nowMs);verify();
  }else if(id==='offline_recovery'){
    s.perform('buy',{productId:'fish',qty:2},s.nowMs);
    s.perform('startTravel',{destinationId:'shanghai'},s.nowMs);
    s.perform('setSpeed',{msPerDay:2000},s.nowMs+100);
    s.checkpointNow();verify();
    roundTrip(s,s.nowMs+365*2000);verify();
    assert.equal(s.transit,null);
    assert.equal(g.cityId,'shanghai');
    assert.equal(g.inventory.fish.freshness,g.getProduct('fish').freshnessFloor);
  }else throw Error('unknown scenario '+id);
  return {seed,scenario:id,checks,day:g.day,cash:g.cash};
}
function run({runs=100,seed='economy-stress-v1'}={}){
  if(!Number.isSafeInteger(runs)||runs<1||runs>1000||typeof seed!=='string'||!seed)throw Error('invalid stress options');
  const results=[],failures=[];
  for(const id of SCENARIOS){
    for(let i=0;i<runs;i++){
      const key=seed+'-'+i;
      try{results.push(scenario(key,id));}
      catch(e){failures.push({seed:key,scenario:id,error:String(e.stack||e)});}
    }
  }
  return {format:1,runs,seed,scenarios:SCENARIOS,results,failures};
}
function main(argv){
  const cfg={};let output='reports/economy-stress.json',mode='stress';
  for(let i=0;i<argv.length;i++){
    const arg=argv[i];
    if(arg==='--runs'||arg==='--days')cfg[arg.slice(2)]=Number(argv[++i]);
    else if(arg==='--seed')cfg.seed=argv[++i];
    else if(arg==='--output')output=argv[++i];
    else if(arg==='--mode')mode=argv[++i];
    else throw Error('unknown argument '+arg);
  }
  const report=mode==='stress'?run(cfg):mode==='adaptive'?B.runBatch(cfg,POLICIES):null;
  if(!report)throw Error('unknown mode');
  if(mode==='stress'){
    for(const id of SCENARIOS)console.log('STRESS '+JSON.stringify({scenario:id,passed:report.results.filter(r=>r.scenario===id).length,failed:report.failures.filter(r=>r.scenario===id).length}));
    for(const f of report.failures.slice(0,10))console.error(JSON.stringify(f));
  }else for(const s of Object.values(report.summaries))console.log('ADAPTIVE '+JSON.stringify(s));
  const file=path.resolve(output);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report));
  if(report.failures?.length)process.exitCode=1;
}
if(require.main===module)main(process.argv.slice(2));
module.exports={SCENARIOS,POLICIES,scenario,check,run};

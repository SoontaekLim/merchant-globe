'use strict';
const assert=require('node:assert/strict');
const {GameV091}=require('../game-core.js');
const B=require('../simulation/realtime-balance.js');
const P=require('../simulation/economy-payback.js');
function test(n,f){f();console.log('✓ '+n);}
test('확장 전후 견적은 실제 현금·시장·난수를 바꾸지 않고 공개 정보만 사용한다',()=>{
  const g=new GameV091({seed:'payback-quote'});g.cash=50000;
  g.captureIntel('busan',['rice']);
  const before=g.exportCheckpoint();
  const original=g.executionPrice,market=g.getMarketState;
  g.executionPrice=function(city,...args){assert.equal(city,this.cityId);return original.call(this,city,...args);};
  g.getMarketState=function(city,...args){assert.equal(city,this.cityId);return market.call(this,city,...args);};
  const q=B.cargoMarginalQuote(g);
  assert.equal(q.affordable,true);assert.ok(Number.isFinite(q.gainPerDay));
  assert.equal(q.gainPerDay,q.expanded-q.current);
  assert.deepEqual(g.exportCheckpoint(),before);
  g.cash=1;assert.equal(B.cargoMarginalQuote(g).affordable,false);
});
test('투자 회수는 현재 단계의 완료 기록, 실제 수익 및 보수적 예상 증가액을 요구한다',()=>{
  const g=new GameV091({seed:'payback-policy'});g.cash=100000;
  const tradeHistory=Array.from({length:8},()=>({cargoLevel:0,limit:'cargo',fill:.95,buyCost:12000,usedSlots:19}));
  const paybackHistory=Array.from({length:8},()=>({level:0,days:1,gainPerDay:60,net:500}));
  const context={tradeHistory,paybackHistory,remaining:1};
  assert.equal(B.investment(g,'cargo_payback_90',context),null);
  assert.equal(B.investment(g,'cargo_payback_180',context),'upgradeCargo');
  assert.equal(B.investment(g,'cargo_payback_180',{tradeHistory}),null);
  assert.equal(B.investment(g,'cargo_payback_180',{...context,paybackHistory:paybackHistory.map(t=>({...t,net:-10}))}),null);
  assert.equal(B.investment(g,'cargo_payback_180',{...context,paybackHistory:paybackHistory.map(t=>({...t,level:1}))}),null);
});
test('단계별 제한 비교 및 회수 정책은 동일 시드와 장부를 유지한다',()=>{
  const cfg={runs:2,days:60,seed:'payback-regression'};
  const r=P.run(cfg);
  assert.deepEqual(r,P.run(cfg));
  assert.deepEqual(r.results.cap0.map(({policy,...row})=>row),r.results.cap0.map(x=>B.simulate({seed:x.seed,days:60})).map(({policy,...row})=>row));
  for(const level of [0,1,2,3])assert.ok(r.results['cap'+level].every(x=>x.cargoLevel<=level));
  for(const stage of r.stages)assert.equal(stage.all.medianDelta,B.quantile(r.results['cap'+stage.level].map((x,i)=>x.finalAssets-r.results['cap'+(stage.level-1)][i].finalAssets),.5));
  for(const group of ['payback90','payback180'])for(const row of r.results[group]){
    assert.ok(row.paybackHistory.every(x=>Number.isFinite(x.gainPerDay)&&x.days>0));
    assert.equal(row.cargoUsed,0);
  }
  assert.equal(B.DIAGNOSTIC_POLICIES.length,14);
  assert.equal(B.ADAPTIVE_POLICIES.length,2);
});
test('짝지은 차이의 동률과 실패를 구별한다',()=>{
  const ref=[{seed:'a',finalAssets:100},{seed:'b',finalAssets:100}];
  const rows=[{seed:'a',finalAssets:100},{seed:'b',finalAssets:120}];
  assert.deepEqual(P.compare(rows,ref),{medianDelta:10,p10Delta:2,win:.5,tie:.5});
  assert.throws(()=>P.compare(rows,ref.slice().reverse()));
});

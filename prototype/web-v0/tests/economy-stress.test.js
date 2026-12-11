'use strict';
const assert=require('node:assert/strict');
const {GameV091}=require('../game-core.js');
const B=require('../simulation/realtime-balance.js');
const S=require('../simulation/economy-stress.js');
function test(name,fn){fn();console.log('✓ '+name);}
test('적재 판단은 완료된 거래 증거와 충분한 운영자금을 요구한다',()=>{
  const g=new GameV091({seed:'adaptive-test'});g.cash=100000;
  const tradeHistory=Array.from({length:8},()=>({cargoLevel:0,limit:'cargo',fill:.95,buyCost:12000,usedSlots:19}));
  assert.equal(B.investment(g,'cargo_adaptive'),null);
  assert.equal(B.investment(g,'cargo_adaptive',{tradeHistory}),'upgradeCargo');
  assert.equal(B.investment(g,'cargo_adaptive',{tradeHistory:tradeHistory.map(t=>({...t,limit:'cash'}))}),null);
  g.cash=20000;assert.equal(B.investment(g,'cargo_adaptive',{tradeHistory}),null);
  g.cash=100000;g.cargoUpgradeLevel=1;assert.equal(B.investment(g,'cargo_adaptive',{tradeHistory}),null);
});
test('복합 판단은 최초 정보망과 완료된 항로의 90일 회수 추정만 사용한다',()=>{
  const g=new GameV091({seed:'adaptive-logistics'});g.cash=100000;
  assert.equal(B.investment(g,'adaptive_mixed'),'upgradeIntel');
  g.intelLevel=1;
  const routeHistory=Array.from({length:5},()=>({level:0,nextSaving:100,days:1}));
  assert.equal(B.investment(g,'adaptive_mixed',{routeHistory,remaining:1}),'upgradeTransport');
  assert.equal(B.investment(g,'adaptive_mixed',{routeHistory:routeHistory.map(t=>({...t,nextSaving:10})),remaining:365}),null);
});
test('신규 전략은 기존 14개 진단과 분리하며 같은 시드로 결정적으로 실행한다',()=>{
  assert.equal(B.DIAGNOSTIC_POLICIES.length,14);
  const cfg={runs:2,seed:'adaptive-pair',days:30};
  const r=B.runBatch(cfg,S.POLICIES);
  assert.deepEqual(r,B.runBatch(cfg,S.POLICIES));
  assert.deepEqual(r.results.baseline,B.runBatch(cfg).results.baseline);
  for(const policy of B.ADAPTIVE_POLICIES)for(const row of r.results[policy]){
    assert.equal(row.finalDay,31);
    assert.equal(row.cargoUsed,0);
    assert.ok(Math.abs(row.finalCash-10000-row.netProfit)<1e-6);
  }
});
test('경제 스트레스 5종이 고정 시드에서 불변식 및 복원을 검증한다',()=>{
  const r=S.run({runs:2,seed:'stress-regression'});
  assert.deepEqual(r.failures,[]);
  assert.equal(r.results.length,10);
  assert.ok(r.results.every(x=>x.checks>0));
  assert.throws(()=>S.run({runs:0}));
});

'use strict';
const assert = require('node:assert/strict');
const { Game, CITIES, INTEL_LEVELS, TRANSPORT_LEVELS } = require('../game-core.js');
const RT = require('../realtime-core.js');
const TradeUX = require('../trade-ux.js');
const RemoteComparison = require('../remote-comparison.js');
const { plan } = require('../growth-plan.js');
function test(name, fn) { fn(); console.log('✓ ' + name); }
const make = () => new Game({seed:321,maxDay:100});
const create = () => new RT.RealtimeSession({GameClass:Game,seed:321,startedAtMs:100000,msPerDay:1000});
const preview = (g,id='busan') => plan(g,id,INTEL_LEVELS,TRANSPORT_LEVELS);

test('물류 Lv.0의 기존 비용과 시간은 동일하다', () => {
  const g=make();
  assert.equal(g.transportUpgradeLevel,0);
  assert.equal(g.routeInfo('seoul','busan').cost,380);
  assert.equal(g.routeInfo('seoul','busan').days,1);
});
test('물류 투자 단계별 비용 및 할인 한도', () => {
  const g=make(); g.cash=50000;
  for (const [level,cost,discount] of [[1,4000,10],[2,9000,20],[3,18000,30]]) {
    const before=g.cash;
    assert.deepEqual(g.upgradeTransport(),{level,cost,discount});
    assert.equal(g.cash,before-cost);
    assert.equal(g.routeInfo('seoul','busan').cost,Math.round(380*(1-discount/100)/10)*10);
    assert.equal(g.routeInfo('seoul','busan').days,1);
  }
  const before=g.cash;
  assert.equal(g.transportUpgradeCost(),null);
  assert.throws(()=>g.upgradeTransport(),/최고 단계/);
  assert.equal(g.cash,before);
});
test('물류 투자 실패는 자금·단계·난수를 바꾸지 않는다', () => {
  const g=make(); g.cash=3999;
  const before=g.exportCheckpoint();
  assert.throws(()=>g.upgradeTransport(),/투자비/);
  assert.deepEqual(g.exportCheckpoint(),before);
});
test('항로 혼잡과 물류 할인은 함께 적용되며 이동일은 사건만 결정한다', () => {
  const g=make();
  g.routeEvents.push({routeKey:g.routeKey('seoul','busan'),from:'seoul',to:'busan',expiresDay:3,costMultiplier:1.25,daysDelta:1});
  assert.equal(g.routeInfo('seoul','busan').cost,480);
  const hypothetical=g.routeInfo('seoul','busan',1);
  assert.equal(hypothetical.cost,430);
  g.upgradeTransport();
  assert.deepEqual(g.routeInfo('seoul','busan'),hypothetical);
  assert.equal(hypothetical.days,2);
});
test('예상 투자비 회수 및 잔액은 실제 항로 견적과 일치한다', () => {
  const g=make(); const before=g.exportCheckpoint();
  const data=preview(g);
  assert.equal(data.cargo.nextCapacity,25);
  assert.equal(data.cargo.budget.cashAfter,2000);
  assert.equal(data.intel.next.coverage,3);
  assert.equal(data.intel.budget.cashAfter,4000);
  assert.equal(data.transport.saving,40);
  assert.equal(data.transport.breakEvenTrips,100);
  assert.equal(data.transport.budget.afterRoute,5660);
  assert.deepEqual(g.exportCheckpoint(),before);
  g.upgradeTransport();
  assert.equal(g.routeInfo('seoul','busan').cost,data.transport.nextRoute.cost);
});
test('예정 항로가 없거나 비용 부족, 최고 단계인 경우도 안전하게 표시한다', () => {
  const g=make(); g.cash=100;
  const missing=preview(g,null);
  assert.equal(missing.transport.nextRoute,null);
  assert.equal(missing.transport.breakEvenTrips,null);
  assert.equal(missing.cargo.budget.affordable,false);
  g.cash=50000; g.upgradeTransport();g.upgradeTransport();g.upgradeTransport();
  assert.equal(preview(g).transport.budget,null);
});
test('물류 투자가 매입 예산, 원격 비교, 실제 운송비에 일관되게 적용된다', () => {
  const s=create();
  s.perform('upgradeTransport',{},100000);
  const route=s.game.routeInfo('seoul','busan');
  const budget=TradeUX.tradeBudget(s.game,'rice',1,'busan');
  assert.equal(budget.route.cost,route.cost);
  const remote=RemoteComparison.compare(s.game,Object.keys(CITIES),'rice',1,'buy',TradeUX);
  assert.equal(remote.rows.find(row=>row.cityId==='busan').cost,route.cost);
  const cash=s.game.cash;
  const trip=s.perform('startTravel',{destinationId:'busan'},100001);
  assert.equal(trip.cost,route.cost);
  assert.equal(s.game.cash,cash-route.cost);
  assert.equal(s.performanceTotals().investmentCost,4000);
  assert.equal(s.performanceTotals().transportCost,route.cost);
  assert.equal(s.performanceTotals().netProfit,-4000-route.cost);
  assert.throws(()=>s.perform('upgradeTransport',{},100002),/운송 중/);
  s.advanceTo(trip.arriveAtMs);
  assert.equal(s.game.stats.transportCost,route.cost);
});
test('신규 행동 재생과 체크포인트 복원은 투자·운송·난수 상태를 유지한다', () => {
  const s=create();
  s.perform('upgradeTransport',{},100000);
  s.perform('startTravel',{destinationId:'busan'},100100);
  const actionSave=s.toSave();
  s.checkpointNow();
  const checkpointSave=s.toSave();
  s.advanceTo(100200);
  for (const saved of [actionSave,checkpointSave]) {
    const r=RT.restoreSave(saved,Game,100200);
    assert.deepEqual(r.game.exportCheckpoint(),s.game.exportCheckpoint());
    assert.deepEqual(r.transit,s.transit);
    assert.deepEqual(r.performanceTotals(),s.performanceTotals());
  }
});
test('이전 체크포인트의 물류 필드 부재는 Lv.0으로 복원한다', () => {
  const s=create();
  s.perform('upgradeIntel',{},100000);
  s.checkpointNow();
  const old=s.toSave();
  delete old.checkpoint.economy.transportUpgradeLevel;
  const r=RT.restoreSave(old,Game,100000);
  assert.equal(r.game.transportUpgradeLevel,0);
  assert.deepEqual(r.game.exportCheckpoint(),s.game.exportCheckpoint());
  assert.deepEqual(r.performanceTotals(),s.performanceTotals());
});
test('손상된 물류 단계는 복원하지 않는다', () => {
  const s=create(); s.checkpointNow();
  for (const invalid of [-1,4,0.5,null,'1']) {
    const save=s.toSave();
    save.checkpoint.economy.transportUpgradeLevel=invalid;
    assert.throws(()=>RT.restoreSave(save,Game,100000),/체크포인트 경제 상태/);
  }
});

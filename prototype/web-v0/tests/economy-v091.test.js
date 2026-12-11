'use strict';
const assert=require('node:assert/strict');
const Core=require('../game-core.js');
const RT=require('../realtime-core.js');
const B=require('../simulation/realtime-balance.js');
const C=require('../simulation/realtime-candidates.js');
const {Game,GameV091}=Core;
const make=GameClass=>new RT.RealtimeSession({GameClass,seed:'v091-save',startedAtMs:100000,msPerDay:1000});
function test(name,fn){fn();console.log('✓ '+name);}
test('적용된 경제는 선택한 후보의 실제 시뮬레이션 결과와 일치한다',()=>{
  const candidate=C.variantCore('combo_15').Game;
  for(const policy of B.DIAGNOSTIC_POLICIES){
    for(const seed of ['release-check-1','release-check-2']){
      const args={seed,days:60,policy};
      assert.deepEqual(B.simulate(args),B.simulate({...args,GameClass:candidate}));
    }
  }
  assert.equal(B.runBatch({runs:1,days:2}).economyVersion,'0.9.1');
});
test('인삼 배율과 성장 비용만 변경하며 클래식 엔진은 유지한다',()=>{
  const legacy=new Game({seed:'rules'}),current=new GameV091({seed:'rules'});
  for(const city of Object.keys(Core.CITIES))for(const product of Core.PRODUCTS){
    const old=legacy.marketModifier(city,product.id);
    const expected=product.id==='ginseng'?Number((1+(old-1)*.85).toFixed(4)):old;
    assert.equal(current.marketModifier(city,product.id),expected);
  }
  legacy.cash=current.cash=100000;
  assert.equal(legacy.upgradeCargo().cost,8000);assert.equal(current.upgradeCargo().cost,4000);
  assert.equal(current.cargoUpgradeCost(),15000);
  for(const [old,now] of [[4000,4000],[9000,4500],[18000,9000]]){
    assert.equal(legacy.upgradeTransport().cost,old);assert.equal(current.upgradeTransport().cost,now);
    assert.deepEqual(current.routeInfo('seoul','busan'),legacy.routeInfo('seoul','busan'));
  }
  assert.equal(legacy.intelUpgradeCost(),current.intelUpgradeCost());
});
test('새 경제의 행동 재생 및 체크포인트는 현금·시장·투자 장부를 유지한다',()=>{
  const s=make(GameV091);
  s.perform('upgradeCargo',{},100000);
  s.perform('buy',{productId:'rice',qty:1},100000);
  s.advanceTo(103000);
  const a=RT.restoreSave(s.toSave(),GameV091,s.nowMs);
  assert.deepEqual(a.game.exportCheckpoint(),s.game.exportCheckpoint());
  s.checkpointNow();
  s.perform('upgradeTransport',{},103000);
  const b=RT.restoreSave(s.toSave(),GameV091,107000);
  s.advanceTo(107000);
  assert.deepEqual(b.game.exportCheckpoint(),s.game.exportCheckpoint());
  assert.deepEqual(b.performanceTotals(),s.performanceTotals());
});
test('다른 경제 버전의 저장은 재생하지 않는다',()=>{
  const old=make(Game).toSave(),now=make(GameV091).toSave();
  assert.throws(()=>RT.restoreSave(old,GameV091,100000),/경제 버전/);
  assert.throws(()=>RT.restoreSave(now,Game,100000),/경제 버전/);
  assert.equal(RT.restoreSave(old,Game,100000).game.cash,10000);
});

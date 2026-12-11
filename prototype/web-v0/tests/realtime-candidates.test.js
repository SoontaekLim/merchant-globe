'use strict';
const assert=require('node:assert/strict');
const Core=require('../game-core.js');
const B=require('../simulation/realtime-balance.js');
const C=require('../simulation/realtime-candidates.js');
function test(name,fn){fn();console.log('✓ '+name);}
const make=(id)=>new (C.variantCore(id).Game)({seed:'candidate',maxDay:365});
test('인삼 후보는 도시별 인삼 기준 배율만 변경하고 경제 원본을 변경하지 않는다',()=>{
  const before=JSON.stringify(Core.CITIES);
  for(const id of ['ginseng_25','ginseng_50']){
    const v=C.variantCore(id);
    for(const city of Object.keys(Core.CITIES)){
      const a=Core.CITIES[city].modifiers,b=v.CITIES[city].modifiers;
      for(const product of Object.keys(a)){
        const expected=product==='ginseng'?1+(a[product]-1)*(1-C.VARIANTS[id].compression):a[product];
        assert.ok(Math.abs(b[product]-expected)<1e-8);
      }
    }
    assert.equal(JSON.stringify(v.PRODUCTS),JSON.stringify(Core.PRODUCTS));
    assert.equal(JSON.stringify(v.TRANSPORT_LEVELS),JSON.stringify(Core.TRANSPORT_LEVELS));
  }
  assert.equal(JSON.stringify(Core.CITIES),before);
});
test('화물 비용 후보는 실제 투자 지출을 변경하고 확장 효과는 유지한다',()=>{
  for(const id of ['cargo_moderate','cargo_low']){
    const g=make(id),v=C.VARIANTS[id];g.cash=100000;
    const before=g.cash,capacity=g.capacity;
    assert.equal(g.upgradeCargo().cost,v.initial);
    assert.equal(g.cash,before-v.initial);assert.equal(g.capacity,capacity+5);
    assert.equal(g.cargoUpgradeCost(),v.initial+v.increment);
    assert.equal(g.transportUpgradeCost(),4000);
  }
  assert.equal(make('control').cargoUpgradeCost(),8000);
});
test('물류 후보는 고단계 투자비만 변경하고 실제 항로 비용 및 할인율은 유지한다',()=>{
  for(const id of ['logistics_moderate','logistics_low']){
    const g=make(id),v=C.VARIANTS[id],control=make('control');g.cash=control.cash=100000;
    for(const cost of [4000,v.second,v.third]){
      assert.equal(g.upgradeTransport().cost,cost);
      control.upgradeTransport();
      assert.equal(g.routeInfo('seoul','busan').cost,control.routeInfo('seoul','busan').cost);
      assert.equal(g.routeInfo('seoul','busan').days,control.routeInfo('seoul','busan').days);
    }
    assert.equal(g.cargoUpgradeCost(),8000);
  }
});
test('후보 비교는 동일 시드·정책의 장부 및 기준 데이터를 유지한다',()=>{
  const report=C.run({runs:2,seed:'candidate-pairs',days:[12]});
  const control=report.reports.find(r=>r.variant==='control');
  assert.equal(report.reports.length,7);
  assert.deepEqual(control.data.results.baseline,B.runBatch({runs:2,seed:'candidate-pairs',days:12},B.POLICIES,Core.Game).results.baseline);
  for(const group of report.reports)for(const s of group.summaries){
    const rows=group.data.results[s.policy],ref=control.data.results[s.policy];
    assert.deepEqual(rows.map(r=>r.seed),ref.map(r=>r.seed));
    assert.equal(s.pairedDelta,B.quantile(rows.map((r,i)=>r.finalAssets-ref[i].finalAssets),.5));
    for(const r of rows){
      assert.equal(r.finalDay,13);assert.equal(r.cargoUsed,0);
      assert.ok(Math.abs(r.finalCash-10000-r.netProfit)<1e-6);
    }
  }
});
test('잘못된 후보·기간 입력을 거부한다',()=>{
  assert.throws(()=>C.variantCore('unknown'));
  assert.throws(()=>C.run({variants:['cargo_low']}));
  assert.throws(()=>C.run({days:[60,60]}));
});

test('첫 화물 확장만 할인하며 이후 비용은 원본을 유지한다',()=>{
  const g=make('cargo_first_cut');g.cash=100000;
  assert.equal(g.upgradeCargo().cost,4000);
  assert.equal(g.cargoUpgradeCost(),15000);
  assert.equal(g.upgradeCargo().cost,15000);
  assert.equal(g.cargoUpgradeCost(),22000);
});
test('복합 후보는 세 변경만 합성하고 원본에 영향을 주지 않는다',()=>{
  for(const id of ['combo_15','combo_25']){
    const v=C.variantCore(id),p=C.VARIANTS[id];
    for(const city of Object.keys(Core.CITIES)){
      const a=Core.CITIES[city],b=v.CITIES[city];
      for(const product of Object.keys(a.modifiers)){
        const expected=product==='ginseng'?1+(a.modifiers[product]-1)*(1-p.compression):a.modifiers[product];
        assert.ok(Math.abs(b.modifiers[product]-expected)<1e-8);
      }
      assert.equal(JSON.stringify(a.production),JSON.stringify(b.production));
      assert.equal(JSON.stringify(a.consumption),JSON.stringify(b.consumption));
    }
    const g=new v.Game({seed:'combo'});g.cash=100000;
    assert.equal(g.upgradeCargo().cost,4000);
    assert.equal(g.cargoUpgradeCost(),15000);
    for(const cost of [4000,4500,9000])assert.equal(g.upgradeTransport().cost,cost);
    assert.equal(JSON.stringify(v.INTEL_LEVELS),JSON.stringify(Core.INTEL_LEVELS));
  }
  assert.equal(make('control').cargoUpgradeCost(),8000);
});
test('별도 시드 복합 검증은 기준군과 모든 관련 정책 및 장부를 일치시킨다',()=>{
  const report=C.run({runs:2,seed:'holdout-test',days:[12],variants:C.HOLDOUT_VARIANTS});
  assert.equal(report.reports.length,7);
  const control=report.reports.find(r=>r.variant==='control');
  assert.equal(control.data.results.baseline[0].seed,'holdout-test-0');
  for(const group of report.reports){
    if(group.variant.startsWith('combo'))assert.deepEqual(group.data.policies,control.data.policies);
    for(const s of group.summaries){
      const rows=group.data.results[s.policy],ref=control.data.results[s.policy];
      assert.deepEqual(rows.map(r=>r.seed),ref.map(r=>r.seed));
      assert.equal(s.pairedDelta,B.quantile(rows.map((r,i)=>r.finalAssets-ref[i].finalAssets),.5));
      for(const r of rows)assert.ok(Math.abs(r.finalCash-10000-r.netProfit)<1e-6);
    }
  }
});

test('native realm candidate loader preserves previous VM results and global isolation',()=>{
  const vm=require('node:vm');
  const globalCore=globalThis.MerchantGlobeCore;
  for(const id of Object.keys(C.VARIANTS).filter(id=>id!=='control')){
    const context={module:{exports:{}}};
    vm.runInNewContext(C.variantSource(id),context);
    const oldGame=context.module.exports.Game,newGame=C.variantCore(id).Game;
    for(const policy of ['baseline','mixed_first']){
      const args={seed:'loader-parity-'+id,days:60,policy};
      const old=B.simulate({...args,GameClass:oldGame});
      const next=B.simulate({...args,GameClass:newGame});
      assert.deepEqual(JSON.parse(JSON.stringify(next)),JSON.parse(JSON.stringify(old)));
    }
    assert.equal(globalThis.MerchantGlobeCore,globalCore);
  }
  assert.equal(C.variantCore('control'),Core);
});
test('completed candidate groups are reported exactly once',()=>{
  const groups=[];
  const report=C.run({runs:1,days:[2,3],variants:['control','combo_15'],
    onGroup:g=>groups.push([g.days,g.variant])});
  assert.deepEqual(groups,report.reports.map(g=>[g.days,g.variant]));
});

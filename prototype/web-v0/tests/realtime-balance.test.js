'use strict';
const assert=require('node:assert/strict');
const {Game}=require('../game-core.js');
const B=require('../simulation/realtime-balance.js');
function test(name,fn){fn();console.log('✓ '+name);}
test('고정 시드 실시간 실험은 결정적으로 재현된다',()=>{
  const cfg={seed:'repeat',days:14,policy:'logistics'};
  assert.deepEqual(B.simulate(cfg),B.simulate(cfg));
});
test('모든 전략은 동일한 경과 일수에 화물 없이 종료하고 장부를 일치시킨다',()=>{
  for(const policy of B.POLICIES){
    const r=B.simulate({seed:'accounting',days:20,policy});
    assert.equal(r.finalDay,21);
    assert.equal(r.cargoUsed,0);
    assert.equal(r.finalAssets,r.finalCash);
    assert.ok(Math.abs(r.finalCash-10000-r.netProfit)<1e-6);
    assert.ok(Math.abs(Object.values(r.productNet).reduce((a,b)=>a+b,0)-(r.realizedProfit-r.transportCost+r.explorationCost))<1e-6);
    assert.equal(Object.values(r.tradeRoutes).reduce((a,b)=>a+b,0),r.trades);
    assert.equal(Object.values(r.routePairs).reduce((a,b)=>a+b,0),r.trades);
    assert.equal(r.estimateError.length,r.trades);
    assert.equal(r.informationAges.length,r.trades);
    assert.ok(r.routeSavings>=0);
    if(policy==='baseline') assert.equal(r.investmentCost,0);
    if(policy!=='logistics') assert.equal(r.routeSavings,0);
  }
});
test('미관측 원격 가격은 결정에 사용하지 않는다',()=>{
  const g=new Game({seed:'visibility'});
  assert.deepEqual(B.opportunities(g,10),[]);
  g.captureIntel('busan',['rice']);
  const original=g.marketInfo.bind(g),execute=g.executionPrice.bind(g);
  g.marketInfo=(id,...args)=>{assert.equal(id,g.cityId);return original(id,...args);};
  g.executionPrice=(id,...args)=>{assert.equal(id,g.cityId);return execute(id,...args);};
  assert.ok(B.opportunities(g,10).every(x=>x.destinationId==='busan'&&x.productId==='rice'));
});
test('투자는 운송 및 운영 자금 유보 규칙을 적용한다',()=>{
  const g=new Game({seed:'reserve'});
  assert.equal(B.investment(g,'baseline'),null);
  for(const policy of ['cargo','intel','logistics']) assert.equal(B.investment(g,policy),null);
  g.cash=20000;
  assert.equal(B.investment(g,'cargo'),'upgradeCargo');
  assert.equal(B.investment(g,'intel'),'upgradeIntel');
  assert.equal(B.investment(g,'logistics'),'upgradeTransport');
});
test('동일한 시드 세트를 비교하며 짝지은 자산 차이를 계산한다',()=>{
  const report=B.runBatch({runs:3,days:12,seed:'paired'});
  const baseline=report.results.baseline;
  for(const policy of B.POLICIES){
    const rows=report.results[policy],s=report.summaries[policy];
    assert.deepEqual(rows.map(x=>x.seed),baseline.map(x=>x.seed));
    assert.equal(s.pairedMedianAssetDelta,B.quantile(rows.map((x,i)=>x.finalAssets-baseline[i].finalAssets),.5));
    assert.ok(s.pairedWinRate>=0&&s.pairedWinRate<=1);
  }
  assert.equal(report.summaries.baseline.pairedMedianAssetDelta,0);
});
test('무거래 및 수익 없는 배치에서 집중도를 0%로 오인하지 않는다',()=>{
  const row=B.simulate({seed:'short',days:1,policy:'baseline'});
  const s=B.summarize([row]);
  assert.equal(s.topProduct.share,null);
  assert.equal(s.lossTradeRate,null);
  assert.equal(s.estimateMeanAbsoluteError,null);
  assert.ok(s.warnings.includes('실제 거래 없음'));
});
test('투자 전략은 정해진 분야에만 투자하며 동일 조건 운송비 절감액을 합산한다',()=>{
  for(const policy of B.POLICIES){
    const r=B.simulate({seed:'investment',days:30,policy});
    const action={cargo:'upgradeCargo',intel:'upgradeIntel',logistics:'upgradeTransport'}[policy];
    assert.ok(r.investments.every(x=>x.type===action));
    assert.equal(r.investmentCost,r.investments.reduce((a,b)=>a+b.cost,0));
  }
});
test('잘못된 실험 범위와 전략을 거부한다',()=>{
  for(const input of [{runs:0},{runs:1.5},{days:366},{days:0},{seed:''}]) assert.throws(()=>B.runBatch(input));
  assert.throws(()=>B.simulate({policy:'unknown'}));
});

test('진단 정책은 기본 4종을 유지하고 동일한 시드·장부로 비교한다',()=>{
  const report=B.runBatch({runs:2,days:12,seed:'diagnostic'},B.DIAGNOSTIC_POLICIES);
  assert.equal(report.policies.length,14);
  assert.equal(B.POLICIES.length,4);
  for(const policy of report.policies){
    for(const [i,row] of report.results[policy].entries()){
      assert.equal(row.seed,report.results.baseline[i].seed);
      assert.equal(row.finalDay,13);
      assert.equal(row.cargoUsed,0);
      assert.ok(Math.abs(row.finalCash-10000-row.netProfit)<1e-6);
      assert.equal(row.cargoFill.length,row.trades);
      assert.ok(row.cargoFill.every(x=>x>0&&x<=1));
      assert.equal(Object.values(row.tradeLimits).reduce((a,b)=>a+b,0),row.trades);
      if(policy.endsWith('_first')&&policy!=='mixed_first') assert.ok(row.investments.length<=1);
      if(policy==='mixed_first') assert.equal(new Set(row.investments.map(x=>x.type)).size,row.investments.length);
      if(policy.endsWith('_no_ginseng')) assert.ok(!Object.hasOwn(row.productNet,'ginseng'));
    }
  }
});
test('투자 유보 및 물류 회수 조건을 구분한다',()=>{
  const g=new Game({seed:'diagnostic-investment'});g.cash=20000;
  assert.equal(B.investment(g,'cargo_delayed'),null);
  assert.equal(B.investment(g,'logistics_payback',{remaining:365,routeHistory:[]}),null);
  const routeHistory=Array.from({length:5},()=>({level:0,nextSaving:100,days:1}));
  assert.equal(B.investment(g,'logistics_payback',{remaining:10,routeHistory}),null);
  assert.equal(B.investment(g,'logistics_payback',{remaining:60,routeHistory}),'upgradeTransport');
  g.cargoUpgradeLevel=1;assert.equal(B.investment(g,'cargo_first'),null);
});
test('기본 배치와 동일 설정의 진단 기본 정책 결과가 일치한다',()=>{
  const cfg={runs:2,days:12,seed:'compatibility'};
  assert.deepEqual(B.runBatch(cfg).results.baseline,B.runBatch(cfg,B.DIAGNOSTIC_POLICIES).results.baseline);
});
test('진단 실행기는 기간별 결과를 구분한다',()=>{
  const D=require('../simulation/realtime-diagnostics.js');
  const report=D.run({runs:1,days:[2,3],seed:'horizons'});
  assert.deepEqual(report.reports.map(r=>r.config.days),[2,3]);
  assert.throws(()=>D.run({runs:1,days:[2,2]}));
});

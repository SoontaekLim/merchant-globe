'use strict';
const assert=require('node:assert/strict');
const {GameV091}=require('../game-core.js');
const B=require('../simulation/realtime-balance.js');
const D=require('../simulation/economy-diversity.js');
function test(n,f){f();console.log('✓ '+n);}
test('다양성 기록은 기본 거래 결과나 난수를 변경하지 않는다',()=>{
  const cfg={seed:'diversity-parity',days:30,policy:'intel_first'};
  const {diversity,...row}=B.simulate({...cfg,collectDiversity:true});
  assert.deepEqual(row,B.simulate(cfg));
  assert.equal(Object.values(diversity.selectedProducts).reduce((a,b)=>a+b,0),row.trades);
});
test('모든 거래 판단은 공개 관측 및 현지 가격만 사용한다',()=>{
  const g=new GameV091({seed:'diversity-visible'});
  g.captureIntel('busan',['rice']);
  const old=g.executionPrice.bind(g),market=g.getMarketState.bind(g);
  g.executionPrice=(city,...args)=>{assert.equal(city,g.cityId);return old(city,...args);};
  g.getMarketState=(city,...args)=>{assert.equal(city,g.cityId);return market(city,...args);};
  for(const mode of B.TRADE_MODES)assert.ok(B.opportunities(g,10,false,mode).every(x=>x.productId==='rice'&&x.destinationId==='busan'));
  assert.throws(()=>B.opportunities(g,10,false,'invalid'));
});
test('동일 시드 비교와 인삼 제외·화물 단계 제한을 검증한다',()=>{
  const cfg={runs:2,days:60,seed:'diversity-test'};
  const r=D.run(cfg);
  assert.deepEqual(r,D.run(cfg));
  for(const [id,rows] of Object.entries(r.results))for(const [i,row] of rows.entries()){
    assert.equal(row.seed,r.results.baseline[i].seed);
    assert.equal(row.finalDay,61);assert.equal(row.cargoUsed,0);
    if(id==='intel_no_ginseng'){assert.ok(!Object.hasOwn(row.productNet,'ginseng'));assert.ok(row.intelLevel<=1);}
    if(id.endsWith('cap2'))assert.ok(row.cargoLevel<=2);
    if(id.endsWith('cap3'))assert.ok(row.cargoLevel<=3);
    const q=r.summaries[id].diversity;
    for(const p of q.products){
      assert.ok(p.opportunityRate<=p.observedRate);
      if(p.profitableRate!==null)assert.ok(p.profitableRate>=0&&p.profitableRate<=1);
    }
    assert.ok(q.effectiveProducts===null||q.effectiveProducts>=1-1e-9&&q.effectiveProducts<=12+1e-9);
  }
});
test('거래 없는 경우 집중도나 성공률을 0으로 오인하지 않는다',()=>{
  const q=D.aggregate([B.simulate({days:1,seed:'empty-diversity',collectDiversity:true})]);
  assert.equal(q.effectiveProducts,null);
  assert.equal(q.ginsengProfitShare,null);
  assert.equal(q.ginsengAlternativeWhenSelected,null);
  assert.ok(q.products.every(p=>p.selectedShare===null&&p.profitableRate===null));
});

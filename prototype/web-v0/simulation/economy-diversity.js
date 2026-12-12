'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {PRODUCTS}=require('../game-core.js');
const B=require('./realtime-balance.js');
const GROUPS=Object.freeze({
  baseline:{policy:'baseline'},
  intel_first:{policy:'intel_first'},
  intel_return:{policy:'intel_first',tradeMode:'return_day'},
  intel_cautious:{policy:'intel_first',tradeMode:'freshness_cautious'},
  intel_no_ginseng:{policy:'intel_first',excludeGinseng:true},
  cargo_first:{policy:'cargo_first'},
  cargo_adaptive:{policy:'cargo_adaptive'},
  cargo_adaptive_cap2:{policy:'cargo_adaptive',cargoCap:2},
  cargo_adaptive_cap3:{policy:'cargo_adaptive',cargoCap:3},
  mixed_first:{policy:'mixed_first'},
  adaptive_mixed_cap2:{policy:'adaptive_mixed',cargoCap:2}
});
// The exclusion control uses the same one-step intel policy as its reference.
const sum=a=>a.reduce((x,y)=>x+y,0);
const ratio=(a,b)=>b?a/b:null;
function aggregate(rows){
  const maps=['observedDecisions','opportunityDecisions','opportunityRoutes','selectedProducts','selectedRoutes','profitableProducts','realizedByProduct'];
  const totals=Object.fromEntries(maps.map(k=>[k,{}]));
  const keys=['decisions','alternativeDecisions','nonGinsengAlternativeDecisions','ginsengSelected','ginsengWithNonGinsengAlternative'];
  const counts=Object.fromEntries(keys.map(k=>[k,0]));
  for(const row of rows){
    const q=row.diversity;
    for(const k of keys)counts[k]+=q[k];
    for(const k of maps)for(const [id,n] of Object.entries(q[k]))totals[k][id]=(totals[k][id]||0)+n;
    assert.equal(sum(Object.values(q.selectedProducts)),row.trades);
    assert.equal(sum(Object.values(q.selectedRoutes)),row.trades);
    assert.ok(q.ginsengWithNonGinsengAlternative<=q.ginsengSelected);
    assert.ok(Math.abs(row.finalCash-10000-row.netProfit)<1e-6);
  }
  const trades=sum(rows.map(r=>r.trades));
  const products=PRODUCTS.map(p=>{
    const id=p.id,observed=totals.observedDecisions[id]||0,opportunities=totals.opportunityDecisions[id]||0,
      selected=totals.selectedProducts[id]||0,profitable=totals.profitableProducts[id]||0;
    return {id,observedRate:ratio(observed,counts.decisions),opportunityRate:ratio(opportunities,counts.decisions),
      selectedShare:ratio(selected,trades),profitableRate:ratio(profitable,selected),
      net:totals.realizedByProduct[id]||0,netPerTrade:ratio(totals.realizedByProduct[id]||0,selected)};
  });
  const shares=products.map(p=>p.selectedShare||0);
  const routes=Object.entries(totals.selectedRoutes).map(([id,n])=>({id,share:ratio(n,trades)})).sort((a,b)=>b.share-a.share);
  const positive=sum(products.map(p=>Math.max(0,p.net)));
  return {...counts,alternativeRate:ratio(counts.alternativeDecisions,counts.decisions),
    nonGinsengAlternativeRate:ratio(counts.nonGinsengAlternativeDecisions,counts.decisions),
    ginsengAlternativeWhenSelected:ratio(counts.ginsengWithNonGinsengAlternative,counts.ginsengSelected),
    effectiveProducts:trades?1/sum(shares.map(s=>s*s)):null,
    averageDistinctProducts:sum(rows.map(r=>Object.keys(r.diversity.selectedProducts).length))/rows.length,
    positiveProducts:products.filter(p=>p.net>0).length,
    ginsengProfitShare:ratio(Math.max(0,products.find(p=>p.id==='ginseng').net),positive),
    products,routes,totals};
}
function run({runs=50,days=180,seed='diversity-v1'}={}){
  if(!Number.isSafeInteger(runs)||runs<1||runs>1000||!Number.isSafeInteger(days)||days<1||days>365||typeof seed!=='string'||!seed)throw Error('invalid options');
  const results={},summaries={};
  for(const [id,config] of Object.entries(GROUPS)){
    const rows=Array.from({length:runs},(_,i)=>B.simulate({seed:seed+'-'+i,days,...config,collectDiversity:true}));
    results[id]=rows;
    const s=B.summarize(rows),delta=rows.map((r,i)=>r.finalAssets-results.baseline[i].finalAssets);
    summaries[id]={...s,pairedMedianAssetDelta:B.quantile(delta,.5),pairedWinRate:delta.filter(x=>x>0).length/runs,diversity:aggregate(rows)};
  }
  return {format:1,economyVersion:'0.9.1',runs,days,seed,groups:GROUPS,summaries,results};
}
function main(argv){
  const cfg={};let output='reports/economy-diversity.json';
  for(let i=0;i<argv.length;i++){
    const a=argv[i];
    if(a==='--runs'||a==='--days')cfg[a.slice(2)]=Number(argv[++i]);
    else if(a==='--seed')cfg.seed=argv[++i];
    else if(a==='--output')output=argv[++i];
    else throw Error('unknown argument '+a);
  }
  const report=run(cfg);
  for(const [group,s] of Object.entries(report.summaries)){
    const q=s.diversity;
    console.log('DIVERSITY '+JSON.stringify({group,median:s.medianFinalAssets,p10:s.p10,win:s.pairedWinRate,
      fill:s.averageCargoFill,cash:s.cashLimitShare,cargoLevel:s.averageCargoLevel,investment:s.averageInvestment,
      loss:s.lossTradeRate,noTrade:s.noTradeRate,topPair:s.topPair,ginsengProfit:q.ginsengProfitShare,
      alternative:q.alternativeRate,ginsengAlternative:q.ginsengAlternativeWhenSelected,
      effectiveProducts:q.effectiveProducts,distinct:q.averageDistinctProducts,positive:q.positiveProducts,
      products:q.products}));
  }
  const file=path.resolve(output);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report));
}
if(require.main===module)main(process.argv.slice(2));
module.exports={GROUPS,aggregate,run};

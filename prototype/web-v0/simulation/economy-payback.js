'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const B=require('./realtime-balance.js');
const GROUPS=Object.freeze({
  cap0:{policy:'cargo_adaptive',cargoCap:0},
  cap1:{policy:'cargo_adaptive',cargoCap:1},
  cap2:{policy:'cargo_adaptive',cargoCap:2},
  cap3:{policy:'cargo_adaptive',cargoCap:3},
  adaptive:{policy:'cargo_adaptive'},
  first:{policy:'cargo_first'},
  payback90:{policy:'cargo_payback_90'},
  payback180:{policy:'cargo_payback_180'}
});
function compare(rows,ref){
  const delta=rows.map((r,i)=>{
    assert.equal(r.seed,ref[i].seed);
    return r.finalAssets-ref[i].finalAssets;
  });
  return {medianDelta:B.quantile(delta,.5),p10Delta:B.quantile(delta,.1),win:delta.filter(x=>x>0).length/delta.length,
    tie:delta.filter(x=>x===0).length/delta.length};
}
function run({runs=100,days=365,seed='cargo-payback-v1'}={}){
  if(!Number.isSafeInteger(runs)||runs<1||runs>1000||!Number.isSafeInteger(days)||days<1||days>365||typeof seed!=='string'||!seed)throw Error('invalid payback options');
  const results={},summaries={};
  for(const [id,config] of Object.entries(GROUPS)){
    const rows=Array.from({length:runs},(_,i)=>B.simulate({seed:seed+'-'+i,days,...config}));
    for(const row of rows){
      assert.equal(row.finalDay,days+1);
      assert.equal(row.cargoUsed,0);
      assert.ok(Math.abs(row.finalCash-10000-row.netProfit)<1e-6);
    }
    results[id]=rows;
    const s=B.summarize(rows);
    summaries[id]={...s,vsNoInvestment:compare(rows,results.cap0)};
  }
  const stages=[1,2,3].map(level=>{
    const current=results['cap'+level],previous=results['cap'+(level-1)];
    const upgraded=current.map((r,i)=>({r,previous:previous[i]})).filter(x=>x.r.cargoLevel===level);
    const reached=upgraded.length;
    return {level,reached,all:compare(current,previous),
      reachedOnly:reached?compare(upgraded.map(x=>x.r),upgraded.map(x=>x.previous)):null};
  });
  return {format:1,economyVersion:'0.9.1',runs,days,seed,groups:GROUPS,summaries,stages,results};
}
function main(argv){
  const cfg={};let output='reports/economy-payback.json';
  for(let i=0;i<argv.length;i++){
    const a=argv[i];
    if(a==='--runs'||a==='--days')cfg[a.slice(2)]=Number(argv[++i]);
    else if(a==='--seed')cfg.seed=argv[++i];
    else if(a==='--output')output=argv[++i];
    else throw Error('unknown argument '+a);
  }
  const report=run(cfg);
  for(const [group,s] of Object.entries(report.summaries)){
    console.log('PAYBACK '+JSON.stringify({group,median:s.medianFinalAssets,p10:s.p10,win:s.vsNoInvestment.win,delta:s.vsNoInvestment.medianDelta,
      investment:s.averageInvestment,level:s.averageCargoLevel,fill:s.averageCargoFill,cash:s.cashLimitShare,loss:s.lossTradeRate,noTrade:s.noTradeRate}));
  }
  for(const stage of report.stages)console.log('STAGE '+JSON.stringify(stage));
  const file=path.resolve(output);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report));
}
if(require.main===module)main(process.argv.slice(2));
module.exports={GROUPS,compare,run};

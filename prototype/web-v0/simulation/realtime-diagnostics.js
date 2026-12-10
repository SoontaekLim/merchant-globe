'use strict';
const fs=require('node:fs');
const path=require('node:path');
const B=require('./realtime-balance.js');
function run({runs=100,seed='realtime-balance',days=[60,180,365]}={}){
  if(!Array.isArray(days)||!days.length||new Set(days).size!==days.length) throw Error('invalid horizons');
  const reports=days.map(day=>B.runBatch({runs,seed,days:day},B.DIAGNOSTIC_POLICIES));
  return {format:1,runs,seed,days,policies:B.DIAGNOSTIC_POLICIES.slice(),reports};
}
function main(argv){
  const cfg={};let output='reports/realtime-diagnostics.json';
  for(let i=0;i<argv.length;i++){
    const arg=argv[i];
    if(arg==='--runs') cfg.runs=Number(argv[++i]);
    else if(arg==='--seed') cfg.seed=argv[++i];
    else if(arg==='--days') cfg.days=String(argv[++i]).split(',').map(Number);
    else if(arg==='--output') output=argv[++i];
    else throw Error('unknown argument: '+arg);
  }
  const data=run(cfg);
  for(const report of data.reports){
    for(const s of Object.values(report.summaries)){
      console.log('DIAGNOSTIC '+JSON.stringify({days:report.config.days,policy:s.policy,median:Math.round(s.medianFinalAssets),
        p10:Math.round(s.p10),p90:Math.round(s.p90),net:Math.round(s.averageNetProfit),trades:s.averageTrades,
        investment:Math.round(s.averageInvestment),win:s.pairedWinRate,delta:s.pairedMedianAssetDelta,
        recovery:s.logisticsRecoveryRatio,topProduct:s.topProduct,topPair:s.topPair,fill:s.averageCargoFill,
        cashLimit:s.cashLimitShare,cargoLimit:s.cargoLimitShare,firstDay:s.medianFirstInvestmentDay,
        levels:[s.averageCargoLevel,s.averageIntelLevel,s.averageTransportLevel],
        noTrade:s.noTradeRate,loss:s.lossTradeRate}));
    }
  }
  const file=path.resolve(output);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(data));
  console.log('Diagnostics: '+file);
}
if(require.main===module) main(process.argv.slice(2));
module.exports={run};

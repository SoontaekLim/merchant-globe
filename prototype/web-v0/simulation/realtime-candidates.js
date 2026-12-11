'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Core=require('../game-core.js');
const B=require('./realtime-balance.js');

// Screening parameters only; never load these variants in the browser or saves.
const VARIANTS=Object.freeze({
  control:Object.freeze({axis:'control'}),
  ginseng_25:Object.freeze({axis:'ginseng',compression:.25}),
  ginseng_50:Object.freeze({axis:'ginseng',compression:.50}),
  cargo_moderate:Object.freeze({axis:'cargo',initial:6000,increment:4500}),
  cargo_low:Object.freeze({axis:'cargo',initial:4000,increment:3000}),
  logistics_moderate:Object.freeze({axis:'logistics',second:6000,third:12000}),
  logistics_low:Object.freeze({axis:'logistics',second:4500,third:9000}),
  ginseng_15:Object.freeze({axis:'ginseng',compression:.15}),
  cargo_first_cut:Object.freeze({axis:'cargo',firstCost:4000}),
  combo_15:Object.freeze({axis:'combo',compression:.15,firstCost:4000,second:4500,third:9000}),
  combo_25:Object.freeze({axis:'combo',compression:.25,firstCost:4000,second:4500,third:9000})
});
const SCREENING_VARIANTS=Object.freeze(['control','ginseng_25','ginseng_50','cargo_moderate','cargo_low','logistics_moderate','logistics_low']);
const HOLDOUT_VARIANTS=Object.freeze(['control','ginseng_15','ginseng_25','cargo_first_cut','logistics_low','combo_15','combo_25']);
const POLICY_GROUPS=Object.freeze({
  ginseng:['baseline','intel_first','intel','mixed_first'],
  cargo:['baseline','cargo','cargo_first','cargo_delayed','mixed_first'],
  logistics:['baseline','logistics','logistics_first','logistics_delayed','logistics_payback','mixed_first']
});
const ALL_POLICIES=[...new Set(Object.values(POLICY_GROUPS).flat())];
const source=fs.readFileSync(path.join(__dirname,'../game-core.js'),'utf8');
function one(text,old,next){
  if(text.split(old).length!==2) throw Error('experiment source changed: '+old);
  return text.replace(old,next);
}
function variantSource(id){
  if(!Object.hasOwn(VARIANTS,id)) throw Error('unknown variant: '+id);
  if(id==='control') return source;
  const v=VARIANTS[id];let code=source;
  if(v.compression!==undefined){
    let count=0;
    code=code.replace(/modifiers: \{[^\n]+\}/g,line=>{
      let n=0;
      const updated=line.replace(/ginseng: (\d+(?:\.\d+)?)/g,(_,raw)=>{
        n++;count++;
        return 'ginseng: '+(1+(Number(raw)-1)*(1-v.compression)).toFixed(4);
      });
      if(n!==1) throw Error('unexpected ginseng modifier');
      return updated;
    });
    if(count!==Object.keys(Core.CITIES).length) throw Error('unexpected city count');
  }
  if(v.firstCost!==undefined){
    code=one(code,'return 8000 + this.cargoUpgradeLevel * 7000;',
      'return this.cargoUpgradeLevel === 0 ? '+v.firstCost+' : 8000 + this.cargoUpgradeLevel * 7000;');
  }else if(v.initial!==undefined){
    code=one(code,'return 8000 + this.cargoUpgradeLevel * 7000;',
      'return '+v.initial+' + this.cargoUpgradeLevel * '+v.increment+';');
  }
  if(v.second!==undefined){
    code=one(code,'Object.freeze({ discount: 20, cost: 9000 })',
      'Object.freeze({ discount: 20, cost: '+v.second+' })');
    code=one(code,'Object.freeze({ discount: 30, cost: 18000 })',
      'Object.freeze({ discount: 30, cost: '+v.third+' })');
  }
  return code;
}
function variantCore(id){
  if(id==='control') return Core;
  const code=variantSource(id);
  // Trusted repository code only. Separate lexical scope and export object,
  // but use native intrinsics to avoid cross-realm overhead in the hot loop.
  // This is NOT a security sandbox for untrusted scripts.
  const localGlobal={},localModule={exports:{}};
  const load=vm.runInThisContext('(function(module, window, globalThis){\n'+code+'\n})',
    {filename:'game-core-'+id+'.js'});
  load(localModule,undefined,localGlobal);
  return localModule.exports;
}
function summarizeComparison(current,control,policy){
  const s=current.summaries[policy],c=control.summaries[policy];
  const rows=current.results[policy],ref=control.results[policy];
  const delta=rows.map((r,i)=>{
    if(r.seed!==ref[i].seed) throw Error('unpaired seed');
    return r.finalAssets-ref[i].finalAssets;
  });
  const positive=Object.values(s.productNet).filter(x=>x>0).reduce((a,b)=>a+b,0);
  return {policy,median:s.medianFinalAssets,p10:s.p10,p90:s.p90,net:s.averageNetProfit,
    trades:s.averageTrades,loss:s.lossTradeRate,noTrade:s.noTradeRate,
    ginsengShare:positive?Math.max(0,s.productNet.ginseng||0)/positive:null,
    topProduct:s.topProduct,topPair:s.topPair,positiveProducts:Object.values(s.productNet).filter(x=>x>0).length,
    investment:s.averageInvestment,fill:s.averageCargoFill,cashLimit:s.cashLimitShare,cargoLimit:s.cargoLimitShare,
    recovery:s.logisticsRecoveryRatio,levels:[s.averageCargoLevel,s.averageIntelLevel,s.averageTransportLevel],
    controlMedian:c.medianFinalAssets,controlP10:c.p10,pairedDelta:B.quantile(delta,.5),
    pairedWin:delta.filter(x=>x>0).length/delta.length,pairedTie:delta.filter(x=>x===0).length/delta.length,
    baselineWin:s.pairedWinRate};
}
function run({runs=50,seed='realtime-balance',days=[60,365],variants=SCREENING_VARIANTS,onGroup=()=>{}}={}){
  if(!Array.isArray(days)||!days.length||new Set(days).size!==days.length) throw Error('invalid horizons');
  if(!Array.isArray(variants)||!variants.includes('control')||new Set(variants).size!==variants.length||
    variants.some(id=>!Object.hasOwn(VARIANTS,id))) throw Error('invalid variants');
  const reports=[];
  for(const horizon of days){
    const cfg={runs,seed,days:horizon};
    const control=B.runBatch(cfg,ALL_POLICIES,Core.Game);
    for(const id of variants){
      const v=VARIANTS[id],policies=id==='control'||v.axis==='combo'?ALL_POLICIES:POLICY_GROUPS[v.axis];
      const data=id==='control'?control:B.runBatch(cfg,policies,variantCore(id).Game);
      const summaries=policies.map(policy=>summarizeComparison(data,control,policy));
      const group={days:horizon,variant:id,parameters:v,summaries,data};
      reports.push(group);
      onGroup(group);
    }
  }
  return {format:1,runs,seed,days,variants,reports};
}
function main(argv){
  const cfg={};let output='reports/realtime-candidates.json';
  for(let i=0;i<argv.length;i++){
    const arg=argv[i];
    if(arg==='--runs') cfg.runs=Number(argv[++i]);
    else if(arg==='--seed') cfg.seed=argv[++i];
    else if(arg==='--days') cfg.days=String(argv[++i]).split(',').map(Number);
    else if(arg==='--variants') cfg.variants=String(argv[++i]).split(',');
    else if(arg==='--output') output=argv[++i];
    else throw Error('unknown argument: '+arg);
  }
  const report=run({...cfg,onGroup:group=>{
    for(const s of group.summaries){
      console.log('CANDIDATE '+JSON.stringify({days:group.days,variant:group.variant,...s}));
    }
    console.log('COMPLETED '+group.days+' days '+group.variant);
  }});
  const file=path.resolve(output);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(report));
  console.log('Candidate report: '+file);
}
if(require.main===module)main(process.argv.slice(2));
module.exports={VARIANTS,SCREENING_VARIANTS,HOLDOUT_VARIANTS,POLICY_GROUPS,variantSource,variantCore,run};

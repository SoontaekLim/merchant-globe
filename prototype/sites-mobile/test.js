'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {build,out,root}=require('./build.js');
const frozen=process.env.SITES_BASELINE_ROOT;
if(!frozen)throw Error('SITES_BASELINE_ROOT required for frozen economy parity');
const nativeCore=require(path.join(path.resolve(frozen),'game-core.js'));
const nativeRT=require(path.join(path.resolve(frozen),'realtime-core.js'));
const manifest=build();
// Compare every deployed byte against the fixed original, allowing only the
// three reviewed UI assets to differ. The unconnected contract module is excluded.
const changed=manifest.files.filter(row=>!fs.readFileSync(path.join(out,row.file)).equals(fs.readFileSync(path.join(path.resolve(frozen),row.file)))).map(row=>row.file).sort();
assert.deepEqual(changed,['index.html','realtime-app.js','realtime.css']);
assert.equal(manifest.files.length,15);
const read=name=>fs.readFileSync(path.join(out,name),'utf8');
for(const row of manifest.files){
  assert.deepEqual(fs.readFileSync(path.join(out,row.file)),fs.readFileSync(path.join(root,row.file)));
}
for(const page of ['index.html','classic.html']){
  for(const m of read(page).matchAll(/(?:src|href)="([^"]+)"/g)){
    const name=m[1].replace(/^\.\//,'');
    assert.ok(manifest.files.some(f=>f.file===name),'Missing asset '+name);
  }
}
// Execute packaged scripts through browser-global exports, not require().
const context=vm.createContext({});context.window=context;
for(const name of ['game-core.js','trade-ux.js','realtime-core.js','market-decision.js','remote-comparison.js','event-context.js','growth-plan.js']){
  vm.runInContext(read(name),context,{filename:name});
}
const browserCore=context.MerchantGlobeCore,browserRT=context.MerchantGlobeRealtime;
assert.ok(browserCore.GameV091&&browserRT.RealtimeSession);
const plain=x=>JSON.parse(JSON.stringify(x));
function session(Core,RT,seed){return new RT.RealtimeSession({GameClass:Core.GameV091,seed,startedAtMs:100000,msPerDay:1000});}
function state(s){return plain({economy:s.game.exportCheckpoint(),transit:s.transit,nowMs:s.nowMs,totals:s.performanceTotals(),save:s.toSave()});}
function compare(a,b){assert.deepEqual(state(a),state(b));}
let checkpoints=0;
for(let i=0;i<30;i++){
  const seed='sites-parity-v1-'+i;
  const a=session(nativeCore,nativeRT,seed),b=session(browserCore,browserRT,seed);
  compare(a,b);checkpoints++;
  for(const [type,data] of [['upgradeCargo',{}],['buy',{productId:'rice',qty:2}],['buy',{productId:'fish',qty:1}],['startTravel',{destinationId:'busan'}]]){
    assert.deepEqual(plain(a.perform(type,data,a.nowMs)),plain(b.perform(type,data,b.nowMs)));
    compare(a,b);checkpoints++;
  }
  a.perform('setSpeed',{msPerDay:2000},a.nowMs+100);
  b.perform('setSpeed',{msPerDay:2000},b.nowMs+100);
  a.checkpointNow();b.checkpointNow();compare(a,b);checkpoints++;
  const target=a.nowMs+365*2000;
  const aa=nativeRT.restoreSave(plain(a.toSave()),nativeCore.GameV091,target);
  const bb=browserRT.restoreSave(plain(b.toSave()),browserCore.GameV091,target);
  compare(aa,bb);checkpoints++;
  for(const productId of ['rice','fish']){
    assert.deepEqual(plain(aa.perform('sell',{productId,qty:aa.game.inventory[productId].qty},aa.nowMs)),plain(bb.perform('sell',{productId,qty:bb.game.inventory[productId].qty},bb.nowMs)));
    compare(aa,bb);checkpoints++;
  }
  // Old replay tail and checkpoint are both tested; browser host persistence
  // is deliberately not claimed by this Node VM contract.
}
console.log('SITES_PARITY '+JSON.stringify({seeds:30,checkpoints,status:'pass',scope:'static assets and browser-global engine; not hosted browser'}));

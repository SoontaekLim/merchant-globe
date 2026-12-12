'use strict';
// Mobile preview: package only pinned, byte-identical static runtime files.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=process.env.SITES_MOBILE_ROOT?path.resolve(process.env.SITES_MOBILE_ROOT):path.resolve(__dirname,'..','..','prototype','web-v0');
const out=path.resolve(__dirname,'dist');
const baseline="def96a20d80490af15cc0c3c58c00ea7879ed106";
const files=[
  {
    "file": "app.js",
    "blob": "abb1bdb877216071b3a6cb87c0ac87fc3b60c571"
  },
  {
    "file": "classic.html",
    "blob": "4ee1bbd584781422dad834148d53679809566f0a"
  },
  {
    "file": "event-context.js",
    "blob": "525dd5c0f373bfe0ccaa5ac2f546002920aadd47"
  },
  {
    "file": "game-core.js",
    "blob": "a34ffb09bb52eeee590fddfe8f17b678df3de9ad"
  },
  {
    "file": "growth-plan.js",
    "blob": "f123e99817e2fe7d0b56fc526f5a321594d17fbe"
  },
  {
    "file": "index.html",
    "blob": "f595b8e97d49059939fd5d39be53fd801855c057"
  },
  {
    "file": "market-decision.js",
    "blob": "997ab06f4c51dcc69748f4d2d9bb7c20561880f8"
  },
  {
    "file": "play-report.js",
    "blob": "b76447ef8c407ba6104042fd9a1df5238dfdd76f"
  },
  {
    "file": "realtime-app.js",
    "blob": "797155d214c80a23a95d5d91ef45e68fd5770de9"
  },
  {
    "file": "realtime-core.js",
    "blob": "47b7ba47f816ebeb042d263d8328550053c98b0e"
  },
  {
    "file": "realtime.css",
    "blob": "08b655c98999c5364c2d55543e2e2574d3384786"
  },
  {
    "file": "remote-comparison.js",
    "blob": "82401825b1fe3ea8d24299981c3eff0d87595225"
  },
  {
    "file": "save-system.js",
    "blob": "ed9518dfd897d3b86b39cdb1b2d2d17e57d7d4a7"
  },
  {
    "file": "styles.css",
    "blob": "aa467620c6875ddfb4b6486eafb8eceed414550a"
  },
  {
    "file": "trade-ux.js",
    "blob": "cffb780a0d9fd2e3946b6f856d74985bdc76eba7"
  }
];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const gitBlob=b=>crypto.createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex');
function build(){
  // Check all files before writing output. Git checkout line endings must match
  // canonical Git blobs (the CI runner is Linux).
  const entries=files.map(({file,blob})=>{
    const data=fs.readFileSync(path.join(root,file));
    if(gitBlob(data)!==blob)throw Error('Baseline bytes changed: '+file);
    return {file,blob,data,sha256:hash(data),bytes:data.length};
  });
  fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
  for(const {file,data} of entries)fs.writeFileSync(path.join(out,file),data);
  const manifest={format:1,baseline,economyVersion:'0.9.1',previewVersion:'mobile-ui-2-reset-fix',entry:'index.html',
    files:entries.map(({data,...row})=>row)};
  fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log('SITES_PACKAGE '+JSON.stringify({baseline,files:entries.length,bytes:entries.reduce((n,x)=>n+x.bytes,0)}));
  return manifest;
}
if(require.main===module)build();
module.exports={build,out,files,root};

'use strict';
// Mobile preview: package only pinned, byte-identical static runtime files.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=process.env.SITES_MOBILE_ROOT?path.resolve(process.env.SITES_MOBILE_ROOT):path.resolve(__dirname,'..','..','prototype','web-v0');
const out=path.resolve(__dirname,'dist');
const baseline="36c806d70915086de68dbbb1f8e0405191373998";
const files=[
  {
    "file": "app.js",
    "blob": "abb1bdb877216071b3a6cb87c0ac87fc3b60c571"
  },
  {
    "file": "art-cargo.svg",
    "blob": "4fbadcc4970adcc552f2ed436a4b61df735a08c9"
  },
  {
    "file": "art-ceramic.webp",
    "blob": "b72afaf1a07a931efcb9a416ebe3445f477c70c9"
  },
  {
    "file": "art-coin.svg",
    "blob": "e74434da5e6c06250c7f9fecd02cf42c2e5e1e54"
  },
  {
    "file": "art-contracts.svg",
    "blob": "09f9ff25079e17087ed6efc85873bc2b8d91ae97"
  },
  {
    "file": "art-copper.webp",
    "blob": "3b8e0d16ea06c1acec0ae419adf829855e0f3c46"
  },
  {
    "file": "art-cotton.webp",
    "blob": "524efa8c23b589a8bffa8b886d2b262c4a28f24f"
  },
  {
    "file": "art-fish.webp",
    "blob": "5ed1060f8125db24dba1eb91bf6fde39d3c56a98"
  },
  {
    "file": "art-ginseng.webp",
    "blob": "d58a2bc68d2a6a72b89760adb01a7f82b3b32bf0"
  },
  {
    "file": "art-growth.svg",
    "blob": "d275c2df61a4ad694f40be7f598a46be5a31f6a4"
  },
  {
    "file": "art-harbor.webp",
    "blob": "95f774f9a9d91a748625d72268f3018db1b55411"
  },
  {
    "file": "art-iron.webp",
    "blob": "e0ccfb325feab4aec742740e3870549409409e58"
  },
  {
    "file": "art-logo.webp",
    "blob": "08be1918c8e5c0fef428176d890c6b4d219befc7"
  },
  {
    "file": "art-market.svg",
    "blob": "d06f6eda7c445b6ee3030c44fa4d57dcef264cb7"
  },
  {
    "file": "art-more.svg",
    "blob": "42b9819f8bcd30f41ea526573ce23d8661363b74"
  },
  {
    "file": "art-move.svg",
    "blob": "bcf55e678d75207465f07e208212a021f6f9db37"
  },
  {
    "file": "art-paper.webp",
    "blob": "eb3d8a436321fdbec9ab475b593b0cd6633f6c5a"
  },
  {
    "file": "art-rice.webp",
    "blob": "f3b99944955d714ed7d1bb6f0cc0988c081f7869"
  },
  {
    "file": "art-scale.svg",
    "blob": "09a4d6f4d67e2556450a769426c3b8ca7ececfcd"
  },
  {
    "file": "art-ship.svg",
    "blob": "73249c1d7b05170174e30f1ecb5777406b96955a"
  },
  {
    "file": "art-shop.webp",
    "blob": "7f21af73ea4210c2cd8ce4b8248e926c46796dca"
  },
  {
    "file": "art-silk.webp",
    "blob": "9e83bafcf1c83711649fa5742a8cf77bb51d0211"
  },
  {
    "file": "art-spice.webp",
    "blob": "20922039d96d81ee5cb83ecd5d7939e5f7890b5f"
  },
  {
    "file": "art-start.webp",
    "blob": "5eff5c66708bf7e53d09ad325c96f5d245703843"
  },
  {
    "file": "art-tea.webp",
    "blob": "b56b0578f138a7bd50efa54381c7140a11c29841"
  },
  {
    "file": "art-timber.webp",
    "blob": "c587ee6d9b2f7bb26b8c8ef011c36691e1b7f7ad"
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
    "blob": "bc87c581bdfa1fc3d87a7c527d931fc5f2895894"
  },
  {
    "file": "market-decision.js",
    "blob": "997ab06f4c51dcc69748f4d2d9bb7c20561880f8"
  },
  {
    "file": "merchant-theme.css",
    "blob": "37c218af30b6a41743269c520e9657f433ec46fa"
  },
  {
    "file": "play-report.js",
    "blob": "b76447ef8c407ba6104042fd9a1df5238dfdd76f"
  },
  {
    "file": "realtime-app.js",
    "blob": "d5104cec0522994cde59fc7e5ef77b8e98fa810c"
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
  const manifest={format:1,baseline,economyVersion:'0.9.1',previewVersion:'renaissance-art-v1',entry:'index.html',
    files:entries.map(({data,...row})=>row)};
  fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log('SITES_PACKAGE '+JSON.stringify({baseline,files:entries.length,bytes:entries.reduce((n,x)=>n+x.bytes,0)}));
  return manifest;
}
if(require.main===module)build();
module.exports={build,out,files,root};

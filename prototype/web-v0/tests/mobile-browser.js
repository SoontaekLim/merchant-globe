'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'reports','mobile-browser');
fs.mkdirSync(output,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(pathname==='/favicon.ico'){res.writeHead(204);return res.end();}
  const name=pathname==='/'?'index.html':pathname.slice(1);
  if(!/^[a-z0-9-]+\.(html|js|css|webp|svg)$/.test(name)||!fs.existsSync(path.join(root,name))){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':mime[path.extname(name)],'Cache-Control':'no-store'});
  res.end(fs.readFileSync(path.join(root,name)));
});
const views=['market','cargo','move','contracts','more'];
async function overflow(page,label){
  const dims=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.ok(dims.scroll<=dims.w+1,label+' horizontal overflow '+JSON.stringify(dims));
}
async function appShell(page,label){
  const box=await page.evaluate(()=>{
    const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
    const content=document.getElementById('gameContent'), nav=document.querySelector('.rt-mobile-nav').getBoundingClientRect();
    return {w:innerWidth,h:innerHeight,docH:document.documentElement.scrollHeight,docW:document.documentElement.scrollWidth,
      docY:scrollY,shell:rect('gameShell'),hud:rect('gameHud'),content:rect('gameContent'),
      nav:{top:nav.top,bottom:nav.bottom,left:nav.left,right:nav.right},contentW:content.clientWidth,scrollW:content.scrollWidth};
  });
  const near=(a,b)=>Math.abs(a-b)<=1;
  assert.ok(near(box.shell.left,0)&&near(box.shell.top,0)&&near(box.shell.width,box.w)&&near(box.shell.height,box.h),label+' shell '+JSON.stringify(box));
  assert.ok(near(box.nav.left,0)&&near(box.nav.right,box.w)&&near(box.nav.bottom,box.h),label+' nav '+JSON.stringify(box));
  assert.ok(near(box.hud.bottom,box.content.top)&&near(box.content.bottom,box.nav.top)&&box.content.height>100,label+' content '+JSON.stringify(box));
  assert.ok(box.docH<=box.h+1&&box.docW<=box.w+1&&box.docY===0&&box.scrollW<=box.contentW+1,label+' outer/inner overflow '+JSON.stringify(box));
  return box;
}
async function tab(page,view){
  await page.locator('#nav-'+view).click();
  assert.equal(await page.locator('#nav-'+view).getAttribute('aria-current'),'page');
  for(const other of views){
    const panels=page.locator('[data-mobile-panel="'+other+'"]');
    for(let i=0;i<await panels.count();i++)assert.equal(await panels.nth(i).isVisible(),other===view,view+' -> '+other);
  }
  await overflow(page,view);
  await appShell(page,view);
}
async function state(page){
  return page.evaluate(()=>{
    const raw=JSON.parse(localStorage.getItem('merchant-globe.realtime.save.v0.9.1'));
    const s=window.MerchantGlobeRealtime.restoreSave(raw,window.MerchantGlobeCore.GameV091,raw.observedAtMs);
    return {cash:s.game.cash,city:s.game.cityId,qty:s.game.inventory.rice.qty,transit:s.transit,now:s.nowMs,day:s.game.day};
  });
}
async function enterTitle(page, label, screenshot){
  await page.locator('#titleScreen[open]').waitFor();
  const before=await state(page);
  const dimensions=await page.locator('#titleScreen').evaluate(e=>{
    const r=e.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight};
  });
  assert.ok(Math.abs(dimensions.x)<=1&&Math.abs(dimensions.y)<=1&&Math.abs(dimensions.w-dimensions.vw)<=1&&Math.abs(dimensions.h-dimensions.vh)<=1,label+' title '+JSON.stringify(dimensions));
  await page.waitForFunction(()=>[...document.querySelectorAll('#titleScreen img')].every(i=>i.complete&&i.naturalWidth>0));
  if(screenshot)await page.screenshot({path:screenshot,fullPage:false});
  await page.locator('#titleStart').click();
  assert.equal(await page.locator('#titleScreen').isVisible(),false);
  const after=await state(page);
  assert.equal(after.cash,before.cash);assert.equal(after.qty,before.qty);assert.equal(after.city,before.city);
}
async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const url='http://127.0.0.1:'+server.address().port;
    for(const width of [320,360,390,430,1280]){
      const context=await browser.newContext({viewport:{width,height:width===1280?900:844},isMobile:width!==1280,hasTouch:width!==1280});
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
      await page.goto(url);
      await enterTitle(page,String(width),path.join(output,width+'-title.png'));
      await page.locator('#marketList .rt-product-card').first().waitFor();
      // Wait until loading finishes, then report specific missing image URLs
      // rather than an opaque timeout when any single asset fails to decode.
      await page.waitForFunction(()=>[...document.querySelectorAll('.art-product')].length===24&&[...document.querySelectorAll('.art-product')].every(i=>i.complete));
      const broken=await page.locator('.art-product').evaluateAll(images=>images.filter(i=>i.naturalWidth===0).map(i=>i.getAttribute('src')));
      assert.deepEqual(broken,[],width+' broken product images');
      await overflow(page,width+' initial');
      if(width!==1280){
        assert.ok(await page.locator('.rt-mobile-nav').isVisible());
        const initial=await appShell(page,width+' initial');
        const scrolled=await page.evaluate(()=>{const c=document.getElementById('gameContent');c.scrollTop=c.scrollHeight;return c.scrollTop;});
        assert.ok(scrolled>0,'market scrolls internally');
        const after=await appShell(page,width+' scrolled');
        assert.deepEqual(after.hud,initial.hud);assert.deepEqual(after.nav,initial.nav);
        await page.evaluate(()=>{document.getElementById('gameContent').scrollTop=0;});
        const nav=await page.locator('.rt-mobile-nav').boundingBox();
        assert.ok(nav.y+nav.height<=844+1&&nav.y>=0);
        for(const view of views){
          const rect=await page.locator('#nav-'+view).boundingBox();
          assert.ok(rect.height>=44&&rect.width>=44,'touch target '+view);
        }
        assert.equal(await page.locator('.rt-product-detail:visible').count(),0);
        assert.equal(await page.locator('.rt-mobile-product:visible').count(),12);
        await page.screenshot({path:path.join(output,width+'-market.png'),fullPage:false});
        for(const view of views){await tab(page,view);if(width===390)await page.screenshot({path:path.join(output,'390-'+view+'.png'),fullPage:false});}
        await tab(page,'market');
        await page.locator('#mobile-product-rice').click();
        assert.equal(await page.locator('.rt-product-detail:visible').count(),1);
        assert.equal(await page.locator('.rt-product-card:visible').count(),1);
        await page.locator('#tradeQty').fill('1');
        assert.equal(await page.locator('.rt-product-detail:visible').count(),1);
        await overflow(page,width+' product');
        await appShell(page,width+' product');
        await page.screenshot({path:path.join(output,width+'-detail.png'),fullPage:false});
        if(width===390){
          const before=await state(page);
          await page.locator('.rt-product-selected .rt-buy').click();
          const bought=await state(page);assert.equal(bought.qty,1);assert.ok(bought.cash<before.cash);
          await tab(page,'move');
          await page.locator('#routeList .route-button').first().click();
          const travelling=await state(page);assert.ok(travelling.transit);assert.ok(travelling.cash<bought.cash);
          await tab(page,'market');
          assert.equal(await page.locator('.rt-product-detail:visible').count(),0);
          assert.ok(await page.locator('#transitPanel').isVisible());
          await page.reload();
          await enterTitle(page,'390 restored transit');
          assert.ok((await state(page)).transit);
          const remaining=travelling.transit.arriveAtMs-travelling.now+2000;
          await page.clock.fastForward(remaining);
          await page.waitForFunction(()=>document.getElementById('gameShell').dataset.transit==='false');
          await tab(page,'cargo');
          await page.waitForFunction(()=>[...document.querySelectorAll('.art-product-cargo')].some(i=>i.complete&&i.naturalWidth>0));
          await page.screenshot({path:path.join(output,'390-cargo.png'),fullPage:false});
          await page.locator('.cargo-sell-all').click();
          assert.equal((await state(page)).qty,0);
          await tab(page,'more');
          await page.locator('.rt-settings-panel summary').click();
          await page.locator('#speedSelect').selectOption('10000');
          assert.equal(await page.locator('#speedSelect').inputValue(),'10000');
          const downloaded=page.waitForEvent('download');
          await page.locator('#exportBtn').click();
          assert.ok((await downloaded).suggestedFilename().endsWith('.json'));
          await overflow(page,'390 settings');
          await appShell(page,'390 settings');
          await tab(page,'market');
          // Short visible viewport (not a real on-screen keyboard).
          await page.setViewportSize({width:390,height:480});
          await appShell(page,'390x480');
          await page.locator('#mobile-product-rice').click();
          await appShell(page,'390x480 detail');
          await page.locator('#tradeQty').fill('1');
          await page.locator('.rt-product-selected .rt-buy').scrollIntoViewIfNeeded();
          await appShell(page,'390x480 trade control');
          await page.screenshot({path:path.join(output,'390-short.png'),fullPage:false});
          await page.setViewportSize({width:390,height:844});
          await appShell(page,'390 restored height');
          await page.locator('#marketBack').click();
          // Return from an item near the bottom of the market list.
          const item=page.locator('.rt-mobile-product:visible').last();
          await item.scrollIntoViewIfNeeded();
          const prior=await page.locator('#gameContent').evaluate(e=>e.scrollTop);
          await item.click();
          await page.locator('#marketBack').click();
          assert.ok(Math.abs((await page.locator('#gameContent').evaluate(e=>e.scrollTop))-prior)<=2,'return scroll position');
        }else{
          await page.locator('#marketBack').click();
          assert.equal(await page.locator('.rt-mobile-product:visible').count(),12);
        }
      }else{
        assert.equal(await page.locator('.rt-mobile-nav').isVisible(),false);
        assert.equal(await page.locator('#gameContent').evaluate(e=>getComputedStyle(e).display),'contents');
        assert.equal(await page.locator('.rt-product-detail:visible').count(),12);
        assert.ok(await page.locator('[data-mobile-panel="cargo"]').isVisible());
        assert.ok(await page.locator('[data-mobile-panel="move"]').isVisible());
        await page.screenshot({path:path.join(output,'1280-desktop.png'),fullPage:false});
      }
      assert.deepEqual(errors,[],width+' console errors');
      console.log('MOBILE_BROWSER '+JSON.stringify({width,status:'pass'}));
      await context.close();
    }
    // The host can provide a smaller iframe viewport; the game must fill
    // that viewport rather than the parent page or a device-sized wrapper.
    const host=await browser.newPage({viewport:{width:1000,height:800}});
    const hostErrors=[];
    host.on('pageerror',e=>hostErrors.push(e.message));
    host.on('dialog',async dialog=>{hostErrors.push('Unexpected native dialog: '+dialog.type());await dialog.dismiss();});
    // Native window.confirm is suppressed without allow-modals.
    await host.setContent('<iframe sandbox="allow-scripts allow-same-origin" title="mobile preview" style="border:0;width:390px;height:640px" src="'+url+'"></iframe>');
    await host.frameLocator('iframe').locator('#marketList .rt-product-card').first().waitFor();
    const frame=host.frames().find(f=>f.url().startsWith(url));
    if(!frame)throw Error('preview frame unavailable');
    await enterTitle(frame,'embedded 390x640');
    await frame.locator('#marketList .rt-product-card').first().waitFor();
    await appShell(frame,'embedded 390x640');
    await host.screenshot({path:path.join(output,'embedded-preview.png')});
    await frame.locator('#mobile-product-rice').click();
    await frame.locator('#tradeQty').fill('1');
    await frame.locator('.rt-product-selected .rt-buy').click();
    const beforeReset=await state(frame);
    assert.equal(beforeReset.qty,1);
    await tab(frame,'more');
    await frame.locator('.rt-settings-panel summary').click();
    await frame.locator('#newGameBtn').click();
    assert.ok(await frame.locator('#resetDialog').isVisible());
    await host.screenshot({path:path.join(output,'embedded-reset.png')});
    await frame.locator('#resetCancelBtn').click();
    assert.equal((await state(frame)).qty,1);
    await frame.locator('#newGameBtn').click();
    await frame.locator('#resetConfirmBtn').click();
    const reset=await state(frame);
    assert.equal(reset.day,1);assert.equal(reset.city,'seoul');assert.equal(reset.cash,10000);assert.equal(reset.qty,0);
    assert.equal(reset.transit,null);
    assert.equal(await frame.locator('#resetDialog').isVisible(),false);
    assert.equal(await frame.locator('#gameShell').getAttribute('data-mobile-view'),'market');
    await frame.goto(url);
    await enterTitle(frame,'embedded restored reset');
    await frame.locator('#marketList .rt-product-card').first().waitFor();
    assert.equal((await state(frame)).cash,10000);
    await tab(frame,'more');
    await frame.locator('.rt-settings-panel summary').click();
    await frame.locator('#deleteSaveBtn').click();
    assert.ok(await frame.locator('#resetDialog').isVisible());
    await frame.locator('#resetConfirmBtn').click();
    assert.equal((await state(frame)).cash,10000);
    assert.deepEqual(hostErrors,[]);
    console.log('MOBILE_RESET sandbox without allow-modals pass');
    await host.close();
    console.log('MOBILE_SHELL embedded 390x640 pass');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

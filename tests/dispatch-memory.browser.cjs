'use strict';
// Run the real touch controls against isolated OS share and clipboard doubles.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {profiles,contextOptions,launchDeviceBrowser,setDisplayMode}=require('./store-devices.cjs');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const fixture=path.join(__dirname,'mobile-layout.browser.cjs');
const prelude=fs.readFileSync(fixture,'utf8').split('const report={baseline,')[0]
 .replace(' state(){return {draftValues:',`
 dispatchChange(){
  const next=C.clone(order);next.mutationId='change-'+(++next.revision);
  next.quantities['kr:67']=0;next.quantities['kr:49']+=2000;next.updatedBy=user.uid;
  peerLatest={...peerLatest,revision:peerLatest.revision+1,mutationId:next.mutationId};
  acceptOrder(next,true);history=[];render();
 },
 state(){return {draftValues:`);
assert.ok(prelude.includes('dispatchChange()'));
const {html}=Function('require','__dirname','__filename','process',prelude+'\nreturn {html};')(require,__dirname,fixture,process);
const origin='https://supplier-share.invalid/ordering/';
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function exercise(browser,profile){
 const context=await browser.newContext({...contextOptions(profile),serviceWorkers:'block'});
 const errors=[];
 try{
  await setDisplayMode(context,profile,true);
  await context.route('**/*',route=>{
   const request=route.request();
   if(request.method()==='GET'&&request.url()===origin)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(request.method()==='GET'&&request.url()===origin+'assets/overlay-relief-aligned.png')return route.fulfill({path:path.join(__dirname,'../ordering/assets/overlay-relief-aligned.png')});
   errors.push('Unexpected request '+request.url());return route.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);
  const act=id=>page.locator('[data-act="'+id+'"]');
  const tap=async selector=>{await selector.tap();await settle(page);};
  const summary=act('dispatch-review'),detail=page.locator('[data-dispatch-detail=kr]');
  const previous=await page.evaluate(role=>{window.__ccx.setup(role);return window.__ccx.block('kr');},profile.id==='dawei'?'owner':'editor');
  await tap(act('share'));await tap(act('copy'));
  assert.match(await detail.innerText(),/复制、分享/);
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[previous],[previous]]);
  await tap(page.locator('[data-act=ordercat][data-cat=cn]'));
  await page.evaluate(()=>window.__ccx.dispatchChange());await settle(page);
  assert.match(await summary.innerText(),/韩国.*复制、分享/);
  assert.equal(await page.locator('[data-dispatch-detail=cn]').count(),0);
  if(profile.id==='boss'){
   for(const [width,height] of [[344,640],[412,915],[360,880]]){
    await page.setViewportSize({width,height});await settle(page);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    const rect=await summary.boundingBox();assert.ok(rect.height>=40&&rect.x>=0&&rect.x+rect.width<=width);
   }
  }
  await tap(summary);
  assert.equal(await detail.evaluate(el=>el.open),true);
  const changed=await detail.innerText();assert.match(changed,/물티슈.*不订/);assert.match(changed,/팽이.*3박스/);
  assert.equal(await page.evaluate(()=>window.__ccx.state().orderCat),'kr');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),profile.width);
  await tap(act('preview'));await tap(act('export-share'));
  assert.match(await summary.innerText(),/复制/);assert.doesNotMatch(await summary.innerText(),/分享/);
  const latest=await page.evaluate(()=>__ccx.shared.at(-1));
  assert.match(latest,/팽이 3박스/);assert.doesNotMatch(latest,/물티슈/);
  await tap(act('export-copy'));
  assert.equal(await summary.count(),0);
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared,__ccx.reads]),[[previous,latest],[previous,latest],0]);
  // Cancellation must not silently copy anything, nor retire the previous
  // share record. A successful fallback must retire only the copy record.
  await page.evaluate(()=>{
   __ccx.dispatchChange();
   const share=navigator.share;
   Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{
    Object.defineProperty(navigator,'share',{configurable:true,value:undefined});
    throw new DOMException('Cancelled','AbortError');
   }});
   window.restoreShare=()=>Object.defineProperty(navigator,'share',{configurable:true,value:share});
  });
  await tap(act('preview'));await tap(act('export-share'));
  assert.match(await summary.innerText(),/复制、分享/);
  assert.match(await page.locator('#toast').textContent(),/未更新分享记录/);
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[previous,latest],[previous,latest]]);
  await tap(act('export-share'));
  assert.match(await summary.innerText(),/分享/);assert.doesNotMatch(await summary.innerText(),/复制/);
  assert.match(await page.locator('#toast').textContent(),/已改为复制/);
  assert.match(await detail.textContent(),/3박스 → 5박스/);
  const replacement=await page.evaluate(()=>{restoreShare();return __ccx.block('kr');});
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[previous,latest,replacement],[previous,latest]]);
  await tap(act('export-share'));assert.equal(await summary.count(),0);
  assert.equal(await page.evaluate(()=>__ccx.shared.at(-1)),replacement);
  assert.deepEqual(errors,[]);
  console.log('PASS',profile.model,'copy/share review, category jump, cancellation, clipboard fallback, independent refresh, no external IO');
 }finally{await context.close();}
}
(async()=>{
 const browser=await launchDeviceBrowser(pw,engine);
 try{
  for(const profile of profiles.filter(p=>p.engine===engine))await exercise(browser,profile);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

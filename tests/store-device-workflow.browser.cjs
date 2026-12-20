'use strict';
// Touch and lifecycle regression for the store. Only the viewport, OS signals,
// local fixture orders, and external IO are simulated. The actual application
// owns all rendering, editing, rechecks, acknowledgement and export decisions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {profiles,contextOptions,launchDeviceBrowser,setDisplayMode}=require('./store-devices.cjs');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const devices=profiles.filter(p=>p.engine===engine);
const output=process.env.CCX_BROWSER_OUTPUT||path.join('/tmp/ccx-store-workflow',engine);
const fixture=path.join(__dirname,'mobile-layout.browser.cjs');
const prelude=fs.readFileSync(fixture,'utf8').split('const report={baseline,')[0]
 .replace('localStorage.clear();','localStorage.removeItem(KEY);')
 .replace(' state(){return {draftValues:',`
 storeOrder(reader,version=4){
  this.setup(reader==='boss'?'owner':'editor','finalized');
  user={uid:'fixture-'+reader};
  draft.scope=['kr','cn','other','drinks'];
  const author=reader==='dawei'?'yu':'dawei',versions=[];
  const changes=[null,['cn:73',2000],['kr:67',0],['kr:49',1000],['kr:48',3000]];
  const quantities={...order.quantities,'cn:73':0,'kr:49':0};
  for(let i=1;i<=version;i++){
   const edit=changes[i-1];if(edit)quantities[edit[0]]=edit[1];
   for(const [id,value] of Object.entries(quantities)){
    draft.items[id].quantity=value?String(value/1000):'';
    draft.items[id].decision=value?'order':'skip';
   }
   versions.unshift({...C.clone(order),quantities:{...quantities},revision:i,mutationId:'fixture-v'+i,
    updatedBy:'fixture-'+author,updatedByName:'测试同事',snapshot:JSON.stringify(draft)});
  }
  const latest=versions[0];
  peerLatest=peerBase={...peerBase,revision:version+10,date:draft.date,mutationId:latest.mutationId,draft:C.clone(draft)};
  this.reads=0;
  peerApi.read=()=>{this.reads++;return new Promise(resolve=>{this.resume=()=>resolve(C.clone(peerBase));});};
  acceptOrder(C.clone(latest),true);history=versions;render();window.scrollTo(0,0);
 },
 state(){return {draftValues:`);
assert.ok(prelude.includes('storeOrder(reader,version=4)'));
const {html}=Function('require','__dirname','__filename','process',prelude+'\nreturn {html};')(require,__dirname,fixture,process);
const origin='https://store-phones.invalid/ordering/';
const report={engine,passed:[],errors:[]};
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function size(page,width,height){
 await page.setViewportSize({width,height});await settle(page);
 const layout=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,window.innerHeight]);
 assert.deepEqual(layout,[width,width,height],'document must fit the current viewport');
}
async function controls(page,selector,count){
 const buttons=await page.locator(selector).evaluateAll(nodes=>nodes.map(el=>{
  const r=el.getBoundingClientRect();
  return {label:el.textContent.trim(),fits:r.left>=-1&&r.right<=innerWidth+1&&r.width>=40&&r.height>=40&&el.scrollWidth<=el.clientWidth+1};
 }));
 assert.equal(buttons.length,count,selector);
 assert.ok(buttons.every(b=>b.fits),JSON.stringify(buttons));
}
async function exercise(browser,profile,standalone){
 const ctx=await browser.newContext({...contextOptions(profile),serviceWorkers:'block'});
 const {width,height,id}=profile,boss=id==='boss';
 const label=profile.model+' '+(standalone?'standalone':'tab');
 const ok=what=>{console.log('PASS',label,what);report.passed.push(label+' '+what);};
 try{
  await ctx.route('**/*',route=>{
   const req=route.request(),url=req.url();
   if(req.method()==='GET'&&url===origin)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(req.method()==='GET'&&url===origin+'assets/overlay-relief-aligned.png')return route.fulfill({path:path.join(__dirname,'../ordering/assets/overlay-relief-aligned.png')});
   report.errors.push('Unexpected request '+url);return route.abort();
  });
  await setDisplayMode(ctx,profile,standalone);
  const page=await ctx.newPage();page.setDefaultTimeout(6500);
  page.on('pageerror',e=>report.errors.push(label+' '+e.message));
  await page.goto(origin);
  const tap=selector=>page.locator(selector).tap();
  const setup=async (version=4)=>{await page.evaluate(([id,n])=>window.__ccx.storeOrder(id,n),[id,version]);await settle(page);};
  const tab=cat=>tap('[data-act=ordercat][data-cat="'+cat+'"]');
  const ids=()=>page.locator('#rows .order').evaluateAll(rows=>rows.map(r=>r.dataset.id).sort());
  const state=()=>page.evaluate(()=>window.__ccx.state());
  const env=await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio,matchMedia('(display-mode: standalone)').matches]);
  assert.deepEqual(env,[profile.userAgent,width,height,profile.deviceScaleFactor,standalone]);
  // Linux WebKit can report zero maxTouchPoints even for a mobile context.
  // Verify a trusted Playwright tap on the actual control and its effect.
  if(boss)assert.ok(await page.evaluate(()=>navigator.maxTouchPoints>0));
  await setup();
  const banner=page.locator('.changes-banner');
  assert.match(await banner.innerText(),/3 样有变化/);
  await controls(page,'.changes-banner button',2);
  await controls(page,'[data-act=ordercat]',4);
  const before=(await state()).order,expected=await page.evaluate(()=>window.__ccx.block('kr'));
  assert.match(expected,/청경채/);assert.match(expected,/팽이/);assert.doesNotMatch(expected,/물티슈/);
  await page.locator('[data-act=yellow-only]').evaluate(el=>{
   window.filterTaps=[];
   el.addEventListener('click',e=>window.filterTaps.push(e.isTrusted),true);
  });
  await tap('[data-act=yellow-only]');
  assert.deepEqual(await page.evaluate(()=>window.filterTaps),[true]);
  assert.deepEqual(await ids(),['kr:49','kr:67']);
  assert.match(await page.locator('.order[data-id="kr:67"]').innerText(),/不订/);
  await tab('cn');assert.deepEqual(await ids(),['cn:73']);
  await tab('kr');await controls(page,'.order-actions button',3);
  ok('three unopened revisions, both categories, active and cancelled items');
  if(boss){
   for(const [w,h] of [[344,882],[412,915],[360,640],[360,880]]){
    await size(page,w,h);await controls(page,'.changes-banner button',2);
    assert.deepEqual(await ids(),['kr:49','kr:67']);
    assert.equal(await page.locator('[data-act=yellow-only]').getAttribute('aria-pressed'),'true');
   }
   ok('narrow, expanded and resized Chrome viewports retain the filter');
  }
  await tap('[data-act=preview]');
  assert.equal(await page.locator('textarea[readonly]').inputValue(),expected);
  await tap('[data-act=export-copy]');await tap('[data-act=export-share]');
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[expected],[expected]]);
  assert.deepEqual((await state()).order,before);
  ok('preview, clipboard and share retain the entire category');
  await setup();
  await tap('[data-act=yellow-ok]');assert.equal(await banner.count(),0);
  await page.reload();await setup();assert.equal(await banner.count(),0);
  await setup(5);assert.match(await banner.innerText(),/1 样有变化/);
  await tap('[data-act=yellow-only]');assert.deepEqual(await ids(),['kr:48']);
  ok('acknowledgement survives restart and does not hide a new revision');
  const find=page.locator('#find');
  await tap('[data-act=open-order-search]');await find.fill('金针菇');
  await page.locator('#rows .search-hit').first().waitFor();
  await size(page,width,520);
  assert.equal(await find.inputValue(),'金针菇');
  assert.match(await page.locator('#rows').innerText(),/팽이/);
  await size(page,width,height);await find.fill('물티슈');
  assert.match(await page.locator('#rows').innerText(),/湿巾/);
  await tap('[data-act=cancel-find]');
  ok('Chinese and Korean order search across a keyboard resize');
  await setup(5);
  if(boss){
   // Browser automation can keep tabs permanently visible. Explicitly drive
   // the OS signals in order instead of assuming a resized page was frozen.
   await page.evaluate(()=>{
    Object.defineProperties(document,{
     hidden:{configurable:true,value:true},visibilityState:{configurable:true,value:'hidden'}
    });
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('freeze'));
   });
   await page.setViewportSize({width:344,height:390});
   assert.equal((await state()).reads,0);
   await page.setViewportSize({width:412,height:915});
   await page.evaluate(()=>{
    document.dispatchEvent(new Event('resume'));
    delete document.hidden;delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
   });
   assert.deepEqual((await state()).order.revision,5);
   ok('simulated hidden, freeze, resume and fold-sized viewport change');
  }else{
   await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  }
  await page.waitForFunction(()=>__ccx.reads===1);
  for(const name of ['copy','share','preview'])assert.equal(await page.locator('[data-act='+name+']').isDisabled(),true,name+' must wait for the return read');
  await page.evaluate(()=>__ccx.resume());
  await page.waitForFunction(()=>!document.querySelector('[data-act=copy]')?.disabled);
  assert.equal((await state()).reads,1);
  assert.equal((await state()).order.quantities['kr:48'],3000);
  assert.equal(await page.locator('[data-act=share]').isEnabled(),true);
  ok('foreground recheck locks and re-enables export without duplicate reads');
  await size(page,width,height);
  await page.evaluate(()=>__ccx.enableAmend('editor'));
  const product=page.locator('[data-act=amend-open]').first(),key=await product.getAttribute('data-id');
  await product.tap();
  const press=k=>tap('.pad [data-key="'+k+'"]');
  await press('1');await press('.');await press('0');
  const input=page.locator('[data-amend-qty]');
  const changes=boss?[[344,700],[412,915],[360,650],[width,height]]:[[width,660],[width,height]];
  for(const [w,h] of changes){
   await size(page,w,h);
   assert.equal(await input.inputValue(),'1.0');
   assert.equal(await input.getAttribute('data-amend-qty'),key);
   const visible=await input.evaluate(el=>{
    const r=el.getBoundingClientRect(),pad=document.querySelector('.pad').getBoundingClientRect();
    return r.top>=document.querySelector('.bar').getBoundingClientRect().bottom-1&&r.bottom<=pad.top+1&&pad.bottom<=innerHeight+1;
   });
   assert.ok(visible,'active editor obscured at '+w+'x'+h);
  }
  await press('5');assert.equal(await input.inputValue(),'1.05');
  await ctx.setOffline(true);
  try{
   await page.waitForFunction(()=>!navigator.onLine);
   await tap('[data-act=amend-close]');
   assert.equal(await page.locator('[data-act=amend-save]').isDisabled(),true);
   assert.equal(await page.locator('[data-act=copy]').isDisabled(),true);
  }finally{await ctx.setOffline(false);}
  await page.waitForFunction(()=>navigator.onLine&&document.querySelector('[data-act=amend-save]')?.disabled===false);
  await page.locator('[data-act=amend-open][data-id="'+key+'"]').tap();
  assert.equal(await input.inputValue(),'1.05');
  assert.equal((await state()).order.quantities[key],1000);
  ok('decimal edit survives resize and reconnect without submitting or exporting pending data');
 }finally{await ctx.close();}
}
(async()=>{
 assert.ok(devices.length);
 const browser=await launchDeviceBrowser(pw,engine);
 try{
  for(const p of devices)for(const standalone of [false,true]){
   try{await exercise(browser,p,standalone);}
   catch(e){report.errors.push(p.id+' standalone='+standalone+' '+e.stack);}
  }
 }finally{await browser.close();}
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'store-device-workflow.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 assert.deepEqual(report.errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});

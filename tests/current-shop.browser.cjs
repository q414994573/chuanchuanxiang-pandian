'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const twoDays=require('./order-audit/business-days.cjs');
let prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8').split('(async()=>{\n const browser=')[0];
prelude=prelude.replace(' state(){return {screen,',`
 async shopSetup(role,day,calendarDate){
  this.setup(role,'draft');window.apiReads=[];(${twoDays.toString()})();
  remote=day==='sun'?sun:mon;bizDay=calendarDate;await openSharedSession(sessionEpoch);
 },
 foldSetup(role,stage){
  this.setup(role,stage);peerApi.amend=()=>{throw Error('unexpected save');};screen='order';render();
 },
 editHistorySetup(role){
  this.foldSetup(role,'finalized');yellowOn=false;
  const original={...order,revision:1,mutationId:'first',updatedByName:'大伟'};
  const second={...original,revision:2,mutationId:'second',updatedByName:'老板娘',updatedAt:'2026-12-11T12:05:00Z',
   quantities:{...original.quantities,'kr:7':2000,'kr:8':0},units:{...original.units,'cn:45':'박스'}};
  const third={...second,revision:3,mutationId:'third',updatedByName:'于姐',updatedAt:'2026-12-11T13:15:00Z',
   quantities:{...second.quantities,'kr:7':3000}};
  order=third;peerLatest.mutationId=third.mutationId;history=[third,second,original];beginOrderSession(order);render();
 },
 feedback(on){for(const channel of ['sound','vibration'])interactionFeedback.set(channel,on);},
 blockReads(){window.tapReads=0;const stop=()=>{window.tapReads++;throw Error('Unexpected network from user gesture');};peerApi.read=api.read=fetch=stop;},
 holdReturn(){peerApi.read=()=>new Promise(r=>window.completeReturn=()=>r(mon.head));},
 date(){return order?.date;},
 state(){return {screen,`);
const spec=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});report.browserVersion=browser.version();
 try{for(const [role,width] of [['owner',393],['editor',440]]){
 const cx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:width===393?660:956},isMobile:true,hasTouch:true}),page=await cx.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));page.setDefaultTimeout(7000);
 const root='http://127.0.0.1:18083/ordering/',button=page.locator('[data-act=copy]'),notice=page.locator('.order-export-note');
 // No network, even at the loopback fixture URL. Serve the in-memory shell only.
 await cx.route('**/*',r=>{
  const u=new URL(r.request().url());
  return u.origin+u.pathname===root?r.fulfill({contentType:'text/html',body:html}):r.abort();
 });
 async function open(url,day,today){
  await page.goto(url);await page.evaluate(([r,d,t])=>window.__ccx.shopSetup(r,d,t),[role,day,today]);
  await page.waitForFunction(d=>window.__ccx.date()===d,day==='sun'?'2026-12-06':'2026-12-07');await page.locator('[data-act=ordercat][data-cat=drinks]').click();
 }
 await runCase(role+' per-product saved edit history, cancellation, units and supplier output',async()=>{
  await page.goto(root);await page.evaluate(r=>window.__ccx.editHistorySetup(r),role);
  const row=id=>page.locator('.order[data-id="'+id+'"]');
  const product=row('kr:7'),summary=product.locator('summary');
  assert.match(await summary.innerText(),/^2.* → 3/);
  assert.doesNotMatch(await summary.innerText(),/于姐|老板娘/); // No per-product trace in this legacy snapshot.
  assert.ok((await summary.boundingBox()).height>=44);
  await summary.click();
  assert.match(await summary.innerText(),/定稿后变更 2 次/);
  assert.doesNotMatch(await summary.innerText(),/→/);
  assert.equal(await page.locator('.amend-editor').count(),0);
  const lines=await product.locator('li').allInnerTexts();
  assert.equal(lines.length,2);assert.match(lines[0],/22:15.*于姐/s);assert.match(lines[1],/21:05.*老板娘/s);
  await summary.click();
  const canceledRow=row('kr:8');
  assert.match(await canceledRow.locator('summary').innerText(),/→ 不订/);
  await canceledRow.locator('summary').click();
  assert.match(await canceledRow.locator('li').innerText(),/操作人未记录.*不订.*老板娘提交改单/s);
  await canceledRow.locator('summary').click();
  assert.equal(await row('kr:9').locator('details').count(),0);
  const supplier=await page.evaluate(()=>window.__ccx.block('kr'));
  assert.ok(!supplier.includes('老板娘')&&!supplier.includes('于姐')&&!supplier.includes('→'));
  const canceled=await row('kr:8').locator('[data-act=amend-name]').innerText();assert.ok(!supplier.includes(canceled.trim().split('\n')[0]));
  await product.locator('[data-act=amend-open]').click();await page.locator('[data-act=amend-key][data-key="4"]').click();
  await page.locator('[data-act=amend-close]').click();assert.match(await summary.innerText(),/^2.* → 3/);
  assert.equal(await product.locator('li').count(),2);
  await page.locator('[data-act=amend-discard]').click();
  await page.locator('[data-act=ordercat][data-cat=cn]').click();assert.match(await row('cn:45').locator('summary').innerText(),/1봉 → 1박스/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 });
 for(const stage of ['draft','finalized'])for(const search of [false,true]){
  await runCase(role+' '+stage+' fold in '+(search?'order search':'order list'),async()=>{
   await page.goto(root);await page.evaluate(([r,s])=>window.__ccx.foldSetup(r,s),[role,stage]);
   await page.addScriptTag({path:path.join(sourceDir,'redesign-preview/keyboard-fit.js')});
   if(search){
    await openSearch(page);await page.locator('#find').fill('菜');await page.locator('[data-act=submit-search]').click();
    // submitOrderSearch resets the results to the top on the next frame.
    // Finish that scroll before deliberately positioning the chosen row.
    await settle(page);
    assert.equal(await page.evaluate(()=>window.scrollY),0,'submitted search starts at the top');
   }
   const final=stage==='finalized',action=final?'amend-open':'edit';
   const buttons=page.locator('#rows [data-act="'+action+'"]'+(search&&!final?'[data-field=qty]':''));
   const n=await buttons.count();assert.ok(n>3,'long order fixture '+n);
   const id=await buttons.nth(Math.floor(n*.65)).getAttribute('data-id');
   const target=buttons.and(page.locator('[data-id="'+id+'"]'));
   const row=target.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," line ") or contains(concat(" ",normalize-space(@class)," ")," order ")][1]');
   await row.evaluate(el=>el.scrollIntoView({block:'center'}));await settle(page);
   if(final&&!search){
    // Start just above the tabs; the first unsaved edit opens a taller save dock.
    await row.evaluate(el=>{const r=el.getBoundingClientRect(),tabs=document.querySelector('.tabs').getBoundingClientRect();window.scrollBy(0,r.bottom-tabs.top+12);});await settle(page);
   }
   const before=await row.evaluate(el=>{
    // Check the actual down event too. Auto-scrolling past a sticky bar
    // between measuring and clicking must never pass as a restore test.
    window.__foldTapTop=null;
    el.addEventListener('pointerdown',()=>{window.__foldTapTop=el.getBoundingClientRect().top;},{once:true,capture:true});
    return el.getBoundingClientRect().top;
   });
   await target.click();
   const tapTop=await page.evaluate(()=>window.__foldTapTop);
   assert.ok(Number.isFinite(tapTop)&&Math.abs(tapTop-before)<=3,id+' moved before tap: '+before+' to '+tapTop);
   await page.locator('[data-act="'+(final?'amend-key':'key')+'"][data-key="3"]').click();
   await page.locator('[data-act="'+(final?'amend-close':'close')+'"]').click();await settle(page);
   const box=await row.boundingBox(),limits=await page.evaluate(()=>{
    const top=document.querySelector('.bar').getBoundingClientRect().bottom;
    const bottom=Math.min(innerHeight,...Array.from(document.querySelectorAll('.tabs,.dock')).map(el=>el.getBoundingClientRect()).filter(r=>r.height>0).map(r=>r.top));
    return {top,bottom};
   });
   const expected=Math.max(limits.top,Math.min(before,limits.bottom-box.height));
   assert.ok(Math.abs(box.y-expected)<=3,id+' wanted '+expected+' got '+box.y+' original '+before);
   assert.match(await target.innerText(),/3/);
   if(!search){
    const initial=(await row.boundingBox()).y;
    await target.click();await settle(page);
    const editing=page.locator(final?'.amend-editor':'.order.on');
    // Tapping a non-interactive area in the list also dismisses the editor.
    await editing.evaluate(el=>el.closest('.order').dispatchEvent(new MouseEvent('click',{bubbles:true})));
    await settle(page);assert.equal(await page.locator('.pad').count(),0);
    assert.ok(Math.abs((await row.boundingBox()).y-initial)<=3,'dismiss from list');
   }
  });
 }
 await runCase(role+' reopening an old link goes to Monday and copy/share do not wait for a read',async()=>{
  await open(root+'?order=count-entry-06','mon','2026-12-07');assert.equal(page.url(),root);
  await page.evaluate(()=>window.__ccx.blockReads());await button.click();await page.locator('[data-act=share]').click();
  const result=await page.evaluate(()=>[window.__ccx.copied,window.__ccx.shared,window.tapReads]);
  const line='12/7 천천향 주문\n코카콜라 5박스';assert.deepEqual(result,[[line],[line],0]);assert.match(await page.locator('.shop-order-date').innerText(),/周一/);
 });
 await runCase(role+' final review labels empty amounts without a unit and preserves the edit target and supplier text',async()=>{
  await open(root,'mon','2026-12-07');await button.click();
  assert.equal(await page.evaluate(()=>window.__ccx.copied.at(-1)),'12/7 천천향 주문\n코카콜라 5박스');
  await page.locator('[data-tab=count]').click();await page.locator('[data-act=jumpcat][data-cat=drinks]').click();
  const zero=page.locator('[data-act=amend-open][data-id="other:19"]'),one=page.locator('[data-act=amend-open][data-id="other:20"]');
  assert.equal((await zero.innerText()).trim(),'不订');assert.equal((await one.innerText()).trim(),'5박스');
  assert.match(await zero.getAttribute('aria-label'),/不订/);assert.ok((await zero.boundingBox()).height>=44);
  const dim=zero.locator('.final-quantity-status');
  assert.ok(await dim.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=15&&parseFloat(getComputedStyle(el).fontSize)<parseFloat(getComputedStyle(el.parentElement).fontSize)));
  await zero.click();await page.locator('[data-amend-qty="other:19"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-amend-qty="other:19"]').inputValue(),'');
  await page.locator('[data-act=amend-close]').click();
  assert.equal((await zero.innerText()).trim(),'不订');
 });
 await runCase(role+' on Monday a Sunday order is view-only until the desktop icon restores the current order',async()=>{
  await open(root,'sun','2026-12-07');assert.ok(await button.isDisabled());assert.match(await notice.innerText(),/周一.*周日/);
  await page.evaluate(()=>{window.__ccx.holdReturn();window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  assert.ok(await button.isDisabled());assert.equal(await page.evaluate(()=>window.__ccx.copied.length),0);
  await page.evaluate(()=>window.completeReturn());await page.waitForFunction(()=>window.__ccx.date()==='2026-12-07');
  await page.locator('[data-act=ordercat][data-cat=drinks]').click();await button.click();assert.equal(await page.evaluate(()=>window.__ccx.copied.at(-1)),'12/7 천천향 주문\n코카콜라 5박스');
 });
 await runCase(role+' disconnecting with preview open locks the text and both actions; reconnect verifies again',async()=>{
  await open(root,'mon','2026-12-07');await page.locator('[data-act=preview]').click();
  const region=page.getByRole('region',{name:'订货文字预览'});assert.ok(await region.locator('textarea').isVisible());
  await cx.setOffline(true);await page.waitForFunction(()=>navigator.onLine===false);
  await page.waitForFunction(()=>!document.querySelector('[data-act=export-copy]')||document.querySelector('[data-act=export-copy]').disabled);
  assert.equal(await region.locator('textarea:visible').count(),0);assert.equal(await region.locator('button[data-act=export-share]:enabled').count(),0);
  await cx.setOffline(false);await page.waitForFunction(()=>navigator.onLine&&!document.querySelector('[data-act=copy]').disabled);
  await button.click();assert.equal(await page.evaluate(()=>window.__ccx.copied.length),1);
 });
 await runCase(role+' opening and closing a change has one feedback event per tap, or none when muted',async()=>{
  // Observe calls in the isolated fixture. The native audio path is covered by feedback.browser.cjs.
  await page.addInitScript(()=>{
   window.signals={tones:0,vibrations:0};
   Object.defineProperty(navigator,'vibrate',{configurable:true,value:ms=>{if(ms>0)window.signals.vibrations++;return true;}});
   window.AudioContext=class {
    constructor(){this.state='running';this.currentTime=0;}
    createOscillator(){return {frequency:{setValueAtTime(){}},connect(){},disconnect(){},
     start(){window.signals.tones++;},stop(){this.onended?.();}};}
    createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(){}},connect(){},disconnect(){}};}
    close(){this.state='closed';}
   };
  });
  await page.goto(root);await page.evaluate(r=>window.__ccx.editHistorySetup(r),role);
  const orderText=()=>page.evaluate(()=>JSON.stringify(window.__ccx.state().order));
  const before=await orderText(),details=page.locator('.order[data-id="kr:7"] .product-edits');
  let times=0;
  for(const enabled of [true,false]){
   await page.evaluate(on=>window.__ccx.feedback(on),enabled);
   for(const open of [true,false]){
    await page.waitForTimeout(70);
    await details.locator('summary').tap();
    assert.equal(await details.evaluate(el=>el.open),open);
    if(enabled)times++;
    assert.deepEqual(await page.evaluate(()=>window.signals),{tones:times,vibrations:times});
    assert.equal(await page.locator('.amend-editor').count(),0);
    assert.equal(await orderText(),before);
   }
  }
 });
 await cx.close();}
 }finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'current-shop-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);

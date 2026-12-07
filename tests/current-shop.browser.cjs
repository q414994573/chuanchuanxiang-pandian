'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const twoDays=require('./order-audit/business-days.cjs');
let prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8').split('(async()=>{\n const browser=')[0];
prelude=prelude.replace(' state(){return {screen,',`
 async shopSetup(role,day,calendarDate){
  this.setup(role,'draft');window.apiReads=[];(${twoDays.toString()})();
  remote=day==='sun'?sun:mon;bizDay=calendarDate;await openSharedSession(sessionEpoch);
 },
 blockReads(){window.tapReads=0;const stop=()=>{window.tapReads++;throw Error('Unexpected network from user gesture');};peerApi.read=api.read=fetch=stop;},
 holdReturn(){peerApi.read=()=>new Promise(r=>window.completeReturn=()=>r(mon.head));},
 date(){return order?.date;},
 state(){return {screen,`);
const spec=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});report.browserVersion=browser.version();
 try{for(const [role,width] of [['owner',393],['editor',440]]){
 const cx=await browser.newContext({viewport:{width,height:width===393?660:956},isMobile:true,hasTouch:true}),page=await cx.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));page.setDefaultTimeout(7000);
 const root='https://ccx.invalid/ordering/',button=page.locator('[data-act=copy]'),notice=page.locator('.order-export-note');
 await page.route('**/*',r=>new URL(r.request().url()).pathname==='/ordering/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 async function open(url,day,today){
  await page.goto(url);await page.evaluate(([r,d,t])=>window.__ccx.shopSetup(r,d,t),[role,day,today]);
  await page.waitForFunction(d=>window.__ccx.date()===d,day==='sun'?'2026-12-06':'2026-12-07');await page.locator('[data-act=ordercat][data-cat=drinks]').click();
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
  assert.equal((await zero.innerText()).trim(),'未订');assert.equal((await one.innerText()).trim(),'5박스');
  assert.match(await zero.getAttribute('aria-label'),/未订/);assert.ok((await zero.boundingBox()).height>=44);
  const dim=zero.locator('.final-quantity-status');
  assert.ok(await dim.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=15&&parseFloat(getComputedStyle(el).fontSize)<parseFloat(getComputedStyle(el.parentElement).fontSize)));
  await zero.click();await page.locator('[data-amend-qty="other:19"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-amend-qty="other:19"]').inputValue(),'');
  await page.locator('[data-act=amend-close]').click();
  assert.equal((await zero.innerText()).trim(),'未订');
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
 await cx.close();}
 }finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'current-shop-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);

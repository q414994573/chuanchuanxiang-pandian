'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const twoDays=require('./order-audit/business-days.cjs');
let prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8').split('(async()=>{\n const browser=')[0];
prelude=prelude.replace(' state(){return {screen,',`
 async auditSetup(role,damage){
  this.setup(role,'draft');window.apiReads=[];(${twoDays.toString()})();
  remote=mon;bizDay=mon.order.date;
  if(damage==='missing'){delete mon.order.quantities['other:20'];delete mon.order.units['other:20'];}
  if(damage==='unit')mon.order.units['other:20']='';
  await openSharedSession(sessionEpoch);
 },
 lag(){window.pendingReads=[];peerApi.read=()=>new Promise(resolve=>{const snapshot=C.clone(remote.head);window.pendingReads.push(()=>resolve(snapshot));});},
 reopenSilently(){remote={head:C.clone(mon.head)};remote.head.stage='draft';remote.head.draft.status='draft';remote.head.revision++;},
 listen(){peerApi.watch=(ok,bad,cacheOnly)=>{window.cacheOnly=cacheOnly;window.live=ok;return ()=>{};};peerSubscribe(sessionEpoch);},
 slowClock(){fetch=()=>new Promise(r=>window.finishClock=()=>r({ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 03:00:00 GMT':'0'}}));},
 ready(){return !wakeRead;},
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
 async function open(damage=''){
  await page.goto(root);await page.evaluate(([r,d])=>window.__ccx.auditSetup(r,d),[role,damage]);
  await page.waitForFunction(()=>window.__ccx.date()==='2026-12-07');await page.locator('[data-act=ordercat][data-cat=drinks]').click();
 }
 async function assertNoDelivery(){if(await button.isEnabled())await button.click();assert.deepEqual(await page.evaluate(()=>window.__ccx.copied),[]);}
 await runCase(role+' mobile overlap: app goes to background twice while the first read is pending',async()=>{
  await open();await page.evaluate(()=>{window.__ccx.lag();window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  assert.ok(await button.isDisabled());await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.__ccx.reopenSilently();window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));window.pendingReads[0]();});
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,40)));await assertNoDelivery();
 });
 await runCase(role+' mobile: cache-only notification while an earlier server result waits for the clock',async()=>{
  await open();await page.evaluate(()=>{window.__ccx.listen();window.__ccx.slowClock();window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});await page.waitForFunction(()=>!!window.finishClock);
  await page.evaluate(()=>window.cacheOnly());assert.ok(await button.isDisabled());await page.evaluate(()=>window.finishClock());await page.waitForFunction(()=>window.__ccx.ready());await assertNoDelivery();
 });
 for(const damage of ['missing','unit'])await runCase(role+' mobile: incomplete decoded data '+damage+' cannot be copied',async()=>{await open(damage);await assertNoDelivery();});
 await runCase(role+' mobile: launching an actual share and copying a complete result each deliver precisely one complete supplier slip',async()=>{
  await open();await button.click();await page.locator('[data-act=share]').click();
  const both=await page.evaluate(()=>[window.__ccx.copied,window.__ccx.shared]);assert.deepEqual(both,[['12/7 천천향 주문\n코카콜라 5박스'],['12/7 천천향 주문\n코카콜라 5박스']]);
 });
 await cx.close();}
 }finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'v88-audit-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);

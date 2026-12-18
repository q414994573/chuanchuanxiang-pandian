'use strict';
// Real view + coordinator, deferred local promises instead of a network,
// login, clipboard, or notification service. Exercise each mobile overlay.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const dir=path.resolve(__dirname,'../redesign-preview');
const sourceText=fs.readFileSync(path.join(dir,'preview.js'),'utf8')
 .replace(/^import .* from '(?:firebase\/[^']+|\.\.\/cloud\/(?:shared-count|store)\.js)';\n/gm,'')
 .replace(/boot\(\)\.catch\([\s\S]*$/,'');
function mount(){
 source=require('../current-order.json');
 releaseLocked=false;peerEnabled=peerViewing=cloudReady=true;cloudPhase='saved';shopEpoch=sessionEpoch;
 user={uid:'tester'};member={active:true,role:'editor',name:'模拟乙'};
 const day='2026-12-16',id='count-'+crypto.randomUUID(),now=Date.parse(day+'T12:30:00Z');
 clockAnchor={epoch:sessionEpoch,source:'server',ms:now,tick:clockTick(),slack:1,wall:Date.now()};
 syncShopClock=async()=>day;
 draft=Core().create(source,day,id);
 draft.scope=['kr'];draft.seen={};draft.deferred={};draft.ackWrong={};
 for(const p of draft.catalog.filter(p=>Core().inScope(draft,p))){
  if(p.id==='kr:21')Core().edit(draft,p.id,'quantity','3');
  Core().finish(draft,p.id,p.id!=='kr:21');draft.seen[p.id]=true;
 }
 peerLatest=peerBase={orderId:id,localId:id,date:day,stage:'draft',revision:1,
   draft:C.clone(draft),body:JSON.stringify(draft),mutationId:crypto.randomUUID(),updatedAt:now};
 screen='order';
 const f=window.testWait={reads:[],reports:[],writes:0,pushes:0};
 window.ccxPhone={finalized(){f.pushes++;}};
 peerApi={
  read:()=>new Promise(resolve=>f.reads.push(()=>resolve(C.clone(peerLatest)))),
  amend(){throw Error('Unexpected amendment');},
  finalize:()=>new Promise((_,reject)=>{f.writes++;f.interrupt=()=>reject(Error('模拟回执丢失'));})
 };
 api={statistics:()=>new Promise((resolve,reject)=>f.reports.push(fail=>fail?reject(Error('offline')):resolve([])))};
 f.resume=()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));};
 f.notice=()=>{f.visit=visitLatestNotice(id+'/'+peerLatest.mutationId,()=>true);};
 f.opening=()=>{
  const el=document.createElement('div');el.id='ccx-welcome';document.body.append(el);
  f.panel=beginReturnPanel(peerApi,true);
  f.finish=()=>{el.remove();window.dispatchEvent(new Event('ccx-opening-done'));};
  f.settled=()=>{f.panel.opening=false;updateReturnPanel();};
 };
 f.stats=()=>Entry.stats.open({api,wait:cloudWait,products:source.products,valid:()=>true});
 f.blocked=()=>!!finalizeBlock();
 render();
}
const js=require('esbuild').buildSync({stdin:{
 contents:"window.CountCore=require('../count-core.js');\n"+sourceText+'\n('+mount.toString()+')();',
 resolveDir:dir,sourcefile:'cloud-wait-fixture.js'
},bundle:true,format:'iife',write:false}).outputFiles[0].text;
const url='https://ccx.invalid/ordering/';
const entry=fs.readFileSync(path.join(dir,'../ordering/index.html'),'utf8');
const html='<!doctype html><html lang="zh-CN" data-order-mode="production"><head><meta charset="utf-8">'+
 '<meta name="viewport" content="width=device-width,initial-scale=1"><style>'+
 fs.readFileSync(path.join(dir,'preview.css'),'utf8')+'</style>'+entry.match(/<style>[\s\S]*?<\/style>/)[0]+
 '</head><body><div class="banner">川川香</div><div id="app"></div><div id="toast"></div></body></html>';
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 const errors=[],cases=[];
 try{
  const ctx=await browser.newContext({viewport:{width:393,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const page=await ctx.newPage();page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-12-16T12:30:00Z'));
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):
   r.request().url()===url+'assets/overlay-relief-aligned.png'?r.fulfill({contentType:'image/png',path:path.join(dir,'../ordering/assets/overlay-relief-aligned.png')}):r.abort());
  await page.goto(url);await page.addScriptTag({content:js});
  const progress=page.locator('#ccx-return-state');
  async function check(kind,label){
   await page.locator('#ccx-return-state[data-wait="'+kind+'"]').waitFor();
   assert.equal(await progress.count(),1);assert.match(await progress.innerText(),label);
   if('abc'.includes(kind))assert.notEqual(await progress.locator('.logo').evaluate(el=>getComputedStyle(el).maskImage),'none');
   if(process.env.CCX_BROWSER_OUTPUT)await page.screenshot({path:path.join(process.env.CCX_BROWSER_OUTPUT,'wait-'+kind+'.png')});
  }
  const gone=()=>progress.waitFor({state:'detached'});
  await page.evaluate(()=>testWait.opening());await page.waitForTimeout(390);
  assert.equal(await progress.count(),0);
  await page.evaluate(()=>testWait.finish());await check('a',/正在核对最新订单/);
  await page.evaluate(()=>testWait.settled());await gone();cases.push('splash to normal orbit only while still reading');
  await page.evaluate(()=>testWait.opening());await page.waitForTimeout(390);
  await page.evaluate(()=>{testWait.settled();testWait.finish();});await gone();
  cases.push('read finished under splash never paints a second animation');
  await page.evaluate(()=>{testWait.resume();testWait.reads.shift()();});
  await page.waitForTimeout(375);assert.equal(await progress.count(),0);
  cases.push('fast read leaves no delayed overlay');
  await page.evaluate(()=>testWait.resume());
  assert.equal(await page.evaluate(()=>testWait.blocked()),true);
  await check('a',/正在核对最新订单/);assert.equal(await progress.locator('canvas').count(),1);
  await page.evaluate(()=>testWait.reads.shift()());await gone();cases.push('foreground orbit ends on reply');
  await page.evaluate(()=>{testWait.resume();testWait.notice();});
  await check('c',/正在核对订单更新/);assert.equal(await progress.locator('.ripple').count(),2);
  await page.evaluate(()=>testWait.reads.shift()());await page.waitForFunction(()=>testWait.reads.length===1);
  await check('c',/正在核对订单更新/);
  await page.evaluate(()=>testWait.reads.shift()());await gone();
  assert.equal(await page.evaluate(()=>testWait.visit),'draft');
  cases.push('tap supersedes the foreground animation through the final read');
  await page.evaluate(()=>testWait.stats());await check('d',/正在整理订货统计/);
  assert.equal(await page.locator('#ccx-order-stats[open] .ccx-strand').count(),10);
  await page.locator('#ccx-order-stats [data-go="week"]').tap();
  await page.waitForFunction(()=>testWait.reports.length===2);
  await page.evaluate(()=>testWait.reports.shift()());await check('d',/正在整理订货统计/);
  await page.evaluate(()=>testWait.reports.shift()(true));await gone();
  await page.locator('#ccx-order-stats [role=alert]').waitFor();
  await page.locator('#ccx-order-stats [data-go="refresh"]').tap();
  await check('d',/正在整理订货统计/);await page.locator('#ccx-order-stats [data-go="close"]').tap();
  await gone();await page.evaluate(()=>testWait.reports.shift()());
  cases.push('modal report: switch, stale reply, failure, retry, close');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>testWait.resume());await check('text',/正在核对最新订单/);
  await page.evaluate(()=>testWait.reads.shift()());await gone();
  await page.emulateMedia({reducedMotion:'no-preference'});cases.push('reduced motion');
  const confirm=page.locator('[data-act=confirm]');
  await confirm.tap();await check('b',/正在提交整单/);
  await confirm.evaluate(b=>b.click());
  await page.evaluate(()=>testWait.interrupt());await check('a',/正在核对最新订单/);
  assert.equal(await page.evaluate(()=>testWait.blocked()),true);
  await page.evaluate(()=>testWait.reads.shift()());await gone();
  assert.deepEqual(await page.evaluate(()=>[testWait.writes,testWait.pushes]),[1,0]);
  cases.push('confirmation breathes only while pending, lost receipt rechecked without duplicate submission or push');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,passed:cases.length,cases,errors}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

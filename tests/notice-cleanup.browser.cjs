'use strict';
// The actual mobile order renderer, with only a virtual order, clock and
// notification tray. No service worker, account, or outgoing requests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const dir=path.resolve(__dirname,'../redesign-preview');
const appSource=fs.readFileSync(path.join(dir,'preview.js'),'utf8')
 .replace(/^import .* from '(?:firebase\/[^']+|\.\.\/cloud\/(?:shared-count|store)\.js)';\n/gm,'')
 .replace(/boot\(\)\.catch\([\s\S]*$/,'');

function tray(){
 const items=[],closed=[];
 const reg={scope:new URL('./',location.href).href,async getNotifications(){
  if(window.tray.denied){
   window.tray.denials++;
   throw new DOMException('Unavailable','NotAllowedError');
  }
  return items.filter(n=>!closed.includes(n.tag));
 }};
 window.ccxPhone={noticeAccess:(uid,until)=>uid==='viewer'&&Number.isFinite(until)?{registration:reg,since:0}:null};
 window.tray={closed,denied:false,denials:0,add(tag,timestamp){
  const token=crypto.randomUUID(),test='ccx-phone-test-';
  const data=tag.startsWith(test)?{ccxTest:{id:tag.slice(test.length),token}}:
    {orderReceipt:{id:crypto.randomUUID(),token,order:true}};
  items.push({tag,data,timestamp,close(){closed.push(tag);}});
 }};
}
function mount(){
 source=require('../current-order.json');
 releaseLocked=false;peerEnabled=peerViewing=cloudReady=true;cloudPhase='saved';shopEpoch=sessionEpoch;
 user={uid:'viewer'};member={active:true,role:'editor',name:'模拟丙'};
 const day='2026-12-16',id='count-'+crypto.randomUUID(),now=Date.parse(day+'T12:30:00Z');
 clockAnchor={epoch:sessionEpoch,source:'server',ms:now,tick:clockTick(),slack:1,wall:Date.now()};
 function saved(revision,amount){
  const d=Core().create(source,day,id);
  d.scope=['kr'];d.seen={};d.deferred={};d.ackWrong={};
  for(const p of d.catalog.filter(p=>Core().inScope(d,p))){
   if(p.id==='kr:21'&&amount)Core().edit(d,p.id,'quantity',String(amount));
   Core().finish(d,p.id,p.id!=='kr:21'||!amount);d.seen[p.id]=true;
  }
  d.status='reviewed';
  return {...C.submission(d,Core(),source),id,revision,mutationId:crypto.randomUUID(),orderStage:'finalized',
    updatedAt:now-540000+revision*5000,updatedBy:'colleague-'+revision,updatedByName:'模拟甲'};
 }
 const rows=[saved(1,0),saved(2,1),saved(3,4)];
 const tags=rows.map((row,i)=>id+'/'+(i?'amend-':'')+row.mutationId);
 tags.forEach((tag,i)=>window.tray.add(tag,rows[i].updatedAt));
 window.tray.add('ccx-phone-test-'+crypto.randomUUID(),now-60000);
 peerApi={read:async()=>C.clone(peerLatest),amend(){throw Error('Unexpected write');}};
 api={read:async()=>C.clone(order),history:async()=>C.clone(history)};
 function show(n){
  const row=rows[n-1];
  draft=JSON.parse(row.snapshot);
  peerLatest=peerBase={orderId:id,localId:id,revision:100+n,draft:C.clone(draft),date:day,
   stage:'finalized',mutationId:row.mutationId,body:row.snapshot,updatedAt:row.updatedAt};
  acceptOrder(row);history=rows.slice(0,n).reverse().map(({id,...r})=>r);render();
 }
 window.rehearsal={tags,show,enter(){noticeCleanupSignal('enter');}};
 show(2);
 syncShopClock=async()=>day;
 Object.assign(window.rehearsal,{
  timeLimit(){
   noticeCleanupSignal('stop');window.tray.closed.length=0;
   rows[0].updatedAt=clockAnchor.ms+clockTick()-clockAnchor.tick+1400-8*3600000;
   show(3);document.getElementById('cover').showModal();
   noticeCleanupSignal('sync');
  },
  reset(){
   noticeCleanupSignal('stop');window.tray.closed.length=0;show(2);
   window.rehearsal.reads=0;window.rehearsal.release=null;
   peerApi.read=async()=>{window.rehearsal.reads++;return C.clone(peerLatest);};
  },
  hold(){
   const old=C.clone(peerLatest),r=window.rehearsal;
   peerApi.read=async()=>{
    if(++r.reads===1)return new Promise(resolve=>{r.release=()=>resolve(old);});
    return C.clone(peerLatest);
   };
  },
  detail(){
   const r=window.rehearsal;
   const next={...peerLatest,revision:103,mutationId:rows[2].mutationId,
    body:rows[2].snapshot,draft:JSON.parse(rows[2].snapshot),updatedAt:rows[2].updatedAt};
   api.read=()=>new Promise(resolve=>{r.detailReady=()=>resolve(C.clone(rows[2]));});
   api.history=async()=>C.clone(rows.slice().reverse());
   peerApi.read=async()=>C.clone(next);
  },
  fail(){peerApi.read=async()=>{throw Error('offline fixture');};},
  reconnect(){peerApi.read=async()=>C.clone(peerLatest);},
  resume(){window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));},
  blocked(){try{requireConfirmedSupplierOrder();return false;}catch{return true;}},
  pending(){return !!wakeRead;},
 });
}
const js=require('esbuild').buildSync({stdin:{
 contents:"window.CountCore=require('../count-core.js');\n"+appSource+'\n('+mount.toString()+')();',
 resolveDir:dir,sourcefile:'notice-cleanup-fixture.js'
},bundle:true,format:'iife',write:false}).outputFiles[0].text;
const url='https://ccx.invalid/ordering/';
const html=`<!doctype html><html lang="zh-CN" data-order-mode="production"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${fs.readFileSync(path.join(dir,'preview.css'),'utf8')}</style></head><body>
<div class="banner">川川香</div><div id="app"></div>
<nav class="tabs"><button data-act="tab" data-tab="count">盘货</button><button data-act="tab" data-tab="order">订单</button></nav>
<div id="toast"></div><dialog id="cover">详情</dialog></body></html>`;
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 const errors=[],cases=[];
 try{
  const ctx=await browser.newContext({viewport:{width:393,height:844},isMobile:true,hasTouch:true,
    timezoneId:'America/New_York',serviceWorkers:'block'});
  await ctx.addInitScript(tray);
  await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
  const page=await ctx.newPage();page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.bringToFront();
  await page.addScriptTag({content:js});
  const closed=()=>page.evaluate(()=>window.tray.closed);
  const tags=await page.evaluate(()=>window.rehearsal.tags);
  const rolls=page.locator('#rows .order[data-id="kr:21"] .num');
  await page.locator('.changes-banner').waitFor();
  assert.match(await page.locator('.changes-banner').innerText(),/第 2 版/);
  await page.evaluate(()=>{document.getElementById('cover').showModal();window.rehearsal.enter();});
  await page.waitForTimeout(1700);
  assert.deepEqual(await closed(),[]);cases.push('a dialog covering the order does not count as reading');
  await page.evaluate(()=>{document.getElementById('cover').close();window.rehearsal.enter();});
  await page.tap('.tabs [data-tab=count]');
  await page.waitForTimeout(1700);
  assert.deepEqual(await closed(),[]);cases.push('leaving for counting cancels the pending read');
  await page.evaluate(()=>{window.tray.denied=true;});
  await page.tap('.tabs [data-tab=order]');
  await page.waitForFunction(()=>window.tray.denials>0);
  assert.deepEqual(await closed(),[]);
  assert.equal(await rolls.innerText(),'1봉');
  cases.push('tray access failure leaves the latest order and notices intact');
  await page.evaluate(()=>{window.tray.denied=false;});
  await page.tap('.tabs [data-tab=count]');await page.tap('.tabs [data-tab=order]');
  await page.waitForFunction(()=>window.tray.closed.length>=2);
  assert.deepEqual((await closed()).sort(),tags.slice(0,2).sort());
  cases.push('covered final and amendment close, future amendment and test stay');
  await page.evaluate(()=>window.rehearsal.show(3));
  assert.match(await page.locator('.changes-banner').innerText(),/第 3 版/);
  assert.equal(await rolls.innerText(),'4봉');
  await page.waitForTimeout(1700);
  assert.deepEqual((await closed()).sort(),tags.slice(0,2).sort());
  cases.push('live update alone never reads the third revision');
  await page.tap('.tabs [data-tab=count]');await page.tap('.tabs [data-tab=order]');
  await page.waitForFunction(()=>window.tray.closed.length>=3);
  assert.deepEqual((await closed()).sort(),tags.slice().sort());
  cases.push('intentional return covers the new revision');
  const progress=page.locator('#ccx-return-state');
  await page.evaluate(()=>{const r=window.rehearsal;r.reset();r.hold();r.resume();});
  assert.equal(await page.evaluate(()=>window.rehearsal.blocked()),true);
  await progress.waitFor();assert.match(await progress.innerText(),/正在核对最新订单/);
  const pos=await progress.boundingBox();
  assert.ok(Math.abs(pos.x+pos.width/2-196.5)<3&&Math.abs(pos.y+pos.height/2-422)<3);
  assert.deepEqual(await closed(),[]);
  await page.evaluate(()=>window.rehearsal.release());
  await progress.waitFor({state:'detached'});
  await page.waitForFunction(()=>window.tray.closed.length>=2);
  assert.deepEqual((await closed()).sort(),tags.slice(0,2).sort());
  cases.push('focus-only return protects export instantly, shows centered status and checks only the visible version');
  await page.evaluate(()=>{const r=window.rehearsal;r.reset();r.hold();r.resume();r.show(3);r.release();});
  await page.waitForFunction(()=>window.tray.closed.length>=3);
  assert.deepEqual((await closed()).sort(),tags.slice().sort());
  assert.equal(await rolls.innerText(),'4봉');
  assert.equal(await page.evaluate(()=>window.rehearsal.reads),3);
  cases.push('older read overtaken by listener rechecks once and verifies exact new head before closing');
  await page.evaluate(()=>{const r=window.rehearsal;r.reset();r.fail();r.resume();});
  await progress.locator('button').waitFor();
  assert.equal(await page.evaluate(()=>window.rehearsal.blocked()),true);
  assert.deepEqual(await closed(),[]);
  await page.evaluate(()=>window.rehearsal.reconnect());
  await progress.locator('button').tap();
  await progress.waitFor({state:'detached'});
  await page.waitForFunction(()=>window.tray.closed.length>=2);
  assert.equal(await page.evaluate(()=>window.rehearsal.blocked()),false);
  cases.push('failure keeps tray, protects export, retry recovers');
  await page.evaluate(()=>{const r=window.rehearsal;r.reset();r.detail();r.resume();});
  await progress.waitFor();assert.match(await progress.innerText(),/已定稿，正在读取明细/);
  assert.equal(await page.evaluate(()=>window.rehearsal.blocked()),true);
  assert.deepEqual(await closed(),[]);
  await page.evaluate(()=>window.rehearsal.detailReady());
  await progress.waitFor({state:'detached'});
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(1250);
  assert.deepEqual(await closed(),[]);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>window.tray.closed.length>=3);
  assert.deepEqual((await closed()).sort(),tags.slice().sort());
  assert.equal(await rolls.innerText(),'4봉');
  cases.push('order details load separately, early tray pull cancels removal, next focus verifies again');
  await page.evaluate(()=>window.rehearsal.timeLimit());
  await page.waitForTimeout(400);assert.deepEqual(await closed(),[]);
  await page.waitForFunction(()=>window.tray.closed.length>0);
  assert.deepEqual(await closed(),[tags[0]]);
  assert.equal(await page.locator('#cover').evaluate(e=>e.open),true);
  cases.push('eight-hour timer closes only the expired first message, without interrupting an open dialog');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,passed:cases.length,cases,errors}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

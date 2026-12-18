'use strict';
// The real entry, opening controller, order logic, installer and service worker
// run together. Build two editions in a private directory. Only account/store
// adapters, media playback and release timing are fixtures.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const root=path.resolve(__dirname,'..'),Core=require('../count-core.js'),C=require('../cloud/core.cjs');
const products=require('../current-order.json'),inventory=require('../scripts/site-files.cjs');
const modes=['auto','late','slow','late-notice','slow-notice','late-slow-notice',
 'late-typing','late-slow-typing','late-apply','late-race','late-snooze','late-multi'];
function fixture(typing){
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),id='count-handoff-17';
 const d=Core.create(products,day,id),stamp=Date.now();
 Object.assign(d,{scope:['kr'],seen:{},deferred:{},ackWrong:{}});
 if(!typing){
  for(const p of d.catalog.filter(p=>Core.inScope(d,p))){
   if(p.id==='kr:21')Core.edit(d,p.id,'quantity','4');
   Core.finish(d,p.id,p.id!=='kr:21');d.seen[p.id]=true;
  }
  Object.assign(d,{status:'reviewed',savedAt:stamp,reviewedAt:new Date(stamp).toISOString()});
 }
 const meta={mutationId:'handoff-2',updatedAt:stamp,updatedBy:'tester',updatedByName:'模拟甲'};
 const head={orderId:id,localId:id,date:day,stage:typing?'draft':'finalized',revision:2,
  draft:d,body:JSON.stringify(d),...meta};
 const order=typing?null:{id,orderStage:'finalized',revision:2,...C.submission(d,Core,products),...meta};
 return {head,order};
}
const adapters=`
 window.CountCore=require('../count-core.js');
 const mock=window.integration;
 const initializeApp=()=>({}),getFirestore=()=>({}),getAuth=()=>({currentUser:{uid:'tester'}}),doc=()=>({});
 const getDocFromServer=async()=>({exists:()=>true,data:()=>({name:'模拟甲',role:'owner',active:true})});
 function onAuthStateChanged(auth,cb){mock.authenticate=()=>cb(auth.currentUser);if(!mock.slow)queueMicrotask(mock.authenticate);}
 function store(){return {read:()=>mock.read('order'),history:async()=>[],create:mock.write,save:mock.write};}
 function sharedCountStore(){return {read:()=>mock.read('head'),watch:()=>()=>{},
  start:mock.write,save:mock.write,amend:mock.write,finalize:mock.write,reopen:mock.write};}
 window.ccxPhone={session(){},finalized:mock.forbid};
`;
function editions(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-startup-'));
 const file=name=>path.join(tmp,name);
 try{
  for(const name of [...inventory,'ordering/splash.js']){
   fs.mkdirSync(path.dirname(file(name)),{recursive:true});
   fs.copyFileSync(path.join(root,name),file(name));
  }
  const dir=path.join(root,'redesign-preview');
  const raw=fs.readFileSync(path.join(dir,'preview.js'),'utf8')
   .replace(/^import .* from '(?:firebase\/[^']+|\.\.\/cloud\/(?:shared-count|store)\.js)';\n/gm,'');
  const probe='\nmock.state=()=>({member:member?.name,qty:draft?.items?.[draft?.catalog[pos]?.id]?.quantity,screen,rev:order?.revision,checked:entryVerified()});';
  require('esbuild').buildSync({stdin:{contents:adapters+raw+probe,resolveDir:dir,sourcefile:'startup-fixture.js'},
   bundle:true,format:'iife',minify:true,outfile:file('redesign-preview/preview.bundle.js')});
  fs.writeFileSync(file('ordering/firebase-config.json'),JSON.stringify({enabled:true,sharedCounts:true,firebase:{}}));
  const worker=file('ordering/phone-service.js');
  fs.writeFileSync(worker,fs.readFileSync(worker,'utf8').replace(/https:\/\/ccx-(?:standby|order-notices)[^/'"]+/g,'http://127.0.0.1:1'));
  function build(){
   execFileSync(process.execPath,[path.join(root,'scripts/shell.cjs')],{cwd:tmp});
   const files=Object.fromEntries(inventory.map(name=>[name,fs.readFileSync(file(name))]));
   return {files,build:JSON.parse(files['ordering/release.json']).build};
  }
  const first=build();
  fs.appendFileSync(file('redesign-preview/preview.css'),'\n/* second edition */\n');
  const next=build();assert.notEqual(first.build,next.build);
  return {first,next};
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
function init({data,slow}){
 const mock=window.integration={slow,opened:false};
 sessionStorage.starts=String(Number(sessionStorage.starts||0)+1);
 mock.read=async key=>structuredClone(data[key]);
 mock.write=()=>new Promise(()=>{}); // Deliberately leave draft sync pending.
 mock.forbid=()=>{sessionStorage.pushed='yes';throw Error('Unexpected push');};
 if(window.Notification)Notification.requestPermission=mock.forbid;
 if(window.PushManager)PushManager.prototype.subscribe=mock.forbid;
 if(window.ServiceWorkerRegistration)ServiceWorkerRegistration.prototype.showNotification=mock.forbid;
 // Trigger the real opening controller without a decoder or a download.
 const media=HTMLMediaElement.prototype;
 media.canPlayType=()=>'probably';
 Object.defineProperty(media,'src',{configurable:true,set(){}});
 media.play=function(){this.dispatchEvent(new Event('playing'));return Promise.resolve();};
 addEventListener('ccx-opening-done',()=>{
  if(window.ccxOpeningShown)sessionStorage.films=String(Number(sessionStorage.films||0)+1);
  mock.opened=true;
 });
 new MutationObserver(records=>{
  for(const r of records)for(const n of r.addedNodes){
   if(n.id==='login'||n.querySelector?.('#login')||n.textContent?.includes('去登录'))sessionStorage.flashed='yes';
  }
 }).observe(document,{childList:true,subtree:true});
}
const mime={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',mp4:'video/mp4'};
async function run(browser,{first,next},mode){
 const late=mode.includes('late'),slow=mode.includes('slow'),typing=mode.includes('typing'),notice=mode.includes('notice');
 let edition=first,publish=false,hold=late;
 const errors=[],replies=[];
 const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1).replace(/\/$/,'/index.html');
  if(file==='ordering/setup.html')return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>setup</title>');
  const release=file==='ordering/release.json'&&publish;
  const finish=()=>{
   if(release)edition=next;
   if(!Object.hasOwn(edition.files,file))return res.writeHead(404).end();
   res.writeHead(200,{'Content-Type':mime[file.split('.').at(-1)]||'application/octet-stream',
    'Cache-Control':'no-store','Content-Security-Policy':"connect-src 'self'"}).end(edition.files[file]);
  };
  if(hold&&release)replies.push(finish);else finish();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,url=origin+'/ordering/';
 let ctx,p;
 try{
  ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,timezoneId:'Asia/Seoul'});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin||!['GET','HEAD'].includes(r.request().method())){errors.push(u.origin);return r.abort();}
   return r.continue();
  });
  p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('pendingRelease',()=>replies.length);
  const release=async()=>{
   await p.waitForFunction(async()=>await pendingRelease()>0);
   hold=false;assert.equal(replies.length,1);replies.shift()();
  };
  await p.goto(url+'setup.html');
  await p.evaluate(async()=>{window.reg=await navigator.serviceWorker.register('./phone-service.js');});
  await p.waitForFunction(()=>reg.active?.state==='activated');
  await p.addInitScript(init,{slow,data:fixture(typing)});
  publish=true;
  await p.goto(url+(notice?'?notice=count-handoff-17%2Fhandoff-1':''));
  await p.waitForFunction(()=>!!window.integration?.authenticate&&!!navigator.serviceWorker.controller);
  const ready=()=>p.waitForFunction(target=>window.ccxUpdate?.getState().ready===target,next.build);
  if(!late)await ready();
  if(mode==='auto')await p.waitForFunction(()=>ccxUpdate.getState().armed);
  assert.equal(await p.evaluate(()=>ccxUpdate.getState().current),first.build);
  await p.evaluate(()=>document.getElementById('ccx-welcome')?.dispatchEvent(new Event('animationend')));
  if(mode!=='auto'){
   await p.waitForFunction(()=>integration.opened);
   if(slow){
    await p.locator('#ccx-return-state').waitFor();
    assert.match(await p.locator('#ccx-return-state').innerText(),/核对账号/);
    await p.evaluate(()=>{void integration.authenticate();});
   }
   await p.waitForFunction(edit=>edit?integration.state().checked:integration.state().rev===2,typing);
   if(typing){
    await p.locator('.cell[data-act=open]').first().tap();
    await p.locator('[data-act=key][data-key="2"]').tap();
    await p.locator('[data-act=key][data-key="."]').tap();
    assert.equal(await p.evaluate(()=>integration.state().qty),'2.');
   }
   if(late)await release();
   await ready();
   await p.locator('.tabs [data-tab=more].has-release').waitFor({state:typing?'attached':'visible'});
   const strip=p.locator('.release-strip');
   if(!typing&&!notice)await strip.waitFor();
   assert.equal(await p.evaluate(()=>ccxUpdate.getState().current),first.build);
   assert.equal(await p.evaluate(()=>ccxUpdate.getState().applying),false);
   if(typing){
    await p.evaluate(()=>ccxUpdate.apply());
    assert.equal(await p.evaluate(()=>integration.state().qty),'2.');
    assert.match(await p.evaluate(()=>ccxUpdate.getState().message),/输入|保存/);
    assert.equal(await p.locator('.pad:visible').count(),1);
   }else if(notice){
    await p.locator('#notice-hint').waitFor();
    assert.match(await p.locator('#notice-hint').innerText(),/更新后的订单/);
    assert.equal(await p.evaluate(()=>ccxUpdate.getState().notice),true);
   }else if(mode==='late-race'){
    hold=true;
    await strip.locator('[data-upgrade=apply]').tap();
    await p.waitForFunction(()=>ccxUpdate.getState().applying);
    await p.locator('[data-act=open-order-search]').tap();
    await p.locator('#find').fill('大蒜');
    await release();
    await p.waitForFunction(()=>!ccxUpdate.getState().applying);
    assert.match(await p.evaluate(()=>ccxUpdate.getState().message),/输入|保存/);
    assert.equal(await p.locator('#find').inputValue(),'大蒜');
   }else if(mode==='late-multi'){
    const other=await ctx.newPage();await other.goto(url+'setup.html');await p.bringToFront();
    await p.evaluate(()=>ccxUpdate.apply());
    assert.match(await p.evaluate(()=>ccxUpdate.getState().message),/另一个页面/);
    await other.close();
   }else if(mode==='late-apply'){
    await strip.locator('[data-upgrade=apply]').tap();
   }else{
    await strip.locator('[data-upgrade=later]').tap();
    if(mode==='late-snooze')await p.evaluate(()=>ccxUpdate.check());
    assert.equal(await p.evaluate(()=>ccxUpdate.getState().later),true);
    assert.equal(await p.locator('.tabs [data-tab=more].has-release').count(),1);
   }
   if(mode!=='late-apply')assert.equal(await strip.count(),0);
  }
  const updated=mode==='auto'||mode==='late-apply';
  if(updated){
   await p.waitForFunction(target=>window.ccxUpdate?.getState().current===target&&
    !ccxUpdate.getState().checking&&window.integration?.state?.().rev===2,next.build);
   assert.equal(await p.evaluate(()=>!!window.ccxOpeningShown),false);
  }
  const state=await p.evaluate(()=>integration.state());
  assert.equal(state.member,'模拟甲');assert.equal(state.screen,typing?'count':'order');
  if(!typing)assert.equal(state.rev,2);
  assert.deepEqual(await p.evaluate(()=>[Number(sessionStorage.starts),Number(sessionStorage.films),
   !!sessionStorage.flashed,!!sessionStorage.pushed]),[updated?2:1,1,false,false]);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine,'startup integration',mode);
 }catch(e){
  console.error('FAILED',engine,mode,errors,await p?.evaluate(()=>[window.integration?.state?.(),window.ccxUpdate?.getState()]).catch(()=>null));
  throw e;
 }finally{await ctx?.close();server.close();server.closeAllConnections();}
}
(async()=>{
 const builds=editions(),browser=await pw[engine].launch({headless:true});
 try{
  for(let i=0;i<modes.length;i+=2)await Promise.all(modes.slice(i,i+2).map(mode=>run(browser,builds,mode)));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

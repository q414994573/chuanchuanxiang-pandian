'use strict';
// Each phone is a disposable browser context on its own loopback origin.
// Exercise the shipped installer and worker. Only release bytes, the order
// safety callback and opening events are fixtures. No shop or push traffic.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const read=name=>fs.readFileSync(path.join(__dirname,'../ordering',name),'utf8');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const worker=read('phone-service.js'),installer=read('install.js');
const before={
 'ccx-ordering-draft-v1':'{"catalog":"previous","quantity":"2","pending":false}',
 'ccx:marks5:sound:b':'off',
 'ccx-interaction-feedback-v1':'{"sound":true,"keypad":true}'
};
function edition(number){
 const build=sha('edition '+number).slice(0,16);
 const files={
  'index.html':`<!doctype html><html data-order-mode="production"><head>
    <meta charset="utf-8"><meta name="ccx-version" content="${build}">
    </head><body><div class="banner">川川香</div>
    <button id="ccx-install" hidden>安装</button>
    <div id="ccx-welcome"></div>
    <script>
    const entries=JSON.parse(sessionStorage.entriesSeen||'[]');
    entries.push('${build}');sessionStorage.entriesSeen=JSON.stringify(entries);
    const mode=sessionStorage.mode;
    const active=entries.length===1&&['auto','notice','warm','skip','interrupt','early','late','armed-skip'].includes(mode);
    window.ccxOpeningState={active,interacted:false,notice:new URL(location).searchParams.has('notice')};
    addEventListener('ccx-notice-open',()=>ccxOpeningState.notice=true);
    window.finishFilm=()=>{
     ccxOpeningState.active=false;document.getElementById('ccx-welcome')?.remove();
     dispatchEvent(new Event('ccx-opening-done'));
    };
    if(!active)document.getElementById('ccx-welcome').remove();
    // Signal during the actual handshake, before a fast worker can finish.
    addEventListener('ccx-update-change',()=>{
     if(!ccxOpeningState.active||!['warm','skip','interrupt','early'].includes(mode)||
       window.interrupted||!window.ccxUpdate?.getState().applying)return;
     window.interrupted=true;
     queueMicrotask(()=>{
      if(mode==='skip')ccxOpeningState.interacted=true;
      if(mode==='warm')dispatchEvent(new Event('ccx-notice-open'));
      if(mode==='interrupt')dispatchEvent(new Event('input'));
      finishFilm();
     });
    });
    </script>
    <script src="./install.js"></script>
    <div id="app"></div>
    <button id="manual">现在更新</button>
    <script src="./app.js"></script></body></html>`,
  'install.js':installer,
  'app.js':`window.fixture='${build}';
   window.ccxUpdate.bind(()=>window.busy||'',()=>window.activeTab||'order');
   if(sessionStorage.mode==='late'&&ccxOpeningState.active)finishFilm();
   document.getElementById('manual').onclick=async()=>{
    window.done=false;
    await window.ccxUpdate.apply();
    window.done=true;
   };`
 };
 const digests=Object.fromEntries(Object.entries(files).map(([name,data])=>[name,sha(data)]));
 const version=sha(JSON.stringify(digests)).slice(0,16);
 files['release.json']=JSON.stringify({version,build,summary:'模拟更新 '+number,entry:digests['index.html']});
 files['phone-service.js']=worker
  .replace(/^const shellManifest=.*;$/m,'const shellManifest='+JSON.stringify({version,digests,build})+';')
  .replace(/https:\/\/ccx-standby-[^']+/g,'http://127.0.0.1:1')
  .replace(/https:\/\/ccx-order-notices\.[^']+/g,'http://127.0.0.1:1');
 return {files,build};
}
async function seed(settings){
 const reg=await navigator.serviceWorker.register('./phone-service.js');
 await navigator.serviceWorker.ready;
 for(const [k,v] of Object.entries(settings.before))localStorage.setItem(k,v);
 for(const name of ['ccx-intro-media-v1','ccx-notification-receipts-v1']){
  await (await caches.open(name)).put('./fixture-sentinel',new Response(name));
 }
 sessionStorage.mode=settings.scenario;
 // The first document is deliberately uncontrolled.
 if(reg.active.state!=='activated')await new Promise(resolve=>{
  const w=reg.active;
  w.addEventListener('statechange',()=>{if(w.state==='activated')resolve();});
 });
}
async function preserved(expected){
 const saved={};
 for(const key in expected)saved[key]=localStorage.getItem(key);
 const protectedCaches=[];
 for(const name of ['ccx-intro-media-v1','ccx-notification-receipts-v1']){
  const item=await caches.match('./fixture-sentinel',{cacheName:name});
  protectedCaches.push(await item?.text());
 }
 return {saved,protectedCaches};
}
async function run(browser,gap,scenario){
 const first=edition(50),latest=edition(50+gap),errors=[],traces=[];
 let target=scenario==='replace'?edition(51):latest;
 let release=first,drop=false,corrupt=scenario==='mixed',publish=false;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/ordering/setup.html'||url.pathname==='/observer')return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>seed</title>');
  if(!url.pathname.startsWith('/ordering/'))return res.writeHead(404).end();
  const name=url.pathname.slice('/ordering/'.length)||'index.html';
  // Publish after the old page has been served, before its first version
  // check. This prevents an automatic browser navigation update racing setup.
  if(publish&&name==='release.json')release=target;
  traces.push([release.build,name,drop?'offline':corrupt?'mixed':'normal']);
  if(drop)return res.writeHead(503).end();
  if(!Object.hasOwn(release.files,name))return res.writeHead(404).end();
  const type=name.endsWith('.js')?'application/javascript':name.endsWith('.json')?'application/json':'text/html';
  res.writeHead(200,{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store'});
  res.end(corrupt&&release===latest&&name==='app.js'?first.files[name]:release.files[name]);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,url=origin+'/ordering/';
 const ctx=await browser.newContext({viewport:{width:393,height:852},hasTouch:true,isMobile:true});
 ctx.setDefaultTimeout(12000);
 let p;
 try{
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
  await ctx.addInitScript(()=>{
   const forbidden=()=>{localStorage.testPrompted='yes';throw Error('Unexpected phone prompt or push');};
   if(window.Notification)Notification.requestPermission=forbidden;
   if(window.PushManager)PushManager.prototype.subscribe=forbidden;
   if(window.ServiceWorkerRegistration)ServiceWorkerRegistration.prototype.showNotification=forbidden;
  });
  p=await ctx.newPage();
  await p.goto(url+'setup.html');
  await p.evaluate(seed,{before,scenario});
  let other;
  if(scenario==='windows'){
   other=await ctx.newPage();
   await other.goto(url);
   await other.waitForFunction(v=>window.ccxUpdate?.getState().latest===v,first.build);
   await p.bringToFront();
  }
  publish=true;
  await p.goto(url+(scenario==='notice'?'?notice=count-example/revision':''));
  assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),true);
  const state=()=>p.evaluate(()=>ccxUpdate.getState());
  const entries=()=>p.evaluate(()=>JSON.parse(sessionStorage.entriesSeen));
  const loaded=async(expected,versions)=>{
   await p.waitForFunction(v=>window.fixture===v&&window.ccxUpdate?.getState().current===v,expected);
   assert.deepEqual(await entries(),versions);
  };
  await loaded(first.build,[first.build]);
  if(scenario==='replace'){
   await p.waitForFunction(v=>ccxUpdate.getState().ready===v&&!ccxUpdate.getState().checking,target.build);
   await p.evaluate(()=>ccxUpdate.later());
   assert((await state()).later);
   target=latest;
   await p.evaluate(()=>ccxUpdate.check());
  }
  if(scenario==='mixed'){
   // Wait for the bad response to be handed to the worker before asserting
   // installation failure. Merely seeing no waiting worker is insufficient.
   const timeout=Date.now()+12000;
   while(Date.now()<timeout&&!traces.some(([v,f])=>v===latest.build&&f==='app.js')){
    await p.waitForTimeout(50);
   }
   await p.evaluate(async()=>{window.fixtureReg=await navigator.serviceWorker.getRegistration();});
   await p.waitForFunction(target=>{
    const reg=window.fixtureReg;
    return ccxUpdate.getState().latest===target&&!ccxUpdate.getState().checking&&!reg.installing&&!reg.waiting;
   },latest.build);
   assert(traces.some(([v,f])=>v===latest.build&&f==='app.js'),'the mismatched application must have been downloaded');
   assert(!(await state()).ready,'refuse mixed assets');
   await loaded(first.build,[first.build]);
   corrupt=false;
   await p.evaluate(()=>ccxUpdate.check());
  }
  await p.waitForFunction(v=>window.ccxUpdate?.getState().ready===v,latest.build);
  assert.equal((await state()).latest,latest.build);
  assert(!(await state()).later,'snoozing one release must not hide the next');
  await loaded(first.build,[first.build]);
  if(scenario==='armed-skip'){
   // The worker has already activated, but the current document is still
   // old. Skipping the film must leave manual switching available.
   await p.waitForFunction(()=>ccxUpdate.getState().armed);
   await p.evaluate(()=>{
    ccxOpeningState.interacted=true;
    dispatchEvent(new Event('pointerdown'));
    finishFilm();
   });
  }
  if(['notice','warm','skip','interrupt','early','late','armed-skip'].includes(scenario)){
   if(scenario==='notice')await p.evaluate(()=>finishFilm());
   else if(!['late','armed-skip'].includes(scenario))await p.waitForFunction(()=>window.interrupted);
   await p.waitForFunction(()=>!ccxOpeningState.active&&!ccxUpdate.getState().applying);
   assert(!(await state()).armed,'interruption or an early end must cancel automatic switching');
   await loaded(first.build,[first.build]);
   assert.equal((await state()).ready,latest.build);
  }
  if(['notice','warm','skip','interrupt','late'].includes(scenario)){
   // Close naturally; reopening must use the new bytes without a forced reload.
   await p.close();
   p=await ctx.newPage();
   await p.goto(origin+'/observer');
   // Wait for the actual active build, not just registration or a pending
   // promise. Rapid reopening during installation can still serve the old HTML.
   await p.evaluate(async url=>{window.fixtureReg=await navigator.serviceWorker.getRegistration(url);},url);
   await p.waitForFunction(()=>!fixtureReg.installing&&!fixtureReg.waiting&&fixtureReg.active?.state==='activated');
   assert.equal(await p.evaluate(async()=>new Promise((resolve,reject)=>{
    const c=new MessageChannel(),timer=setTimeout(()=>reject(Error('version timeout')),5000);
    c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();resolve(e.data.build);};
    fixtureReg.active.postMessage('ccx-shell-version',[c.port2]);
   })),latest.build);
   await p.goto(url);
   await loaded(latest.build,[latest.build]);
  }else{
   if(scenario==='windows'||scenario==='manual'){
    if(!other)await p.evaluate(()=>window.busy='数量还没保存');
    await p.click('#manual');
    await p.waitForFunction(()=>window.done&&!!window.ccxUpdate.getState().message);
    assert.match((await state()).message,other?/另一个页面/:/没保存/);
    assert.equal((await state()).ready,latest.build);
    await loaded(first.build,[first.build]);
    if(other){
     assert.equal(await other.evaluate(()=>window.fixture),first.build);
     await other.close();
     await p.bringToFront();
    }else await p.evaluate(()=>window.busy='');
   }
   if(scenario==='auto'){
    await p.waitForFunction(()=>ccxUpdate.getState().armed);
    await loaded(first.build,[first.build]);
    await p.evaluate(()=>finishFilm());
   }else{
    await p.evaluate(()=>window.activeTab='more');
    await p.click('#manual');
   }
   await loaded(latest.build,[first.build,latest.build]);
   await p.waitForFunction(v=>ccxUpdate.getState().latest===v,latest.build);
   assert(!(await state()).ready,'no repeat update for running version');
   assert.deepEqual(await p.evaluate(()=>[ccxUpdate.takeView(),ccxUpdate.takeView()]),
    [scenario==='auto'?'order':'more',''],'remember the screen once');
  }
  const history=await entries();
  drop=true;
  await p.reload();
  await loaded(latest.build,[...history,latest.build]);
  assert.deepEqual(await p.evaluate(preserved,before),{
   saved:before,protectedCaches:['ccx-intro-media-v1','ccx-notification-receipts-v1']
  });
  assert.equal(await p.evaluate(()=>localStorage.getItem('testPrompted')),null);
  assert.deepEqual(errors,[]);
  console.log(engine,'cross-version',gap,scenario,first.build,'->',latest.build,'offline verified');
 }catch(e){
  console.error({engine,gap,scenario,traces,errors,state:await p?.evaluate(()=>[sessionStorage.entriesSeen,window.fixture,window.ccxUpdate?.getState()]).catch(()=>null)});
  throw e;
 }finally{await ctx.close();server.close();server.closeAllConnections();}
}
(async()=>{
 const browser=await pw[engine].launch({headless:true});
 try{
  for(const [gap,mode] of [
   [1,'auto'],[2,'manual'],[3,'notice'],[5,'windows'],[10,'mixed'],[2,'skip'],
   [3,'replace'],[1,'warm'],[5,'interrupt'],[2,'early'],[2,'late'],[1,'armed-skip']
  ]){
   await run(browser,gap,mode);
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

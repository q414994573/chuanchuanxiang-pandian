'use strict';
// Use the ordering entry and its real boot path with in-memory cloud and
// account adapters. No external request, write, push or service worker.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(process.env.CCX_BROWSER_SOURCE||path.join(__dirname,'..'));
const output=process.env.CCX_BROWSER_OUTPUT||path.join(root,'test-output/animation-handoff');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const entry='https://ccx.invalid/ordering/',now=Date.parse('2026-12-17T08:45:00+09:00');
const Core=require(path.join(root,'count-core.js')),C=require(path.join(root,'cloud/core.cjs'));
const products=require(path.join(root,'current-order.json'));
function fixture(day,revision){
 const id='count-handoff-17',stamp=Date.parse(day+(day==='2026-12-16'?'T21:41:00+09:00':'T08:15:00+09:00'));
 const d=Core.create(products,day,id);
 d.scope=['kr'];d.seen={};d.deferred={};d.ackWrong={};
 for(const p of d.catalog.filter(p=>Core.inScope(d,p))){
  if(p.id==='kr:21')Core.edit(d,p.id,'quantity',String(2+revision));
  Core.finish(d,p.id,p.id!=='kr:21');d.seen[p.id]=true;
 }
 d.status='reviewed';d.savedAt=stamp;d.reviewedAt=new Date(stamp).toISOString();
 const meta={mutationId:'handoff-'+revision,updatedAt:stamp,updatedBy:'tester',updatedByName:'模拟甲'};
 const head={orderId:id,localId:id,date:day,stage:'finalized',revision:50+revision,
  draft:C.clone(d),body:JSON.stringify(d),...meta};
 const order={id,orderStage:'finalized',revision,...C.submission(d,Core,products),...meta};
 return {head,order,local:{draft:d,pos:0,field:'qty',savedAt:stamp,backupUid:'tester',cloudAt:stamp,peerBase:head}};
}
const dir=path.join(root,'redesign-preview');
const raw=fs.readFileSync(path.join(dir,'preview.js'),'utf8')
 .replace(/^import .* from '(?:firebase\/[^']+|\.\.\/cloud\/(?:shared-count|store)\.js)';\n/gm,'');
const adapters=`
 window.CountCore=require('../count-core.js');
 const mock=window.handoff;
 const initializeApp=()=>({}),getFirestore=()=>({}),getAuth=()=>({currentUser:{uid:'tester'}}),doc=()=>({});
 const getDocFromServer=async()=>({exists:()=>true,data:()=>({name:'模拟甲',role:'owner',active:true})});
 function onAuthStateChanged(auth,cb){queueMicrotask(()=>cb(auth.currentUser));}
 function store(){return {read:()=>mock.read('order'),history:async()=>[],create:mock.write,save:mock.write};}
 function sharedCountStore(){return {read:()=>mock.read('head'),watch(next){mock.publish=next;return ()=>{};},
  start:mock.write,save:mock.write,amend:mock.write,finalize:mock.write,reopen:mock.write};}
 window.ccxPhone={session(){},finalized:mock.write};
`;
const probe='\nmock.state=()=>({rev:order?.revision,screen,gate:wakeGate(),verifying:!!wakeRead,dispatch:dispatchBlock(),day:verifiedDay()});';
const js=require('esbuild').buildSync({stdin:{contents:adapters+raw+probe,resolveDir:dir,sourcefile:'handoff-fixture.js'},
 bundle:true,format:'iife',write:false}).outputFiles[0].text;
const html=require(path.join(root,'tests/fixture-entry.cjs'))(js);
function init({opts,data}){
 const f=window.handoff={requests:[],writes:0,current:opts.stale?1:0,animations:[],openings:0,hold:opts.hold};
 if(!opts.late)localStorage.setItem('ccx:marks5:enabled','off');
 // Use the static fallback or a controlled playing event. No H.264 dependency.
 else if(opts.skip){
  const media=HTMLMediaElement.prototype;
  media.canPlayType=()=>'probably';
  Object.defineProperty(media,'src',{configurable:true,set(){/* keep the network idle */}});
  media.play=function(){this.dispatchEvent(new Event('playing'));return Promise.resolve();};
 }else HTMLMediaElement.prototype.canPlayType=()=>'';
 addEventListener('ccx-opening-done',()=>f.openings++);
 if(opts.localDraft){
  const {head,local}=data[0];
  head.stage='draft';head.draft.status='draft';delete head.draft.reviewedAt;
  head.body=JSON.stringify(head.draft);local.peerBase=head;
  local.draft=structuredClone(head.draft);local.draft.items['kr:21'].quantity='7';
 }
 if(!opts.blank)localStorage.setItem('ccx-ordering-draft-v1',JSON.stringify(data[0].local));
 f.write=()=>{f.writes++;throw Error('Unexpected write or push');};
 f.read=key=>new Promise((resolve,reject)=>{
  const initial=key==='order'&&!f.requests.some(r=>r.key===key);
  const record=structuredClone(data[initial&&opts.stale?0:f.current][key]);
  if(initial&&opts.bad==='date')record.date='2026-12-16';
  if(initial&&opts.bad==='snapshot')record.snapshot='{}';
  const req={key,reply(fail){
   req.done=true;
   if(fail)reject(Object.assign(Error('模拟读取失败'),{code:fail===true?'unknown':fail}));
   else resolve(record);
  }};
  f.requests.push(req);
  if(key==='head'&&!f.hold||key==='order'&&opts.fast)req.reply(false);
 });
 f.pending=key=>f.requests.filter(r=>!r.done&&r.key===key);
 f.publishNext=()=>{f.current=1;f.publish(structuredClone(data[1].head));};
 f.visible=visible=>{
  Object.defineProperties(document,{visibilityState:{value:visible?'visible':'hidden',configurable:true},
   hidden:{value:!visible,configurable:true}});
  document.dispatchEvent(new Event('visibilitychange'));
 };
 let previous=null;
 new MutationObserver(()=>{
  const panel=document.querySelector('#ccx-return-state');
  if(panel&&panel!==previous)f.animations.push(panel.dataset.wait);
  previous=panel;
 }).observe(document,{childList:true,subtree:true});
}
const tests=[];
function test(name,opts,run){tests.push({name,opts,run});}
async function exercise(browser,{opts,run}){
 const errors=[],ctx=await browser.newContext({viewport:{width:440,height:956},hasTouch:true,isMobile:true,
  timezoneId:'Asia/Seoul',serviceWorkers:'block',reducedMotion:opts.reduce?'reduce':'no-preference'});
 let release;
 const coverDone=new Promise(resolve=>{release=resolve;});
 try{
  const p=await ctx.newPage();p.setDefaultTimeout(4500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.clock.install({time:new Date(now)});
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url()),file=u.pathname;
   if(u.origin!=='https://ccx.invalid'){errors.push('Unexpected request '+u.origin);return r.abort();}
   if(file==='/ordering/')return r.fulfill({contentType:'text/html;charset=utf-8',body:html});
   if(file==='/ordering/firebase-config.json')return r.fulfill({headers:{Date:new Date(now).toUTCString()},
    json:{enabled:true,sharedCounts:true,firebase:{}}});
   if(file==='/redesign-preview/preview.bundle.js'){
    if(opts.late)await coverDone;
    return r.fulfill({contentType:'text/javascript;charset=utf-8',body:js});
   }
   if(file.endsWith('.js'))return r.fulfill({contentType:'text/javascript',body:''});
   if(/\.(?:json|png|css)$/.test(file))return r.fulfill({path:path.join(root,file)});
   return r.abort();
  });
  const day=opts.yesterday?'2026-12-16':'2026-12-17';
  await p.addInitScript(init,{opts,data:[fixture(day,1),fixture(day,2)]});
  await p.goto(entry,{waitUntil:'commit'});
  if(opts.late){
   if(opts.skip){
    await p.locator('#ccx-welcome.playing').waitFor();
    await p.touchscreen.tap(110,210);
   }
   await p.waitForFunction(()=>window.handoff?.openings===1);
   assert.equal(await p.locator('#ccx-welcome').count(),0);release();
  }
  await p.waitForLoadState('domcontentloaded');
  const panel=p.locator('#ccx-return-state');
  const wait=(key='order',n=1)=>p.waitForFunction(([k,n])=>handoff.pending(k).length===n,[key,n]);
  const reply=(key='order',failed=false,index=0)=>p.evaluate(([k,f,i])=>handoff.pending(k)[i].reply(f),[key,failed,index]);
  const shown=async(kind,label)=>{
   await panel.waitFor();assert.equal(await panel.count(),1);
   assert.equal(await panel.getAttribute('data-wait'),kind);assert.match(await panel.innerText(),label);
  };
  const safe=async()=>{
   assert.doesNotMatch(await p.locator('#app').innerText(),/重试提交|云端订单尚未打开/);
   assert.equal(await p.locator('[data-act=resume-order]:visible').count(),0);
   assert.equal(await p.locator('[data-act=copy]:enabled,[data-act=share]:enabled').count(),0);
  };
  const done=async(rev=1,tab='order')=>{
   await p.waitForFunction(r=>handoff.state().rev===r,rev);
   await panel.waitFor({state:'detached'});
   const s=await p.evaluate(()=>handoff.state());
   assert.equal(s.screen,tab);assert.equal(s.gate,'');
   if(tab==='order'){
    // Removing the overlay must never unlock yesterday's order after 03:00.
    const button=p.locator('[data-act=copy]').first();
    await button.waitFor();
    // The fixture's virtual 17 s jump advances the UI before the independent
    // HEAD response necessarily settles. Await the date, never the desired
    // copy state. The immediate safety check above and all final assertions stay.
    await p.waitForFunction(()=>!!handoff.state().day);
    // A WebKit virtual clock can briefly move backwards. The app must keep
    // the gate shut during that interval and repaint once the tick recovers.
    // Advance a bounded recovery window, not the expected button predicate.
    await p.clock.runFor(1000);
    const final=await p.evaluate(()=>({...handoff.state(),copy:!document.querySelector('[data-act=copy]').disabled}));
    assert.equal(final.day,'2026-12-17',JSON.stringify(final));
    assert.equal(final.verifying,false,JSON.stringify(final));
    assert.equal(final.gate,'',JSON.stringify(final));
    assert.equal(!final.dispatch,!opts.yesterday,JSON.stringify(final));
    assert.equal(final.copy,!opts.yesterday,JSON.stringify(final));
   }
  };
  const retry=async()=>{
   const button=p.getByRole('button',{name:/重新核对|重试核对|重新连接|重新读取/}).first();
   await button.waitFor();await button.tap();
  };
  await run({p,panel,wait,reply,shown,safe,done,retry});
  assert.equal(await p.evaluate(()=>handoff.writes),0);
  assert.deepEqual(errors,[]);
 }finally{release();await ctx.close();}
}
for(const [name,opts,kind] of [
 ['slow detail with reviewed cache',{},'a'],
 ['slow detail without cache',{blank:true},'a'],
 ['reduced motion with reviewed cache',{reduce:true},'text'],
 ['opening ended before app download, yesterday at 21:41',{late:true,yesterday:true},'a'],
 ['opening skipped before app download',{late:true,skip:true},'a']
]){
 test(name,opts,async({p,wait,reply,shown,safe,done})=>{
  await wait();await shown(kind,/读取.*明细/);await safe();
  assert.deepEqual(await p.evaluate(()=>handoff.animations),[kind]);
  await reply();await done();
  assert.equal(await p.evaluate(()=>handoff.requests.filter(r=>r.key==='order').length),1);
 });
}
test('immediate reply never paints a delayed wait',{fast:true},async({p,done})=>{
 await done();await p.clock.fastForward(500);assert.deepEqual(await p.evaluate(()=>handoff.animations),[]);
});
test('slow head changes to detail label without a second animation',{hold:true},async({p,wait,reply,shown,safe,done})=>{
 await wait('head');await shown('a',/核对/);await reply('head');await wait();
 await shown('a',/明细/);await safe();
 assert.deepEqual(await p.evaluate(()=>handoff.animations),['a']);
 await reply();await done();
});
test('detail failure, visible retry and restored copy',{},async({wait,reply,shown,safe,retry,done})=>{
 await wait();await shown('a',/读取.*明细/);await reply('order',true);
 await shown('text',/失败|重试|未能/);await retry();await wait();await safe();await reply();await done();
});
test('head 2 plus detail 1 stays blocked until verified retry',{stale:true},async({p,wait,reply,safe,retry,done})=>{
 await wait();await reply();await safe();
 assert.doesNotMatch(await p.locator('#app').innerText(),/3\s*봉/);
 await retry();await wait();await safe();await reply();await done(2);
});
for(const bad of ['date','snapshot']){
 test('same revision with invalid '+bad+' is rejected until retry',{bad},async({p,wait,reply,safe,retry,done})=>{
  await wait();await reply();await safe();
  assert.equal(await p.evaluate(()=>handoff.state().rev),undefined);
  await retry();await wait();await reply();await done();
 });
}
test('disconnected first read recovers the live subscription',{hold:true,blank:true},async({p,wait,reply,shown,done})=>{
 await wait('head');await shown('a',/核对/);
 await p.context().setOffline(true);await p.waitForFunction(()=>!navigator.onLine);
 await reply('head','unavailable');await shown('text',/离线|联网/);
 await p.context().setOffline(false);await wait('head');await reply('head');await wait();await reply();await done();
 await p.evaluate(()=>handoff.publishNext());await wait();await reply();await done(2);
});
// A return while signing in queues one independent head verification. A
// visible detail alone is not a signal that this second read has settled.
for(const order of ['head first','detail first','immediate','timeout']){
 test('return during first head read, then '+order,{hold:true},
  async({p,panel,wait,reply,shown,retry,safe,done})=>{
   await wait('head');await shown('a',/核对/);
   await p.evaluate(()=>handoff.visible(false));await panel.waitFor({state:'detached'});
   await p.evaluate(()=>handoff.visible(true));await shown('a',/核对/);
   if(order==='timeout'){
    await p.evaluate(()=>handoff.hold=false);
    await p.clock.fastForward(17000);await retry();
    await wait();await reply();await done();
    await reply('head',true);await done();return;
   }
   if(order==='immediate'){
    await p.clock.fastForward(500);
    await p.evaluate(()=>handoff.hold=false);
   }
   await reply('head');await wait();
   await p.waitForFunction(()=>handoff.requests.filter(r=>r.key==='head').length===2);
   if(order==='immediate'){
    await reply();
   }else{
    await wait('head');
    if(order==='detail first'){
     await reply();
     await p.waitForFunction(()=>handoff.state().rev===1);
     assert.ok(await p.evaluate(()=>handoff.state().gate));
     await safe();await reply('head');
    }else{
     await reply('head');
     await p.waitForFunction(()=>!handoff.state().verifying);
     await safe();await reply();
    }
   }
   await p.waitForFunction(()=>!handoff.state().verifying);
   await done();
   assert.deepEqual(await p.evaluate(()=>handoff.requests.map(r=>r.key).sort()),['head','head','order']);
  });
}
for(const fail of [false,true]){
 test('startup timeout, retry beats late '+(fail?'error':'head'),{hold:true},async({p,wait,reply,shown,retry,done})=>{
  await wait('head');await shown('a',/核对/);await p.clock.fastForward(17000);
  // The retry has a newer revision. Neither a failure nor a late success
  // for the initial read may relock copy or replace the selected revision.
  await p.evaluate(()=>handoff.current=1);
  await retry();await wait('head',2);await reply('head',false,1);await wait();await reply();await done(2);
  await reply('head',fail);await p.clock.fastForward(400);await done(2);
  assert.equal(await p.evaluate(()=>handoff.pending('order').length),0);
 });
 test('detail timeout, retry beats late '+(fail?'error':'detail'),{},async({p,wait,reply,shown,retry,done})=>{
  await wait();await shown('a',/明细/);await p.clock.fastForward(17000);
  await retry();await wait('order',2);await reply('order',false,1);await done();
  await reply('order',fail);await p.clock.fastForward(400);await done();
 });
}
for(const action of ['order tab','foreground','reduced motion']){
 test('same pending revision is read once after '+action,{},async({p,wait,reply,shown,done})=>{
  await wait();await shown('a',/明细/);
  if(action==='order tab')await p.locator('nav.tabs [data-tab=order]').tap();
  if(action==='foreground')await p.evaluate(()=>{dispatchEvent(new Event('blur'));dispatchEvent(new Event('focus'));});
  if(action==='reduced motion'){
   await p.emulateMedia({reducedMotion:'reduce'});
   await p.locator('#ccx-return-state[data-wait=text]').waitFor();
   await p.emulateMedia({reducedMotion:'no-preference'});
   await p.locator('#ccx-return-state[data-wait=a]').waitFor();
  }
  await p.clock.fastForward(500);
  assert.equal(await p.evaluate(()=>handoff.requests.filter(r=>r.key==='order').length),1);
  await reply();await done();
 });
}
test('offline draft stays local on reconnect and return',{hold:true,localDraft:true},async({p,wait,reply})=>{
 await wait('head');
 await p.context().setOffline(true);await p.waitForFunction(()=>!navigator.onLine);
 await reply('head','unavailable');await p.locator('[data-act=offline-retry]').waitFor();
 await p.context().setOffline(false);await p.waitForFunction(()=>navigator.onLine);
 await p.evaluate(()=>{handoff.visible(false);handoff.visible(true);});
 await p.clock.fastForward(20000);
 assert.equal(await p.evaluate(()=>handoff.requests.length),1);
 const flower=p.locator('[data-local-row] [data-act="local-change"][data-id="kr:21"]');
 assert.match(await flower.innerText(),/7/);
 await p.locator('#local-find').fill('꽃빵');
 const visible=p.locator('[data-local-row]:not([hidden])');
 assert.equal(await visible.count(),1);
 await p.locator('[data-act="local-defer"][data-id="kr:21"]').tap();
 await p.clock.fastForward(300);
 assert.match(await flower.innerText(),/待定/);
 assert.equal(await p.locator('#local-find').inputValue(),'꽃빵');
 assert.equal(await visible.count(),1);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('ccx-ordering-draft-v1')).draft.items['kr:21'].quantity),'7');
 assert.equal(await p.evaluate(()=>handoff.requests.length),1);
});
test('reopening from More joins pending details',{},async({p,wait,reply,shown,done})=>{
 await wait();await shown('a',/明细/);
 await p.locator('nav.tabs [data-tab=more]').tap();
 await p.getByRole('button',{name:'打开当前盘货',exact:true}).tap();
 await shown('a',/明细/);
 assert.deepEqual(await p.evaluate(()=>handoff.requests.map(r=>r.key)),['head','order']);
 await reply();await done();
});
test('do not pull More back into the order',{},async({p,wait,reply,shown,done})=>{
 await wait();await shown('a',/明细/);await p.locator('nav.tabs [data-tab=more]').tap();
 await p.waitForFunction(()=>handoff.state().screen==='more');await reply();await done(1,'more');
});
for(const choice of ['stay in More','reopen during read','reopen after failure']){
 test('More before initial head: '+choice,{hold:true},async({p,panel,wait,reply,shown,done})=>{
  const failed=choice==='reopen after failure',stay=choice==='stay in More';
  await wait('head');await shown('a',/核对/);
  if(failed){
   await reply('head',true);await shown('text',/失败|重试|未能/);
   await p.evaluate(()=>handoff.current=1);
  }
  await p.locator('nav.tabs [data-tab=more]').tap();
  await p.waitForFunction(()=>handoff.state().screen==='more');
  await panel.waitFor({state:'detached'});
  if(!stay){
   await p.getByRole('button',{name:'打开当前盘货',exact:true}).tap();
   await wait('head');
  }
  await reply('head');await wait();
  if(stay){
   assert.equal(await p.evaluate(()=>handoff.state().screen),'more');
   assert.equal(await panel.count(),0);
  }
  await reply();await done(failed?2:1,stay?'more':'order');
  assert.deepEqual(await p.evaluate(()=>handoff.requests.map(r=>r.key)),
   failed?['head','head','order']:['head','order']);
 });
}
for(const failure of [false,true]){
 test('new revision survives late '+(failure?'failure':'success'),{},async({p,wait,reply,done})=>{
  await wait();await p.evaluate(()=>handoff.publishNext());await wait('order',2);
  await reply('order',false,1);await done(2);
  await reply('order',failure);await p.clock.fastForward(400);await done(2);
 });
 test('old '+(failure?'failure':'success')+' cannot dismiss new wait',{},async({p,wait,reply,shown,done})=>{
  await wait();await shown('a',/明细/);await p.evaluate(()=>handoff.publishNext());await wait('order',2);
  await reply('order',failure);await p.clock.fastForward(400);
  await shown('a',/明细/);assert.equal(await p.evaluate(()=>handoff.state().rev),undefined);
  await reply();await done(2);
 });
}
(async()=>{
 const browser=await pw[engine].launch({headless:true});
 const report={engine,browserVersion:browser.version?.(),cases:[],errors:[],passed:0,failed:0};
 try{
  for(const t of tests){
   try{await exercise(browser,t);report.cases.push(t.name);report.passed++;}
   catch(e){report.errors.push({name:t.name,error:e.stack.slice(0,700)});report.failed++;}
  }
 }finally{await browser.close();}
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'animation-handoff-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));if(report.failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});

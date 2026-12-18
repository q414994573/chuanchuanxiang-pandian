'use strict';
// Real production boot and real login DOM. The account observer, member lookup
// and shared order are isolated, controllable promises. No real credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const dir=path.resolve(__dirname,'../redesign-preview');
const raw=fs.readFileSync(path.join(dir,'preview.js'),'utf8')
 .replace(/^import .* from '(?:firebase\/[^']+|\.\.\/cloud\/(?:shared-count|store)\.js)';\n/gm,'');
function adapters(){
 window.CountCore=require('../count-core.js');
 const probe=window.probe={lookups:[],reads:0,subscriptions:0};
 const initializeApp=()=>({}),getFirestore=()=>({}),getAuth=()=>({currentUser:null}),doc=(_,__,uid)=>uid;
 function onAuthStateChanged(auth,next){
  probe.subscriptions++;
  probe.emit=uid=>{auth.currentUser=uid?{uid}:null;void next(auth.currentUser);};
 }
 function getDocFromServer(uid){
  return new Promise((resolve,reject)=>probe.lookups.push((state='success')=>{
   if(state==='offline')reject(Object.assign(Error('network'),{code:'unavailable'}));
   else resolve({exists:()=>true,data:()=>({active:state!=='denied',name:uid,role:'editor'})});
  }));
 }
 function signInWithEmailAndPassword(){
  probe.signIns=(probe.signIns||0)+1;
  return new Promise(resolve=>{probe.finishSignIn=resolve;});
 }
 function store(){return {};}
 function sharedCountStore(db,uid,name,core,source){
  const id='count-test-auth',draft=core.create(source,'2026-12-18',id);
  draft.scope=['kr'];draft.seen={};draft.deferred={};draft.ackWrong={};
  const head={stage:'draft',localId:id,orderId:id,revision:1,date:draft.date,draft};
  return {read(){probe.reads++;return new Promise(resolve=>{probe.release=()=>resolve(head);});},watch(){return ()=>{};}};
 }
 window.ccxPhone={session(){}};
}
const probe='\nprobe.state=()=>({member:member?.name,checked:entryVerified(),block:updateBlocker(),screen});probe.toast=toast;';
const js=require('esbuild').buildSync({stdin:{contents:adapters.toString().slice('function adapters(){'.length,-1)+raw+probe,
 resolveDir:dir,sourcefile:'entry-fixture.js'},bundle:true,format:'iife',write:false}).outputFiles[0].text;
const html=require('./fixture-entry.cjs')(js);
const entry='https://ccx.invalid/ordering/';
const tests=[];
function test(title,run){tests.push({title,run});}
async function exercise(browser,{title,run}){
 const ctx=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 try{
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
  await page.clock.install({time:new Date('2026-12-18T12:00:00+09:00')});
  await ctx.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin!==new URL(entry).origin)return route.abort();
   if(u.href===entry)return route.fulfill({contentType:'text/html;charset=utf-8',body:html});
   if(u.pathname==='/ordering/firebase-config.json')return route.fulfill({json:{enabled:true,sharedCounts:true,firebase:{}}});
   if(u.pathname.endsWith('.js'))return route.fulfill({contentType:'text/javascript;charset=utf-8',body:u.pathname.endsWith('preview.bundle.js')?js:''});
   if(/\.(json|css)$/.test(u.pathname))return route.fulfill({path:path.join(dir,'..',u.pathname)});
   return route.abort();
  });
  await page.addInitScript(()=>{
   localStorage.setItem('ccx:marks5:enabled','off');
   window.loginPaints=[];
   new MutationObserver(records=>{
    for(const r of records)for(const n of r.addedNodes){
     if(n.querySelector?.('#login')||n.id==='login'||n.textContent?.includes('去登录'))loginPaints.push(n.nodeName);
    }
   }).observe(document,{childList:true,subtree:true});
  });
  await page.goto(entry);await page.waitForFunction(()=>window.probe?.emit);
  const waiting=async()=>{
   await page.clock.fastForward(500);
   assert.equal(await page.locator('nav.tabs:visible').count(),0);
   assert.equal(await page.locator('#login').count(),0);
   assert.match(await page.locator('#ccx-return-state').innerText(),/核对账号/);
   assert.equal(await page.evaluate(()=>probe.state().checked),false);
  };
  const auth=uid=>page.evaluate(uid=>probe.emit(uid),uid);
  const finish=async(i,expected)=>{
   await page.evaluate(i=>probe.lookups[i](),i);
   await page.waitForFunction(()=>!!probe.release);
   await page.clock.fastForward(500);
   assert.match(await page.locator('#ccx-return-state').innerText(),/核对最新订单/);
   assert.equal(await page.evaluate(()=>!probe.node||probe.node===document.querySelector('#ccx-return-state')),true);
   await page.evaluate(()=>probe.release());
   await page.waitForFunction(()=>probe.state().checked);
   assert.equal(await page.evaluate(()=>probe.state().member),expected);
   assert.equal(await page.evaluate(()=>probe.reads),1);
   assert.equal(await page.locator('#ccx-return-state').count(),0);
   assert.equal(await page.locator('nav.tabs:visible').count(),1);
   assert.deepEqual(await page.evaluate(()=>loginPaints),[]);
  };
  await run({page,auth,waiting,finish});
  assert.equal(await page.evaluate(()=>probe.subscriptions),1);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine,title);
 }finally{await ctx.close();}
}
test('restore and member verification do not flash a sign-in prompt',async({page,auth,waiting,finish})=>{
 await waiting();await auth('甲');await page.clock.fastForward(5000);await waiting();
 await page.evaluate(()=>probe.node=document.querySelector('#ccx-return-state'));
 await finish(0,'甲');
});
test('confirmed signed-out opens the original form directly',async({page,auth,waiting})=>{
 await waiting();await auth(null);await page.locator('#login input[type=password]').waitFor();
 assert.equal(await page.locator('#login input[name=account]:visible').count(),1);
 assert.match(await page.locator('#app').innerText(),/请登录/);
 assert.equal(await page.locator('#ccx-return-state').count(),0);
 assert.equal(await page.evaluate(()=>probe.lookups.length),0);
});
test('focus, typing and an outstanding login all block updates',async({page,auth})=>{
 await auth(null);
 const input=page.locator('#login input[name=account]');
 await input.focus();
 assert.match(await page.evaluate(()=>probe.state().block),/输入/);
 await input.fill('demo');await input.blur();
 assert.match(await page.evaluate(()=>probe.state().block),/账号输入/);
 await page.evaluate(()=>{
  const form=document.getElementById('login');
  for(let i=0;i<2;i++)form.dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  form.reset();
 });
 assert.equal(await page.evaluate(()=>probe.signIns),1);
 assert.match(await page.evaluate(()=>probe.state().block),/核对账号/);
 await page.evaluate(()=>probe.finishSignIn());
 await page.waitForFunction(()=>!probe.state().block);
});
test('switching away from a signed-in member removes the previous account surface',async({page,auth,waiting,finish})=>{
 await auth('模拟甲');await finish(0,'模拟甲');
 await page.locator('nav.tabs [data-tab=more]').tap();
 await page.locator('.more-account').waitFor();
 assert.match(await page.locator('#app').innerText(),/模拟甲/);
 await page.evaluate(()=>probe.toast('模拟甲的盘货'));
 await auth('模拟乙');await waiting();
 assert.doesNotMatch(await page.locator('body').innerText(),/模拟甲/);
 assert.equal(await page.evaluate(()=>probe.state().member),undefined);
 assert.equal(await page.locator('#rows,.more-account,#cloudList').count(),0);
});
test('delayed initial observer can recover after the startup timeout',async({page,auth,finish})=>{
 await page.clock.fastForward(17000);
 await page.getByRole('button',{name:'重新核对'}).waitFor();
 await auth('甲');await finish(0,'甲');
});
test('inactive member sees access information, no form or order',async({page,auth})=>{
 await auth('甲');await page.evaluate(()=>probe.lookups[0]('denied'));
 await page.locator('[data-act=logout]').waitFor();
 assert.match(await page.locator('#app').innerText(),/权限/);
 assert.equal(await page.evaluate(()=>probe.reads),0);
 assert.deepEqual(await page.evaluate(()=>loginPaints),[]);
});
test('new account ignores the previous delayed lookup',async({page,auth,finish})=>{
 await auth('甲');await auth('乙');await finish(1,'乙');
 await page.evaluate(()=>probe.lookups[0]());assert.equal(await page.evaluate(()=>probe.state().member),'乙');
 assert.equal(await page.evaluate(()=>probe.reads),1);
});
test('account timeout and retry ignore the first late response',async({page,auth,finish})=>{
 await auth('甲');await page.clock.fastForward(17000);
 assert.match(await page.evaluate(()=>probe.state().block),/账号/);
 await page.getByRole('button',{name:'重新核对'}).tap();
 assert.match(await page.evaluate(()=>probe.state().block),/账号/);
 await page.waitForFunction(()=>probe.lookups.length===2);await finish(1,'甲');
 await page.evaluate(()=>probe.lookups[0]('denied'));
 assert.equal(await page.evaluate(()=>probe.state().member),'甲');
});
test('offline during lookup recovers on reconnect without another listener',async({page,auth,finish})=>{
 await auth('甲');await page.context().setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
 await page.evaluate(()=>probe.lookups[0]('offline'));await page.getByRole('button',{name:'重新核对'}).waitFor();
 await page.context().setOffline(false);await page.waitForFunction(()=>probe.lookups.length===2);await finish(1,'甲');
});
(async()=>{
 const browser=await pw[engine].launch({headless:true});
 try{for(const t of tests)await exercise(browser,t);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

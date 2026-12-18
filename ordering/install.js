// Installation is available before authentication and does not request notification permission.
(() => {
  const button = document.getElementById('ccx-install');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    if (matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    installPrompt = event;
    window.ccxInstallAvailable = true;button.hidden = false;
  });
  button.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = null;
    window.ccxInstallAvailable = false;button.hidden = true;
    try { await prompt.prompt(); }
    catch { /* The browser can withdraw its installation prompt. */ }
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.ccxInstallAvailable = false;button.hidden = true;
  });
  if ('serviceWorker' in navigator) {
    const registration=navigator.serviceWorker.register('./phone-service.js').catch(()=>null);
    const page=document.querySelector('meta[name="ccx-version"]')?.content;
    if(page&&!location.pathname.endsWith('/rescue.html'))monitorReleases(registration,page);
  }
})();

// Ask once per installed site. A refusal or missing API never blocks startup.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone===true) {
 Promise.resolve().then(async()=>{
  if(!navigator.storage?.persist || localStorage.getItem('ccx-persistence-asked'))return;
  localStorage.setItem('ccx-persistence-asked','1');
  if(!await navigator.storage.persisted())await navigator.storage.persist();
 }).catch(()=>{});
}

// This controller never reads orders, subscribes for push, or chooses a script
// URL from network data. Only the page knows whether its current work is safe.
function monitorReleases(registration,current){
 'use strict';
 const sw=navigator.serviceWorker,opening=window.ccxOpeningState;
 const id=x=>typeof x==='string'&&/^[a-f0-9]{16}$/.test(x);
 if(!id(current))return;
 const state={current,latest:'',ready:'',checked:0,checking:false,applying:false,armed:false,
  summary:'',message:'',verified:false,notice:!!opening?.notice||new URL(location.href).searchParams.has('notice')};
 const handoff='ccx:release:reload',snooze='ccx:release:later';
 let guard,inspectView,reg,target,readyWorker,flight,timer,next=0,failures=0,revision=0;
 let interacted=false,attempted=false,activeAtStart=!!opening?.active;
 let later='',restore='',reloadFailed=false;
 try{
  later=localStorage.getItem(snooze)||'';
  const record=JSON.parse(sessionStorage.getItem(handoff)||'null');
  sessionStorage.removeItem(handoff);
  if(record&&Date.now()-record.at>=0&&Date.now()-record.at<90000){
   attempted=true;
   if(current!==record.target)reloadFailed=true;
   else if(['more','order','count'].includes(record.tab)&&!state.notice)restore=record.tab;
  }
 }catch{}
 function blocker(){
  if(document.hidden||navigator.onLine===false)return '请联网后回到页面再更新';
  if(!guard)return '正在核对本机状态，请稍候';
  try{const value=guard();if(typeof value==='string')return value;}catch{}
  return '暂时无法确认保存状态，请稍后再试';
 }
 const snapshot=()=>({...state,later:!!state.ready&&later===state.ready,restore,reloadFailed});
 function emit(){window.dispatchEvent(new Event('ccx-update-change'));}
 function clearReady(){readyWorker=null;state.ready='';}
 let armed=null;
 function cancel(){
  interacted=true;revision++;
  if(armed){
   armed=null;state.armed=state.applying=false;
   state.message='操作状态已变化，本次未刷新';emit();
  }
 }
 for(const type of ['pointerdown','touchstart','keydown','input','submit','wheel','click']){
  window.addEventListener(type,cancel,{capture:true,passive:true});
 }
 window.addEventListener('ccx-notice-open',()=>{
  cancel();state.notice=true;restore='';emit();
 });
 function after(ms,job){
  return new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('timeout')),ms);
   Promise.resolve(job).then(resolve,reject).finally(()=>clearTimeout(t));
  });
 }
 async function release(){
  const response=await fetch('./release.json',{cache:'no-store',credentials:'omit',
   referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!response.ok||response.redirected)throw Error('metadata');
  const meta=await response.json();
  if(!id(meta?.version)||!id(meta.build)||!(/^[a-f0-9]{64}$/.test(meta.entry))||
     typeof meta.summary!=='string'||meta.summary.length>200)throw Error('release');
  return meta;
 }
 const same=(a,b)=>!!a&&!!b&&a.version===b.version&&a.build===b.build&&a.entry===b.entry;
 async function ask(worker,data,confirm){
  if(!worker)throw Error('missing worker');
  const c=new MessageChannel();
  try{
   return await after(6000,new Promise((resolve,reject)=>{
    c.port1.onmessageerror=()=>reject(Error('message'));
    c.port1.onmessage=({data:reply})=>{
     if(confirm&&reply?.type==='ccx-confirm'){
      c.port1.postMessage({...reply,ok:reply.version===data.version&&confirm()});
     }else resolve(reply);
    };
    worker.postMessage(data,[c.port2]);
   }));
  }finally{c.port1.close();}
 }
 function installed(worker){
  return new Promise((resolve,reject)=>{
   function done(){
    if(worker.state==='installing')return;
    clearTimeout(t);worker.removeEventListener('statechange',done);resolve();
   }
   const t=setTimeout(()=>{worker.removeEventListener('statechange',done);reject(Error('install'));},27000);
   worker.addEventListener('statechange',done);done();
  });
 }
 function schedule(){
  clearTimeout(timer);
  if(document.hidden||navigator.onLine===false||!next)return;
  timer=setTimeout(()=>check(false),Math.max(0,next-Date.now()));
 }
 function retry(){
  next=Date.now()+Math.min(900000,30000*2**Math.min(5,failures++));
 }
 async function inspect(){
  const meta=await release();
  if(!same(meta,target))clearReady();
  target=meta;
  Object.assign(state,{verified:true,latest:meta.build,summary:meta.summary,checked:Date.now()});
  if(current===meta.build){
   clearReady();reloadFailed=false;
   state.message='已是最新版本';
   return;
  }
  reg=await after(5000,registration);
  if(!reg)throw Error('registration');
  // The browser may have already started installing while the film played.
  // Never trust a waiting intermediate version, even if its files are intact.
  let w=reg.waiting;
  if(w&&!reg.installing&&same(await ask(w,'ccx-shell-version').catch(()=>null),meta)){
   // Reuse this installation, but verify the stored bytes again below.
  }else{
   if(!reg.installing)await after(22000,reg.update());
   if(reg.installing)await installed(reg.installing);
   w=reg.waiting;
  }
  if(!w&&reg.active&&reg.active===sw.controller)w=reg.active;
  if(!w||reg.installing)throw Error('pending');
  const status=await ask(w,'ccx-shell-status');
  if(!status?.ok||!same(status,meta)||reg.installing||
    (w!==reg.waiting&&w!==sw.controller))throw Error('mismatch');
  readyWorker=w;state.ready=meta.build;
  state.message=reloadFailed?'上一次未切换成功，可重新尝试':'';
 }
 function check(manual=true){
  if(flight)return flight;
  if(state.applying||(!manual&&document.hidden))return;
  if(navigator.onLine===false){offline();return;}
  state.checking=true;state.message='';emit();
  const checkedBefore=state.checked;
  flight=inspect().then(()=>{
   failures=0;next=Date.now()+900000;
  }).catch(()=>{
   if(state.checked===checkedBefore)state.verified=false;
   clearReady();retry();
   state.message=state.verified?'新版尚未就绪，会自动重试':'暂未核实最新版，稍后重试';
  }).finally(()=>{
   if(navigator.onLine===false)state.verified=false;
   state.checking=false;flight=null;schedule();emit();prepare();
  });
  return flight;
 }
 function offline(){
  cancel();clearTimeout(timer);state.verified=false;
  state.message='暂未核实最新版，联网后再检查';emit();
 }
 function resume(){
  if(document.hidden||navigator.onLine===false)return;
  const now=Date.now();
  if(!next||now>=next||(!failures&&now-state.checked>=300000))check(false);
  else schedule();
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clearTimeout(timer);cancel();}else resume();
 });
 window.addEventListener('focus',resume);
 window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
 window.addEventListener('pagehide',()=>{cancel();clearTimeout(timer);});
 window.addEventListener('offline',offline);
 window.addEventListener('online',()=>{if(!state.verified||failures)check(false);else resume();});

 const reasons={windows:'另一个页面仍在使用，或暂时无法确认。请稍后再试',
  integrity:'新版校验未通过，请重新检查更新',changed:'发布版本已变化，请重新检查更新',
  busy:'正在处理更新，请稍候',cancelled:'操作状态已变化，本次未刷新'};
 async function apply(auto=false){
  if(state.applying||state.checking)return;
  const w=readyWorker,meta=target,serial=revision;
  const valid=()=>serial===revision&&(!auto||opening.active&&!opening.notice&&!opening.interacted)&&
   !blocker()&&state.verified&&target===meta&&readyWorker===w&&
   !reg.installing&&!window.ccxNoticeNavigation?.hasPending?.();
  const controlled=()=>reg.active===sw.controller&&w===reg.waiting&&w.state==='installed';
  const why=blocker();
  if(why||!w||!state.verified){
   if(!auto){state.message=why||'请先检查更新';emit();}
   return;
  }
  let reason='',reloading=false;
  state.applying=true;state.message='';emit();
  try{
   if(!auto&&!same(await release(),meta))throw Error('changed');
   if(!valid())throw Error('cancelled');
   if(w!==sw.controller){
    if(!controlled())throw Error('windows');
    const result=await ask(w,{type:'ccx-activate',version:meta.version},()=>valid()&&controlled());
    if(!result?.ok||result.type!=='ccx-result'||result.version!==meta.version)throw Error(result?.reason||'failed');
    // controllerchange may precede the worker reply. Do not reload on an
    // unsolicited controller change, and never wait indefinitely for one.
    for(let i=0;i<65&&valid()&&(w!==sw.controller||w.state!=='activated');i++)
     await new Promise(resolve=>setTimeout(resolve,40));
   }
   if(!valid()||w!==sw.controller||w.state!=='activated'||
      !same(await ask(w,'ccx-shell-version'),meta)||!valid()||w!==sw.controller)throw Error('cancelled');
   if(auto){
    // Reserve only this already verified transition. No reload occurs during
    // playback or at any point after the opening has yielded to the user.
    armed={meta,w,serial};state.armed=true;emit();
   }else{
    reload(meta);reloading=true;
   }
  }catch(error){
   reason=error.message;
   if(reason==='changed'||reason==='integrity'){clearReady();state.verified=false;retry();schedule();}
   state.message=blocker()||reasons[reason]||'本次未切换，请稍后重新检查';
  }finally{
   if(!reloading&&!armed){state.applying=false;emit();}
  }
 }
 function reload(meta){
  sessionStorage.setItem(handoff,JSON.stringify({target:meta.build,at:Date.now(),tab:inspectView?.()}));
  location.reload();
 }
 function prepare(){
  if(!activeAtStart||!opening.active||attempted||interacted||opening.interacted||opening.notice||
     state.notice||state.applying||state.checking||!state.ready||!state.verified||
     Date.now()-state.checked>7000||blocker())return;
  attempted=true;void apply(true);
 }
 window.addEventListener('ccx-opening-done',()=>{
  activeAtStart=false;
  const order=armed;armed=null;state.armed=false;
  if(!order)return;
  try{
   if(order.serial===revision&&!interacted&&!opening.notice&&!opening.interacted&&
      !state.notice&&!blocker()&&state.verified&&order.w===sw.controller&&
      order.w===reg.active&&!reg.installing&&!reg.waiting&&target===order.meta){
    reload(order.meta);return;
   }
  }catch{}
  state.applying=false;state.message='本次未切换，稍后可手动更新';emit();
 },{once:true});
 window.ccxUpdate={
  getState:snapshot,check:()=>check(true),apply:()=>apply(false),
  bind(fn,view){guard=fn;inspectView=view;prepare();},prepare,
  later(){if(!state.ready)return;later=state.ready;try{localStorage.setItem(snooze,later);}catch{}emit();},
  takeView(){const value=restore;restore='';return value;}
 };
 check(false);
}

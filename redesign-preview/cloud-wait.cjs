'use strict';
const {orbit,bowl}=require('./wait-art.cjs');
const visuals={
 a:'<div class="stamp logo"></div><canvas class="orbit" width="760" height="760"></canvas>',
 b:'<div class="aura"></div>'+['big','soft','hot'].map(c=>'<div class="cast '+c+'"><div class="stamp"></div></div>').join('')+'<div class="stamp logo"></div>',
 c:'<div class="wash"><div class="ripple"></div><div class="ripple"></div></div><div class="center-wash"></div><div class="raised"><div class="stamp logo"></div><div class="relief"></div></div>',
 d:''
};
const priority={a:1,d:2,c:3,b:4};
const labels={a:'正在核对最新订单',b:'正在提交整单',c:'正在核对订单更新',d:'正在整理订货统计'};

// Handles belong to individual requests. A stale read can only end its own
// visual. This module has no access to the order, push cleanup or auth state.
function create(win,doc){
 let node,current,frame,mode,pageHidden=false;
 const requests=new Set(),motion=win.matchMedia?.('(prefers-reduced-motion: reduce)');
 function remove(){
  if(frame)win.cancelAnimationFrame(frame);
  frame=0;node?.remove();node=current=mode=null;
 }
 function animate(which,art){
  let draw;
  if(which==='a'){
   const canvas=art.querySelector('canvas');
   draw=t=>orbit(canvas,t);
  }else if(which==='d')draw=bowl(art);
  else return;
  const start=win.performance.now(),duration=which==='a'?1800:2400;
  let previous=0;
  function tick(now){
   if(!art.isConnected)return;
   if(now-previous>=32){draw(((now-start)%duration)/duration);previous=now;}
   frame=win.requestAnimationFrame(tick);
  }
  draw(0);frame=win.requestAnimationFrame(tick);
 }
 function paint(){
  let top=null,stats=null;
  if(!pageHidden&&!doc.hidden&&!doc.querySelector('#ccx-welcome')){
   for(const job of requests){
    if(!job.ready||job.host&&(!job.host.open||job.host.isConnected===false))continue;
    if(job.kind==='d'&&job.host)stats=job;
    if(!top||priority[job.kind]>=priority[top.kind])top=job;
   }
  }
  if(!top){remove();return;}
  // A failed notice is no longer doing work. Restore the live report
  // indicator and keep its order retry inside the same modal top layer.
  const failedNotice=top.kind==='c'&&top.problem&&stats?top:null;
  if(failedNotice)top=stats;
  const offline=win.navigator?.onLine===false;
  const compact=top.problem||top.plain||top.slow||motion?.matches||offline;
  const next=compact?'text':top.kind;
  const target=top.host||(top.kind==='c'&&doc.querySelector('#ccx-order-stats[open],.ccx-trace[open]'))||doc.body;
  if(current!==top||mode!==next||node?.parentNode!==target){
   remove();current=top;mode=next;
   node=doc.createElement('div');
   node.id='ccx-return-state';node.dataset.wait=next;
   node.setAttribute('role','status');node.setAttribute('aria-live','polite');
   node.innerHTML=(compact?'':'<div class="plane glass"></div><div class="plane veil"></div><div class="wait-art" aria-hidden="true">'+visuals[next]+'</div>')+
    '<div class="caption"><span class="ccx-return-label"></span>'+(compact?'':'<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>')+'</div>'+
    '<div class="wait-retry" hidden><span></span><button type="button" hidden>重新核对</button></div>';
   target.appendChild(node);
   if(!compact)animate(next,node.querySelector('.wait-art'));
  }
  node.dataset.request=top.kind;
  const msg=top.kind==='b'&&(offline||top.slow)?'正在等待云端确认，请勿重复提交':top.label||labels[top.kind];
  const label=node.querySelector('.ccx-return-label');
  if(label.textContent!==msg)label.textContent=msg;
  node.classList.toggle('return-failed',!!top.problem);
  node.classList.toggle('report-retry',!!failedNotice);
  const failure=failedNotice||(top.problem?top:null);
  node.querySelector('.wait-retry').hidden=!failure;
  const error=node.querySelector('.wait-retry span');
  const reason=failedNotice?(failedNotice.label||'订单核对失败'):'';
  if(error.textContent!==reason)error.textContent=reason;
  const button=node.querySelector('button');
  button.hidden=!failure;button.onclick=failure?.retry||null;
 }
 function begin(kind,options={}){
  const job={kind,...options};
  const stop=()=>{
   if(!requests.delete(job))return;
   clearTimeout(job.delay);clearTimeout(job.limit);paint();
  };
  requests.add(job);
  if(job.ready)paint();
  else {
   job.delay=setTimeout(()=>{job.ready=true;paint();},300);
   if(job.host&&current?.kind==='c')paint();
  }
  if(kind==='b')job.limit=setTimeout(()=>{job.slow=true;paint();},16000);
  return {stop,update(changes){
   if(!requests.has(job))return;
   Object.assign(job,changes);paint();
  }};
 }
 function reset(){
  for(const job of requests){clearTimeout(job.delay);clearTimeout(job.limit);}
  requests.clear();remove();
 }
 motion?.addEventListener?.('change',paint);
 win.addEventListener('ccx-opening-done',paint);
 win.addEventListener('online',paint);
 win.addEventListener('offline',paint);
 win.addEventListener('pagehide',()=>{pageHidden=true;remove();});
 win.addEventListener('pageshow',()=>{pageHidden=false;paint();});
 doc.addEventListener('visibilitychange',paint);
 doc.addEventListener('close',paint,true);
 return {begin,reset};
}
module.exports={create};

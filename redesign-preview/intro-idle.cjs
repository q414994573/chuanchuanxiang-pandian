'use strict';
// Optional foreground-page maintenance. Never part of worker installation,
// recovery, or a login/ordering promise. A hidden page must not keep fetching.
module.exports=function warmIntro(hd,appIdle){
 try{
  if(!hd||window.ccxNoticeNavigation?.hasPending?.()||!window.caches||!window.crypto?.subtle||!window.AbortController||
    !window.URL?.createObjectURL||!document.createElement('video').canPlayType('video/mp4')||
    new URL(location.href).searchParams.has('notice')||location.pathname.endsWith('/rescue.html'))return;
  const connection=navigator.connection,motion=matchMedia('(prefers-reduced-motion: reduce)');
  const pause=connection?12000:20000;
  const lifetime=new AbortController(),options={signal:lifetime.signal,passive:true,capture:true};
  const ids=Object.keys(hd.manifest).sort((a,b)=>hd.manifest[a].size-hd.manifest[b].size);
  let alarm,idle,active,suspended=false,loaded=document.readyState==='complete',epoch=0;
  function stop(){
   epoch++;clearTimeout(alarm);
   if(idle!=null)window.cancelIdleCallback?.(idle);
   active?.abort();lifetime.abort();
  }
  function healthy(){
   return !suspended&&!document.hidden&&navigator.onLine!==false&&!motion.matches&&
    !connection?.saveData&&!['cellular','none'].includes(connection?.type)&&
    !['slow-2g','2g','3g'].includes(connection?.effectiveType)&&
    !(connection?.downlink>0&&connection.downlink<2)&&!(connection?.rtt>=600);
  }
  function eligible(){
   return healthy()&&localStorage.getItem('ccx:marks5:enabled')!=='off'&&
    !document.querySelector('#ccx-welcome,#ccx-start-help,#ccx-return-state,dialog[open],input:focus,textarea:focus,[contenteditable=true]:focus')&&appIdle();
  }
  function schedule(delay=pause){
   clearTimeout(alarm);
   const token=epoch;
   if(lifetime.signal.aborted||!loaded||!healthy())return;
   alarm=setTimeout(()=>{
    const run=()=>{idle=null;if(token===epoch)work(token).catch(stop);};
    if(window.requestIdleCallback)idle=window.requestIdleCallback(run);
    else run();
   },delay);
  }
  function interrupt(event){
   if(event?.type==='pagehide')suspended=true;
   if(event?.type==='pageshow')suspended=false;
   epoch++;active?.abort();
   if(idle!=null)window.cancelIdleCallback?.(idle);
   idle=null;
   schedule();
  }
  async function work(token){
   if(token!==epoch||localStorage.getItem('ccx:marks5:enabled')==='off')return;
   if(!eligible()||active)return schedule();
   const run=async lock=>{
    if(token!==epoch)return;
    if(!lock||!eligible())return schedule();
    const task=active=new AbortController(),signal=task.signal;
    const timeout=setTimeout(()=>task.abort(),15000);
    try{
     const cache=await caches.open(hd.cache);
     // Just look at the keys when all five are ready. Verify the selected
     // movie again at playback. No reads of draft or login storage.
     const keys=new Set((await cache.keys()).map(r=>r.url));
     for(const id of ids){
      if(signal.aborted)return;
      if(!eligible())return schedule();
      const ref=hd.path(id),key=hd.key(id),{sha,size}=hd.manifest[id];
      if(keys.has(new URL(ref,location.href).href)){
       if(localStorage.getItem(key)===sha)continue;
       let valid;
       try{valid=await hd.verify(id,await cache.match(ref));}catch{/* Replace unreadable bytes. */}
       if(signal.aborted)return;
       if(valid){localStorage.setItem(key,sha);continue;}
      }
      const storage=await navigator.storage?.estimate?.();
      if(storage&&storage.quota-storage.usage<size+16*1024*1024)return stop();
      if(signal.aborted)return;
      if(!eligible())return schedule();
      const r=await fetch(ref,{cache:'no-store',priority:'low',redirect:'error',signal,
       referrerPolicy:'no-referrer',credentials:'omit'});
      const bytes=await hd.verify(id,r);
      if(signal.aborted)return;
      if(!bytes){
       // A bad deployment of one movie must not starve the other four.
       ids.splice(ids.indexOf(id),1);
       if(token===epoch)schedule(4000);
       return;
      }
      if(!eligible())return schedule();
      await cache.put(ref,new Response(bytes,{headers:{'Content-Type':'video/mp4'}}));
      if(!signal.aborted)localStorage.setItem(key,sha);
      if(token===epoch)schedule(4000);
      return;
     }
     stop();
    }catch{
     // A user interaction schedules a fresh quiet period. Quota, transport
     // and digest failures may wait for another visit, without a retry loop.
     if(token===epoch)stop();
    }finally{clearTimeout(timeout);if(active===task)active=null;}
   };
   if(navigator.locks?.request)await navigator.locks.request('ccx-intro-hd',{ifAvailable:true},run);
   else await run(true);
  }
  window.addEventListener('load',()=>{loaded=true;schedule();},options);
  for(const type of ['pointerdown','keydown','input','wheel','touchstart','scroll','online','offline','pageshow','pagehide','storage']){
   window.addEventListener(type,interrupt,options);
  }
  document.addEventListener('visibilitychange',interrupt,options);
  motion.addEventListener?.('change',interrupt,options);
  connection?.addEventListener?.('change',interrupt,options);
  window.addEventListener('ccx-notice-open',stop,options);
  schedule();
 }catch{/* Unsupported or restricted environment. Keep on-demand playback. */}
};

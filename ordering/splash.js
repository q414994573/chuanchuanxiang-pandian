// Inline, before the app. Only isolated presentation preferences are read here.
(() => {
 'use strict';
 const welcome=document.getElementById('ccx-welcome');
 if(!welcome)return;
 const film=welcome.querySelector('video'),sound=welcome.querySelector('.sound'),skip=welcome.querySelector('.skip');
 const theme=document.querySelector('meta[name=theme-color]'),original=theme?.content;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let finished=false,leaving=false,playing=false,still=false,beginTimer,endTimer,exitTimer,stallTimer;
 const presses=new Map(),listeners=typeof AbortController==='function'?new AbortController():null;
 let pendingClick=false,lastTap,releaseTimer,soundVersion=0;
 const listen=(target,type,fn,capture=false)=>target.addEventListener?.(type,fn,{capture,signal:listeners?.signal});
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
 // A finger can still be down when a notice or the normal exit removes the film.
 const release=()=>{
  clearTimeout(releaseTimer);
  if(!finished||presses.size)return;
  if(pendingClick||lastTap)releaseTimer=setTimeout(()=>listeners?.abort(),400);
  else listeners?.abort();
 };
 const done=()=>{
  if(finished)return;
  finished=true;
  for(const timer of [beginTimer,endTimer,exitTimer,stallTimer])clearTimeout(timer);
  if(theme)theme.content=original;
  welcome.remove();
  if(film.hasAttribute('src')){
   film.muted=true;film.pause();film.removeAttribute('src');film.load();
  }
  release();
  window.dispatchEvent(new Event('ccx-opening-done'));
 };
 const leave=()=>{
  if(finished||leaving)return;
  leaving=true;
  clearTimeout(stallTimer);
  welcome.classList.add('leaving');
  if(theme)theme.content=original;
  exitTimer=setTimeout(done,490);
 };
 const fallback=()=>{
  if(finished||playing||leaving||still)return;
  still=true;
  clearTimeout(beginTimer);
  welcome.classList.add('still');
  film.muted=true;film.pause();
  // A late or undecodable clip must not delay login or restart after dismissal.
  if(film.hasAttribute('src')){film.removeAttribute('src');film.load();}
  exitTimer=setTimeout(done,380);
 };
 try{
  const nav=performance.getEntriesByType('navigation')[0];
  if(document.hidden||motion.matches||new URL(location.href).searchParams.has('notice')||
    /\/rescue\.html$/.test(location.pathname)||nav?.type==='back_forward'||nav?.type==='reload')return done();
  const seenKey='ccx:marks5:last';
  let last='';
  try{
   if(localStorage.getItem('ccx:marks5:enabled')==='off')return done();
   last=localStorage.getItem(seenKey);
  }catch{}
  const choices=[...'abcde'].filter(id=>id!==last);
  const id=choices[Math.floor(Math.random()*choices.length)];
  welcome.dataset.film=id;
  // The order bundle can finish loading after the film has already gone.
  window.ccxOpeningShown=true;
  if(theme)theme.content=getComputedStyle(welcome).getPropertyValue('--base').trim()||original;
  listen(document,'pointerdown',e=>{
   pendingClick=false;
   const tap=lastTap;lastTap=null;
   if(finished){
    presses.delete(e.pointerId);
    // Protect only the second tap of a quick double tap at the skip point.
    if(!tap||tap.type!==e.pointerType||e.timeStamp-tap.time>220||
       Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>18){release();return;}
    clearTimeout(releaseTimer);
   }
   const speaker=!finished&&sound.contains(e.target);
   presses.set(e.pointerId,speaker);
   if(!speaker)stop(e);
  },true);
  listen(document,'pointerup',e=>{
   const speaker=presses.get(e.pointerId);
   if(!presses.delete(e.pointerId)||speaker&&!finished)return;
   if(!finished&&(e.pointerType==='touch'||e.pointerType==='pen')){
    lastTap={type:e.pointerType,x:e.clientX,y:e.clientY,time:e.timeStamp};
   }
   pendingClick=true;stop(e);
   if(finished)release();else done();
  },true);
  listen(document,'pointercancel',e=>{presses.delete(e.pointerId);release();},true);
  listen(document,'click',e=>{
   // Some engines omit the synthetic mouse click. A later keyboard or
   // accessibility activation (detail 0) belongs to the uncovered page.
   if(pendingClick&&(e.detail||e.pointerType)){pendingClick=false;stop(e);release();return;}
   if(!finished&&!sound.contains(e.target)){stop(e);done();}
  },true);
  listen(document,'keydown',e=>{
   if(finished)return;
   if(e.key==='Tab'){
    stop(e);(document.activeElement===skip&&!sound.hidden?sound:skip).focus({preventScroll:true});
   }else if(e.key==='Escape'||(e.target!==sound&&(e.key==='Enter'||e.key===' '))){stop(e);done();}
  },true);
  sound.addEventListener('click',e=>{
   stop(e);
   if(finished||leaving||!playing)return;
   const version=++soundVersion;
   film.muted=!film.muted;
   const reflect=()=>{
    sound.setAttribute('aria-pressed',String(!film.muted));
    sound.setAttribute('aria-label',film.muted?'开启本次配乐':'关闭本次配乐');
   };
   reflect();
   if(!film.muted){
    const denied=()=>{if(!finished&&version===soundVersion){film.muted=true;reflect();}};
    try{film.play()?.catch(denied);}catch{denied();}
   }
  });
  listen(document,'visibilitychange',()=>{if(document.hidden)done();});
  listen(window,'pagehide',done);
  listen(window,'pageshow',e=>{if(e.persisted)done();});
  listen(window,'ccx-notice-open',done);
  listen(motion,'change',e=>{if(e.matches)done();});
  welcome.addEventListener('animationend',e=>{
   if(e.target===welcome||leaving&&e.target.classList.contains('film-field')&&!e.pseudoElement)done();
  });
  endTimer=setTimeout(done,4800);
  // Save-data mode uses a short, static brand mark. Restore order state independently.
  if(navigator.connection?.saveData||navigator.onLine===false||!/^(maybe|probably)$/.test(film.canPlayType('video/mp4')))return fallback();
  film.muted=true;film.playsInline=true;
  beginTimer=setTimeout(fallback,900);
  film.addEventListener('playing',()=>{
   clearTimeout(stallTimer);stallTimer=null;
   if(finished||leaving||still||playing)return;
   playing=true;
   clearTimeout(beginTimer);
   welcome.classList.add('playing');
   sound.hidden=false;
   try{localStorage.setItem(seenKey,id);}catch{}
  });
  // One uninterrupted stall has one deadline, even on repeated waiting events.
  const stalled=()=>{
   if(playing&&!finished&&!leaving&&!film.ended&&stallTimer==null)stallTimer=setTimeout(done,600);
  };
  film.addEventListener('waiting',stalled);
  film.addEventListener('pause',stalled);
  film.addEventListener('timeupdate',()=>{
   if(playing&&film.currentTime>=3.2)leave();
  });
  film.addEventListener('ended',leave,{once:true});
  film.addEventListener('error',()=>playing?done():fallback(),{once:true});
  film.src='./intro/'+id+'.mp4';
  film.play()?.catch(fallback);
 }catch{done();}
})();

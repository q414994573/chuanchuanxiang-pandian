// Inline, before the app. Only isolated presentation preferences are read here.
(() => {
 'use strict';
 const welcome=document.getElementById('ccx-welcome');
 if(!welcome)return;
 const film=welcome.querySelector('video'),sound=welcome.querySelector('.sound'),skip=welcome.querySelector('.skip');
 const theme=document.querySelector('meta[name=theme-color]'),original=theme?.content;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let finished=false,leaving=false,playing=false,still=false,beginTimer,endTimer,exitTimer,stallTimer;
 const activePresses=new Set();
 let eatClick=false;
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
 const done=()=>{
  if(finished)return;
  finished=true;
  for(const timer of [beginTimer,endTimer,exitTimer,stallTimer])clearTimeout(timer);
  if(theme)theme.content=original;
  welcome.remove();
  if(film.hasAttribute('src')){
   film.muted=true;film.pause();film.removeAttribute('src');film.load();
  }
  window.dispatchEvent(new Event('ccx-opening-done'));
 };
 const leave=()=>{
  if(finished||leaving)return;
  leaving=true;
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
  if(theme)theme.content=getComputedStyle(welcome).getPropertyValue('--base').trim()||original;
  // Capture the complete skip gesture. A press may outlive the overlay.
  document.addEventListener('pointerdown',e=>{
   if(!activePresses.size)eatClick=false;
   if(finished||sound.contains(e.target))return;
   activePresses.add(e.pointerId);stop(e);
  },true);
  document.addEventListener('pointerup',e=>{
   if(!activePresses.delete(e.pointerId))return;
   eatClick=true;stop(e);done();
  },true);
  document.addEventListener('pointercancel',e=>activePresses.delete(e.pointerId),true);
  document.addEventListener('click',e=>{
   if(eatClick||activePresses.size){eatClick=false;stop(e);return;}
   if(!finished&&!sound.contains(e.target)){stop(e);done();}
  },true);
  document.addEventListener('keydown',e=>{
   if(finished)return;
   if(e.key==='Tab'){
    stop(e);(document.activeElement===skip&&!sound.hidden?sound:skip).focus({preventScroll:true});
   }else if(e.key==='Escape'||(e.target!==sound&&(e.key==='Enter'||e.key===' '))){stop(e);done();}
  },true);
  sound.addEventListener('click',e=>{
   stop(e);
   if(finished||leaving||!playing)return;
   film.muted=!film.muted;
   const reflect=()=>{
    sound.setAttribute('aria-pressed',String(!film.muted));
    sound.setAttribute('aria-label',film.muted?'开启本次配乐':'关闭本次配乐');
   };
   reflect();
   if(!film.muted)film.play()?.catch(()=>{if(!finished){film.muted=true;reflect();}});
  });
  const background=()=>{if(document.hidden)done();};
  document.addEventListener('visibilitychange',background);
  window.addEventListener('pagehide',done,{once:true});
  window.addEventListener('pageshow',e=>{if(e.persisted)done();});
  window.addEventListener('ccx-notice-open',done,{once:true});
  motion.addEventListener?.('change',e=>{if(e.matches)done();});
  welcome.addEventListener('animationend',e=>{
   if(e.target===welcome||leaving&&e.target.classList.contains('film-field')&&!e.pseudoElement)done();
  });
  endTimer=setTimeout(done,4800);
  // Save-data mode uses a short, static brand mark. Restore order state independently.
  if(navigator.connection?.saveData||navigator.onLine===false||!/^(maybe|probably)$/.test(film.canPlayType('video/mp4')))return fallback();
  film.muted=true;film.playsInline=true;
  beginTimer=setTimeout(fallback,900);
  film.addEventListener('playing',()=>{
   clearTimeout(stallTimer);
   if(finished||leaving||still||playing)return;
   playing=true;
   clearTimeout(beginTimer);
   welcome.classList.add('playing');
   sound.hidden=false;
   try{localStorage.setItem(seenKey,id);}catch{}
  });
  film.addEventListener('waiting',()=>{
   if(playing&&!finished&&!leaving){clearTimeout(stallTimer);stallTimer=setTimeout(done,600);}
  });
  film.addEventListener('timeupdate',()=>{
   if(playing&&film.currentTime>=3.2)leave();
  });
  film.addEventListener('ended',leave,{once:true});
  film.addEventListener('error',()=>playing?done():fallback(),{once:true});
  film.src='./intro/'+id+'.mp4';
  film.play()?.catch(fallback);
 }catch{done();}
})();

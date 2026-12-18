// Inline, before the app. Only isolated presentation preferences are read here.
(() => {
 'use strict';
 // The preference belongs to the artwork, independent of media rendition,
 // release and account. A browser's temporary autoplay policy is never saved.
 const audio=window.ccxOpeningAudio={
  titles:{a:'一笔生香',b:'炉火初燃',c:'锦扇开屏',d:'鲜味入碗',e:'万点流金'},
  enabled(id){
   try{return localStorage.getItem('ccx:marks5:sound:'+id)!=='off';}catch{return true;}
  },
  set(id,on){
   if(!Object.hasOwn(this.titles,id))return false;
   try{localStorage.setItem('ccx:marks5:sound:'+id,on?'on':'off');return true;}catch{return false;}
  }
 };
 // install.js loads later. Remember early gestures and notices even when the
 // opening has already ended by the time the app or the updater is available.
 const opening=window.ccxOpeningState={active:false,interacted:false,notice:false};
 const welcome=document.getElementById('ccx-welcome');
 if(!welcome)return;
 const film=welcome.querySelector('video'),sound=welcome.querySelector('.sound'),skip=welcome.querySelector('.skip');
 // HD uses the existing optional movie cache. Never point the decoder at
 // a remote HD URL. A hint is not evidence that the browser kept the file.
 const hdManifest={"a":{"sha":"c38c5902180cee028792187426bdc182e24619566ae655177014ea08c8056974","size":1156508},"b":{"sha":"032c2e39f2541e888122460ea06b6e8234d24a64638e8c1210b44d62e7128f2b","size":723587},"c":{"sha":"a6e110ec2cfc35fa5b579b75f601c2a80961ccb620a7058438ac46441a612346","size":1886354},"d":{"sha":"807d4af259441a44e44bd15e163cc5351925dc22b440210c7b44996f969f737c","size":878251},"e":{"sha":"2c00fc8b76e5ada9812ed39e66335afc2ebbca09a66b6d5c6f9143c378f02c3b","size":1920114}};
 const hd={
  manifest:hdManifest,cache:'ccx-intro-media-v1',
  path:id=>'./intro/hd/'+id+'.mp4',key:id=>'ccx:marks5:hd:'+id,
  async verify(id,r){
   const {size,sha}=hdManifest[id];
   if(!r||r.status!==200||r.redirected||!/^video\/mp4(?:\s*;|$)/i.test(r.headers.get('content-type')||'')||
      Number(r.headers.get('content-length'))>size)return;
   const bytes=await r.arrayBuffer();
   if(bytes.byteLength!==size)return;
   const digest=await crypto.subtle.digest('SHA-256',bytes);
   if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')===sha)return bytes;
  }
 };
 let objectURL='',readTimer;
 function freeMovie(){
  clearTimeout(readTimer);
  if(objectURL){URL.revokeObjectURL(objectURL);objectURL='';}
 }
 const theme=document.querySelector('meta[name=theme-color]'),original=theme?.content;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let finished=false,leaving=false,playing=false,still=false,beginTimer,endTimer,exitTimer,stallTimer;
 const presses=new Map(),listeners=typeof AbortController==='function'?new AbortController():null;
 let pendingClick=false,lastTap,releaseTimer,soundVersion=0;
 const listen=(target,type,fn,capture=false)=>target.addEventListener?.(type,fn,{capture,signal:listeners?.signal});
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
 // A finger can still be down when the normal exit removes the film.
 const release=()=>{
  clearTimeout(releaseTimer);
  if(!finished||presses.size)return;
  if(pendingClick||lastTap)releaseTimer=setTimeout(()=>listeners?.abort(),400);
  else listeners?.abort();
 };
 const done=()=>{
  if(finished)return;
  finished=true;opening.active=false;
  for(const timer of [beginTimer,endTimer,exitTimer,stallTimer])clearTimeout(timer);
  if(theme)theme.content=original;
  welcome.remove();
  film.muted=true;
  if(film.hasAttribute('src')){
   film.pause();film.removeAttribute('src');film.load();
  }
  freeMovie();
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
  freeMovie();
  exitTimer=setTimeout(done,380);
 };
 try{
  const nav=performance.getEntriesByType('navigation')[0];
  // Capture notice entry before navigation removes its query parameter.
  opening.notice=new URL(location.href).searchParams.has('notice');
  if(/\/rescue\.html$/.test(location.pathname))return done();
  window.ccxIntroHD=hd;
  if(document.hidden||motion.matches||nav?.type==='back_forward'||nav?.type==='reload')return done();
  const seenKey='ccx:marks5:last';
  let last='';
  try{
   if(localStorage.getItem('ccx:marks5:enabled')==='off')return done();
   last=localStorage.getItem(seenKey);
  }catch{}
  const choices=[...'abcde'].filter(id=>id!==last);
  const id=choices[Math.floor(Math.random()*choices.length)];
  welcome.dataset.film=id;
  let requested=audio.enabled(id),saved=true;
  const reflect=()=>{
   const note=!saved?'本次有效':requested&&film.muted?'点按开声':'';
   sound.setAttribute('aria-pressed',String(!film.muted));
   sound.setAttribute('aria-label',(film.muted?'开启':'关闭')+'《'+audio.titles[id]+'》配乐'+(note?'，'+note:''));
   sound.setAttribute('data-note',note);
  };
  // The order bundle can finish loading after the film has already gone.
  window.ccxOpeningShown=true;opening.active=true;
  if(theme)theme.content=getComputedStyle(welcome).getPropertyValue('--base').trim()||original;
  listen(document,'pointerdown',e=>{
   if(!finished)opening.interacted=true;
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
   if(!finished&&!sound.contains(e.target)){opening.interacted=true;stop(e);done();}
  },true);
  listen(document,'keydown',e=>{
   if(finished)return;
   opening.interacted=true;
   if(e.key==='Tab'){
    stop(e);(document.activeElement===skip&&!sound.hidden?sound:skip).focus({preventScroll:true});
   }else if(e.key==='Escape'||(e.target!==sound&&(e.key==='Enter'||e.key===' '))){stop(e);done();}
  },true);
  sound.addEventListener('click',e=>{
   opening.interacted=true;stop(e);
   if(finished||leaving||!playing)return;
   const version=++soundVersion;
   requested=film.muted;
   film.muted=!requested;
   saved=audio.set(id,requested);
   reflect();
   if(requested){
    const denied=()=>{
     if(finished||leaving||version!==soundVersion)return;
     film.muted=true;reflect();
     if(film.paused&&!film.ended)try{film.play()?.catch(()=>{});}catch{}
    };
    // Stay within the tap gesture, including on iPhone.
    try{film.play()?.catch(denied);}catch{denied();}
   }
  });
  listen(document,'visibilitychange',()=>{if(document.hidden)done();});
  listen(window,'pagehide',done);
  listen(window,'pageshow',e=>{if(e.persisted)done();});
  // Order verification can proceed beneath this single opening. Neither a
  // first nor a subsequent notice changes its source or its deadlines.
  listen(window,'ccx-notice-open',()=>{opening.notice=true;});
  listen(motion,'change',e=>{if(e.matches)done();});
  welcome.addEventListener('animationend',e=>{
   if(e.target===welcome||leaving&&e.target.classList.contains('film-field')&&!e.pseudoElement)done();
  });
  endTimer=setTimeout(done,4800);
  // Save-data mode uses a short, static brand mark. Restore order state independently.
  if(navigator.connection?.saveData||navigator.onLine===false||!/^(maybe|probably)$/.test(film.canPlayType('video/mp4')))return fallback();
  film.defaultMuted=film.muted=!requested;film.playsInline=true;
  beginTimer=setTimeout(fallback,900);
  film.addEventListener('playing',()=>{
   clearTimeout(stallTimer);stallTimer=null;
   if(finished||leaving||still||playing)return;
   playing=true;
   clearTimeout(beginTimer);
   welcome.classList.add('playing');
   reflect();sound.hidden=false;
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
  // One source per attempt. Neither a slow cache hit nor an obsolete play()
  // rejection may replace an already started clip or revive a dismissed one.
  let attempt=0,retiring=false;
  // WebKit may deliver both error and play() rejection for the same source.
  // Finish dispatching both before trying the lightweight clip exactly once.
  const retry=()=>{
   if(retiring||finished||still||leaving)return;
   retiring=true;freeMovie();
   readTimer=setTimeout(()=>{retiring=false;play();},0);
  };
  const play=bytes=>{
   if(finished||still||leaving||playing)return;
   const current=++attempt;
   const failed=()=>{
    if(attempt!==current||finished||leaving||still||playing)return;
    if(bytes)retry();
    else fallback();
   };
   try{
    if(bytes)objectURL=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));
    film.src=objectURL||'./intro/'+id+'.mp4';
    const rejected=error=>{
     if(attempt!==current||finished||leaving||still||playing||retiring)return;
     // A policy refusal is not a broken movie. Keep this source and the
     // original start deadline. A tap on the speaker can enable audio.
     if(error?.name!=='NotAllowedError')return failed();
     if(film.muted)return fallback();
     film.defaultMuted=film.muted=true;
     try{film.play()?.catch(rejected);}catch(next){rejected(next);}
    };
    try{film.play()?.catch(rejected);}catch(error){rejected(error);}
   }catch{failed();}
  };
  film.addEventListener('error',()=>{
   if(playing)return done();
   if(retiring)return;
   if(!objectURL)return fallback();
   retry();
  });
  let ready=false;
  try{ready=localStorage.getItem(hd.key(id))===hdManifest[id].sha&&!!window.caches&&!!URL.createObjectURL;}catch{}
  if(!ready)return play();
  readTimer=setTimeout(()=>play(),250);
  Promise.resolve().then(async()=>{
   return hd.verify(id,await caches.match(hd.path(id),{cacheName:hd.cache}));
  }).catch(()=>{}).then(bytes=>{
   // A listed but unreadable cache entry must not keep its ready hint.
   if(!bytes)try{
    if(localStorage.getItem(hd.key(id))===hdManifest[id].sha)localStorage.removeItem(hd.key(id));
   }catch{}
   clearTimeout(readTimer);
   if(!attempt)play(bytes);
  });
 }catch{done();}
})();

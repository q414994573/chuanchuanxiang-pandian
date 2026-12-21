'use strict';

// Only take a downward pull that *started* at the top. Let the native
// scroller own the whole gesture when browsing older messages.
function bindSwipe(dialog,{win,pause,resume,dismiss,closing}){
 const list=dialog.querySelector('.thread-scroll');
 const receipts=dialog.querySelector('.thread-receipts');
 let drag,animation,blockClick=false;
 const busy=()=>!!drag?.moving||!!animation;
 function reset(){
  const current=drag;
  drag=null;
  if(animation){
   animation.onfinish=null;
   animation.cancel();
   animation=null;
  }
  if(current?.moving){
   current.sheet.style.removeProperty('transform');
   resume();
  }
 }
 function start(e){
  if(animation||closing?.())return;
  if(e.touches.length!==1){reset();return;}
  blockClick=false;
  const panel=!receipts.hidden;
  const t=e.touches[0];
  // The receipt shield covers the header and message list. Preserve their
  // existing pull zones without passing any taps on to the buttons below.
  const shaded=panel&&e.target.classList?.contains('thread-shade');
  const fromList=shaded?t.clientY>=list.getBoundingClientRect().top:list.contains(e.target);
  if(!shaded&&!e.target.closest('header')&&!fromList&&!(panel&&receipts.contains(e.target)))return;
  if(fromList&&list.scrollTop>0)return;
  drag={id:t.identifier,x:t.clientX,y:t.clientY,at:e.timeStamp,fromList,
   sheet:panel?receipts:dialog,moving:false};
 }
 function move(e){
  if(!drag||animation)return;
  const t=e.touches[0];
  if(e.touches.length!==1||t.identifier!==drag.id||!e.cancelable){reset();return;}
  const dy=t.clientY-drag.y,dx=Math.abs(t.clientX-drag.x);
  if(!drag.moving){
   if(Math.max(Math.abs(dy),dx)<5)return;
   if(dy<dx*1.2||dy<=0||(drag.fromList&&list.scrollTop>0)){reset();return;}
   drag.moving=true;
   blockClick=true;
   pause();
   // Restoring the opening animation after a cancelled pull would replay it.
   if(drag.sheet===dialog)dialog.classList.add('thread-dragged');
  }
  e.preventDefault();
  // A finger reversing direction sends several moves before touchend.
  // Follow its current position, but keep the peak for the release decision.
  drag.peak=Math.max(drag.peak||0,dy);
  drag.sheet.style.transform='translateY('+Math.max(0,dy)+'px)';
 }
 function end(e){
  if(!drag||animation)return;
  if(!drag.moving){reset();return;}
  if(e.cancelable)e.preventDefault();
  const current=drag,{sheet,peak}=current;
  const touch=e.changedTouches[0];
  const dy=touch?touch.clientY-current.y:0;
  const enough=dy>=Math.min(96,sheet.clientHeight*.28)||
   (dy>=52&&dy/(e.timeStamp-current.at||1)>.55);
  const close=touch?.identifier===current.id&&!e.touches.length&&enough&&
   dy>Math.abs(touch.clientX-current.x)&&dy>=peak-30;
  function finish(){
   if(drag!==current)return;
   reset();
   if(close)dismiss();
  }
  if(!sheet.animate||win.matchMedia?.('(prefers-reduced-motion: reduce)').matches){finish();return;}
  animation=sheet.animate([{transform:sheet.style.transform},{transform:close?'translateY(100%)':'translateY(0)'}],
   {duration:close?175:155,easing:'cubic-bezier(.2,.75,.3,1)',fill:'forwards'});
  animation.onfinish=finish;
 }
 dialog.addEventListener('touchstart',start,{passive:true});
 dialog.addEventListener('touchmove',move,{passive:false});
 dialog.addEventListener('touchend',end,{passive:false});
 dialog.addEventListener('touchcancel',reset,{passive:true});
 // A pulled message may also be a link. Keep native taps and keyboard clicks.
 dialog.addEventListener('pointerdown',()=>{blockClick=false;},{passive:true});
 dialog.addEventListener('click',e=>{
  if(busy()||blockClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 return {busy,reset};
}
module.exports=bindSwipe;

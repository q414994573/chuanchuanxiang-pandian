'use strict';

// On a native dialog a backdrop event targets the dialog itself. Empty padding
// *inside* its bounds belongs to the dialog, not to the backdrop.
function beyond(el,event){
 const r=el.getBoundingClientRect();
 return event.clientX<r.left||event.clientX>=r.right||event.clientY<r.top||event.clientY>=r.bottom;
}

// hit(event) returns the top panel for an outside hit, null for anything else.
// Only consume a click, never remove a layer on pointerdown/up: a later native
// click must still land on the shield rather than on an exposed order button.
function bindOutside(root,hit,action){
 let press=null;
 const down=e=>{
  if(e.isPrimary===false){cancel();return;}
  const panel=hit(e);
  press=panel?{panel,id:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp,ok:e.button===0}:null;
 };
 function cancel(){if(press)press.ok=false;}
 function track(e){
  if(!press)return;
  if(e.pointerId!==press.id||Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)cancel();
 }
 function up(e){
  track(e);
  if(press)press.released=press.ok&&hit(e)===press.panel;
 }
 function click(e){
  const start=press;press=null;
  const panel=hit(e);
  if(!panel&&(!start||!e.detail))return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if(panel&&start?.released&&start.ok&&start.panel===panel&&e.timeStamp-start.at<800)action(panel,e);
 }
 const events={pointerdown:down,pointermove:track,pointerup:up,pointercancel:cancel,contextmenu:cancel,click};
 for(const [name,listener] of Object.entries(events))root.addEventListener(name,listener,true);
 return ()=>{
  press=null;
  for(const [name,listener] of Object.entries(events))root.removeEventListener?.(name,listener,true);
 };
}
// The history dialog lives in the ordering shell and may outlive a page
// repaint. Closing the detail leaves the notice and the pending order intact.
function bindNotice(dialog){
 return bindOutside(dialog,e=>dialog.open&&e.target===dialog&&beyond(dialog,e)?dialog:null,
  el=>el.close());
}
function openHelp(doc){
 const help=doc.querySelector('.action-help[open]');
 return help&&!doc.querySelector('dialog[open]')?help:null;
}
function bindHelp(doc){
 return bindOutside(doc,e=>{
  const help=openHelp(doc);
  if(!help)return null;
  // The fixed backdrop is a pseudo-element on details itself.
  return e.target!==help&&help.contains(e.target)?null:help;
 },help=>{help.open=false;});
}
module.exports={bindOutside,beyond,bindNotice,bindHelp,openHelp};

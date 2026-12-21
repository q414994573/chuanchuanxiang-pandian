'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const bindSwipe=require('../redesign-preview/thread-swipe.cjs');

function setup(reduced=false){
 const handlers={},events=[],list={scrollTop:0,contains:el=>el===list,closest:()=>null};
 const panel={hidden:true},header={closest:sel=>sel==='header'?header:null};
 let animation;
 const dialog={
  clientHeight:600,classList:{add(){}},style:{removeProperty(k){delete this[k];}},
  querySelector:sel=>sel==='.thread-scroll'?list:panel,
  addEventListener:(name,handler)=>{handlers[name]=handler;},
  animate:()=>animation={cancel(){this.cancelled=true;}}
 };
 const swipe=bindSwipe(dialog,{win:{matchMedia:()=>({matches:reduced})},
  pause:()=>events.push('pause'),resume:()=>events.push('resume'),dismiss:()=>events.push('close')});
 function send(type,y=0,timeStamp=0,target=header,count=1){
  const point={identifier:1,clientX:0,clientY:y};
  const event={target,cancelable:true,timeStamp,detail:1,changedTouches:[point],
   touches:type==='touchend'?[]:Array(count).fill(point),
   preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};
  handlers[type](event);
  return event;
 }
 return {dialog,list,panel,send,events,swipe,animation:()=>animation};
}
test('drag and snap-back pause reading, suppress a synthetic product click, then restore taps',()=>{
 const {send,swipe,events,animation,list,dialog}=setup();
 send('touchstart',0,0,list);
 assert.ok(send('touchmove',35,120,list).prevented);
 send('touchend',35,190,list);
 assert.equal(swipe.busy(),true);
 assert.deepEqual(events,['pause']);
 animation().onfinish();
 assert.equal(swipe.busy(),false);
 assert.equal(dialog.style.transform,undefined);
 assert.deepEqual(events,['pause','resume']);
 assert.ok(send('click').stopped);
 send('pointerdown');
 assert.ok(!send('click').stopped);
});
test('a sheet refresh during dismissal cannot close the refreshed view from a stale animation',()=>{
 const {send,swipe,events,animation}=setup();
 send('touchstart');send('touchmove',130,200);send('touchend',130,250);
 const finish=animation().onfinish;
 swipe.reset();
 assert.ok(animation().cancelled);
 finish();
 assert.deepEqual(events,['pause','resume']);
});
test('a second finger and a native scroll never turn into a dismissal',()=>{
 const {send,events,list,swipe}=setup(true);
 send('touchstart');send('touchmove',90,150);send('touchstart',90,160,list,2);
 send('touchend',160,200);
 assert.ok(!swipe.busy());
 send('touchstart',0,0,list);
 assert.ok(!send('touchmove',-20,50,list).prevented);
 assert.ok(!send('touchmove',150,280,list).prevented);
 send('touchend',150,310,list);
 assert.deepEqual(events,['pause','resume']);
});
test('reduced motion respects a deliberate flick, a slow short pull and a reversal',()=>{
 for(const [move,end,ms,close] of [[65,65,90,true],[65,65,400,false],[180,110,200,false],[150,150,500,true]]){
  const {send,events,animation,swipe}=setup(true);
  send('touchstart');send('touchmove',move,ms/2);send('touchend',end,ms);
  assert.equal(events.includes('close'),close);
  assert.equal(swipe.busy(),false);
  assert.equal(animation(),undefined);
 }
});
test('a deliberate reversal across multiple moves springs back even above the close threshold',()=>{
 for(const [last,close] of [[110,false],[169,false],[170,true],[200,true]]){
  const {send,events,animation,dialog,swipe}=setup();
  send('touchstart');
  for(const [i,y] of [40,130,200,180,last].entries()){
   send('touchmove',y,50*(i+1));
   assert.equal(dialog.style.transform,'translateY('+y+'px)');
  }
  send('touchend',last,300);
  animation().onfinish();
  assert.deepEqual(events,close?['pause','resume','close']:['pause','resume']);
  assert.equal(swipe.busy(),false);
  assert.equal(dialog.style.transform,undefined);
 }
});
test('a receipt shield keeps the header pull and respects the scroll position of the covered history',()=>{
 for(const [top,y,closes] of [[60,25,true],[60,150,false],[0,150,true]]){
  const {dialog,panel,list,send,events}=setup(true);
  const shield={classList:{contains:kind=>kind==='thread-shade'}};
  list.getBoundingClientRect=()=>({top:80});
  list.scrollTop=top;
  Object.assign(panel,{hidden:false,clientHeight:210,style:{removeProperty(k){delete this[k];}}});
  send('touchstart',y,0,shield);
  assert.equal(!!send('touchmove',y+110,170,shield).prevented,closes);
  assert.equal(dialog.style.transform,undefined);
  if(closes)assert.equal(panel.style.transform,'translateY(110px)');
  send('touchend',y+110,200,shield);
  assert.deepEqual(events,closes?['pause','resume','close']:[]);
  assert.equal(panel.style.transform,undefined);
 }
});

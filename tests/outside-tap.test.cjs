'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bindOutside,bindNotice,beyond}=require('../redesign-preview/outside-tap.cjs');

function fixture(){
 const listeners=new Map(),closed=[];
 const root={
  open:true,close(){this.open=false;},
  getBoundingClientRect(){return {left:10,right:350,top:340,bottom:780};},
  addEventListener(name,fn,capture){assert.equal(capture,true);listeners.set(name,fn);},
  removeEventListener(name,fn,capture){assert.equal(capture,true);assert.equal(listeners.get(name),fn);listeners.delete(name);}
 };
 const bg={},body={},first={},second={};let top=first;
 function send(type,values={}){
  const e={target:bg,clientX:12,clientY:75,timeStamp:100,pointerId:1,button:0,detail:1,
   preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...values};
  listeners.get(type)?.(e);
  return !!(e.prevented&&e.stopped);
 }
 const attach=()=>bindOutside(root,e=>e.target===bg?top:null,panel=>closed.push(panel));
 return {root,closed,bg,body,first,second,attach,send,change:()=>{top=second;}};
}
test('outside taps consume exactly one click and require a fresh press after each close',()=>{
 const f=fixture(),off=f.attach();
 f.send('pointerdown');f.send('pointerup');
 assert.deepEqual(f.closed,[]);
 assert.equal(f.send('click'),true);f.change();
 assert.equal(f.send('click'),true);
 assert.deepEqual(f.closed,[f.first]);
 f.send('pointerdown');f.send('pointerup');
 assert.equal(f.send('click'),true);
 assert.deepEqual(f.closed,[f.first,f.second]);
 off();f.send('pointerdown');f.send('pointerup');
 assert.equal(f.send('click'),false);assert.equal(f.closed.length,2);
});
for(const [name,interrupt] of Object.entries({
 'movement even if returned to origin':f=>f.send('pointermove',{clientY:125}),
 'cancelled gesture':f=>f.send('pointercancel'),
 'context menu':f=>f.send('contextmenu'),
 'second finger':f=>f.send('pointerdown',{pointerId:2,isPrimary:false}),
 'different top panel':f=>f.change()
}))test('outside does not dismiss after '+name,()=>{
 const f=fixture();f.attach();f.send('pointerdown');interrupt(f);f.send('pointerup');
 assert.equal(f.send('click'),true);assert.deepEqual(f.closed,[]);
});
for(const [name,start,end,click] of [
 ['press inside, release outside',{inside:true},{},{}],
 ['left shield on release',{},{inside:true},{}],
 ['other pointer',{},{pointerId:4},{}],
 ['right mouse button',{button:2},{},{}],
 ['long press',{},{},{timeStamp:1200}],
 ['release on an underlying control',{},{},{inside:true}],
 ['scroll without intermediate move',{},{clientY:93},{}]
])test('consume without dismissing or activating another control on '+name,()=>{
 const f=fixture();f.attach();
 const event=v=>v.inside?{target:f.body}:v;
 f.send('pointerdown',event(start));f.send('pointerup',event(end));
 assert.equal(f.send('click',event(click)),true);assert.deepEqual(f.closed,[]);
});
test('inside tap and ordinary keyboard activation keep their default actions',()=>{
 const f=fixture();f.attach();const inside={target:f.body};
 f.send('pointerdown',inside);f.send('pointerup',inside);assert.equal(f.send('click',inside),false);
 assert.equal(f.send('click',{...inside,detail:0}),false);
 assert.deepEqual(f.closed,[]);
});
test('a native backdrop is distinct from the padding on the same target',()=>{
 const f=fixture();bindNotice(f.root);
 for(const [x,y,external] of [[11,341,false],[10,340,false],[349,779,false],[350,421,true],[9,400,true],[45,339,true],[45,780,true]]){
  f.root.open=true;
  const e={target:f.root,clientX:x,clientY:y};
  assert.equal(beyond(f.root,e),external);f.send('pointerdown',e);f.send('pointerup',e);
  assert.equal(f.send('click',e),external);assert.equal(f.root.open,!external);
 }
});

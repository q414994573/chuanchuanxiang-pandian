'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {verifiedDay,MAX_ROLLBACK}=require('../redesign-preview/clock-window.cjs');
const ms=Date.parse('2026-12-17T08:45:00+09:00'),wall=ms,tick=2150;
const anchor={ms,wall,tick,epoch:4,slack:1000};
const read=(a,delta,wallDelta,shift=0,epoch=4)=>verifiedDay(a,epoch,tick+delta,wall+wallDelta,shift);
for(const delta of [-1,-2,-6,-18,-24,-100,-500,-1000]){
 for(const wd of [-1000,-24,0,24,1000]){
  test('bounded clock rollback at '+delta+' wall '+wd,()=>{
   assert.equal(read(anchor,delta,wd),'2026-12-17');
   assert.equal(read(anchor,delta,wd,10800000),'2026-12-17');
  });
 }
}
for(const delta of [-1,-24,-1000])for(const shift of [0,10800000]){
 const boundary=Date.parse('2026-12-17T00:00:00+09:00')+shift;
 for(const offset of [-2001,-2000,-1000,-999,-1,0,1,999,1000,1001,2000]){
  const a={...anchor,ms:boundary+offset};
  test('rollback cannot cross KST boundary '+shift+' '+offset+' '+delta,()=>{
   const actual=read(a,delta,delta,shift);
   const expect=offset< -2000?'2026-12-16':offset>=1000?'2026-12-17':'';
   assert.equal(actual,expect);
   if(actual==='2026-12-16')assert.ok(a.ms+a.slack+MAX_ROLLBACK<boundary);
  });
 }
}
for(const [delta,wd] of [[-1001,0],[-24,-1001],[-24,1001],[-24,NaN],[-24,Infinity],[21600001,0],[NaN,0]]){
 test('reject invalid rollback or age '+delta+' '+wd,()=>assert.equal(read(anchor,delta,wd),''));
}
test('preserve existing positive time and epoch rules',()=>{
 assert.equal(read(anchor,0,0),'2026-12-17');
 assert.equal(read(anchor,21600000,21600000),'2026-12-17');
 assert.equal(read(anchor,100,100,0,5),'');
 assert.equal(read(null,0,0),'');
 const a={...anchor,ms:Date.parse('2026-12-17T02:59:59.500+09:00')};
 assert.equal(read(a,0,0,10800000),'');
 assert.equal(read(a,500,500,10800000),'2026-12-17');
});

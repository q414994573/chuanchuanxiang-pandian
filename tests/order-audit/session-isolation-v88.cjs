'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./fixture.cjs'),days=require('./business-days.cjs');
const turn=()=>new Promise(r=>setImmediate(r));
async function setup(role){const c=client(role),h=c.h;h.ctx.location.href='https://example.test/ordering/';h.ctx.location.search='';h.ctx.apiReads=[];h.ctx.performance={now:()=>1000};
 h.run('('+days.toString()+')();remote=mon;bizDay=mon.order.date');await h.run('openSharedSession(sessionEpoch)');await turn();return c;}
for(const role of ['owner','editor']){
 test(role+' closing a session during detail fetch cannot reinstall the former authenticated order',async()=>{
  const {h,copies}=await setup(role);h.run('api.read=()=>new Promise(r=>globalThis.done=r)');const p=h.run('openOrder(mon.order.id,true)');
  h.run('sessionEpoch++;user=member=order=peerApi=peerLatest=null;done(mon.order)');await p;assert.equal(h.run('order'),null);await assert.rejects(h.run("supplierExport('drinks')"));assert.deepEqual(copies,[]);
 });
 test(role+' late history from a former session cannot repaint the new account history',async()=>{
  const {h}=await setup(role);h.run('api.history=()=>new Promise(r=>globalThis.done=r)');const p=h.run('openOrder(mon.order.id,true)');
  await turn();h.run("sessionEpoch++;history=[{marker:'new account'}];done([{marker:'old account'}])");await p;assert.equal(h.run('JSON.stringify(history)'),'[{"marker":"new account"}]');
 });
 test(role+' previously prepared supplier text cannot be delivered in a second login of the same account',async()=>{
  const {h,copies}=await setup(role);h.run("supplierPreview('drinks');sessionEpoch++");await assert.rejects(h.run('deliverPrepared(false)'));assert.deepEqual(copies,[]);
 });
 test(role+' switching users while the OS share sheet is open cannot trigger a fallback clipboard write',async()=>{
  const {h,copies}=await setup(role);let reject;h.ctx.navigator.share=()=>new Promise((_,r)=>reject=r);
  const p=h.run("supplierExport('drinks',true)");h.run("sessionEpoch++;user={uid:'another-test-user'};member=null;order=null");reject(Error('dismissed by OS'));await assert.rejects(p);assert.deepEqual(copies,[]);
 });
 test(role+' an old clock success arriving after login changes cannot establish a new session date',async()=>{
  const {h}=await setup(role);h.run('fetch=()=>new Promise(r=>globalThis.done=r)');const p=h.run('syncShopClock(true)');
  h.run("sessionEpoch++;clockAnchor=null;done({ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 03:00:00 GMT':'0'}})");await p;assert.equal(h.run('clockAnchor'),null);
 });
 test(role+' local unsaved amendment stays private to its author when a second account opens the same order',async()=>{
  const {h,journal}=await setup(role);h.run("setAmendment('other:20','7','박스')");assert.ok(journal.size);
  h.run("globalThis.originalUser=user;user={uid:'other-test-uid'};loadAmendment(order)");assert.equal(h.run('amendmentEntries().length'),0);
  h.run("user=originalUser;loadAmendment(order)");assert.equal(h.run("amendmentEntries()[0][1].raw"),'7');
 });
}

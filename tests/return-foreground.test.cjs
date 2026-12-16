'use strict';
// Exercise the editor and the foreground lifecycle together with synthetic
// orders. No clock calls or clipboard writes outside the fixture.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const days=require('./order-audit/business-days.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function session(role){
 const {h,copies}=client(role);
 h.ctx.apiReads=[];h.ctx.location.href='https://example.test/ordering/';
 h.ctx.performance={now:()=>100};h.document.visibilityState='visible';
 h.run('('+days.toString()+')("16","17");remote=mon;bizDay=mon.order.date');
 await h.run('openSharedSession(sessionEpoch)');await settle();
 h.run(`releaseLocked=false;globalThis.began=0;globalThis.waiting=[];
  peerApi.read=()=>{began++;return new Promise(resolve=>waiting.push(resolve))};
  syncShopClock=async()=>bizDay;globalThis.notes=[];
  noticeCleanupSignal=kind=>{if(kind==='enter')notes.push(peerLatest.mutationId)};
  globalThis.prior=C.clone(mon.head);prior.revision--;prior.mutationId='draft-16';prior.stage='draft';prior.draft.status='draft';
 `);
 return {h,copies};
}
for(const role of ['owner','editor']){
 test(role+' old foreground draft meets a new final while returning; one bounded verification',async()=>{
  const {h,copies}=await session(role);
  h.run("peerLatest=peerBase=prior;draft=C.clone(prior.draft);order=null;screen='count';focusAway=true;foregroundFocus()");
  assert.equal(h.run('began'),1);
  assert.ok(h.run('finalizeBlock()'));
  h.run('arrival(mon.head);waiting.shift()(prior)');
  await settle();
  assert.equal(h.run('began'),2);assert.equal(h.run('notes.length'),0);
  await assert.rejects(h.run("supplierExport('drinks')"));
  h.run('waiting.shift()(mon.head)');await settle();
  assert.equal(h.run('notes.length'),1);
  assert.equal(h.run('notes[0]'),h.run('mon.head.mutationId'));
  await h.run("supplierExport('drinks')");
  assert.equal(copies.length,1);assert.match(copies[0],/코카콜라 5박스/);
 });
 test(role+' twice stale does not spin or clear a notification, retry recovers',async()=>{
  const {h,copies}=await session(role);
  h.run('focusAway=true;foregroundFocus();waiting.shift()(prior)');await settle();
  h.run('waiting.shift()(prior)');await settle();
  assert.equal(h.run('began'),2);assert.equal(h.run('notes.length'),0);
  await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
  h.run('recheckOnReturn();waiting.shift()(mon.head)');await settle();
  assert.equal(h.run('notes.length'),1);assert.equal(h.run('wakeGate()'),'');
 });
 test(role+' losing focus while editing never consumes a new version or resets the journal',async()=>{
  const {h,copies}=await session(role);
  h.run("setAmendment('other:20','9','박스');focusAway=true;foregroundFocus()");
  assert.equal(h.run("amendmentEntries()[0][1].raw"),'9');
  assert.equal(h.run("began"),0);assert.equal(h.run('notes.length'),0);
  await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
 });
 test(role+' plain focus is not a new foreground visit and a late signed-out response grants nothing',async()=>{
  const {h}=await session(role);
  h.run('foregroundFocus()');assert.equal(h.run('began'),0);
  h.run('focusAway=true;foregroundFocus();sessionEpoch++;waiting.shift()(mon.head)');await settle();
  assert.equal(h.run('notes.length'),0);
 });
}

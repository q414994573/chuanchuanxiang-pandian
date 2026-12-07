'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
function entry(role,url='https://example.test/ordering/'){
 const {h,copies}=client(role);function navigate(path){const u=new URL(path,url);h.ctx.location.href=u.href;h.ctx.location.search=u.search;}
 navigate(url);h.window.history.replaceState=(_,__,path)=>navigate(path);h.ctx.apiReads=[];
 h.run(`draft=order=peerBase=peerLatest=peerSavedBase=null;peerViewing=true;sample=false;demoRole=null;screen='count';peerFlight=null;peerRestoreFlight=null;
 cloudConflict=cloudPending=localSaveFailed=localConflict=localBlocked=false;lastLocalRaw=null;
 function example(day,n){
  const d=Core().create(source,'2026-12-'+day,'count-entry-'+day);d.scope=['drinks'];d.seen={};
  for(const p of d.catalog.filter(p=>Core().inScope(d,p))){if(p.id==='other:20')Core().edit(d,p.id,'quantity',String(n));Core().finish(d,p.id,p.id!=='other:20');d.seen[p.id]=true;}
  d.status='reviewed';const data=C.submission(d,Core(),source),mutationId='approved-'+day;
  return {head:{localId:d.id,orderId:d.id,stage:'finalized',date:d.date,revision:n,mutationId,draft:d},order:{...data,id:d.id,orderStage:'finalized',updatedByName:'测试',revision:1,mutationId}};
 }
 globalThis.sun=example('06',2);globalThis.mon=example('07',5);globalThis.remote=sun;
 api={read:async(id)=>{apiReads.push(id);return C.clone([sun,mon].find(x=>x.order.id===id).order);},history:async()=>[]};
 globalThis.sharedCountStore=()=>({read:async()=>C.clone(remote.head),watch:cb=>{globalThis.arrival=cb;return ()=>{}},amend(){}});
 `);return {h,copies};
}
const settle=()=>new Promise(r=>setImmediate(r));
for(const role of ['owner','editor']){
 test(role+' fixed entry remains fixed from Sunday through Monday; copied quantities follow the shared head',async()=>{
  const {h,copies}=entry(role);await h.run('openSharedSession(sessionEpoch)');await settle();assert.equal(h.run('order.date'),'2026-12-06');
  assert.equal(h.ctx.location.search,'');await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/12\/6.*\n코카콜라 2박스$/);
  h.run("remote=mon;arrival(C.clone(mon.head))");await settle();
  assert.equal(h.ctx.location.search,'');assert.equal(h.run('order.date'),'2026-12-07');await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/12\/7.*\n코카콜라 5박스$/);
  const fresh=entry(role,h.ctx.location.href);fresh.h.run('remote=mon');await fresh.h.run('openSharedSession(sessionEpoch)');await settle();assert.equal(fresh.h.run('order.date'),'2026-12-07');
 });
 test(role+' an explicit Sunday link stays on Sunday when Monday is current; one tap returns to the fixed entry',async()=>{
  const {h}=entry(role,'https://example.test/ordering/?order=count-entry-06');h.run('remote=mon');await h.run('openSharedSession(sessionEpoch)');await settle();
  assert.equal(h.run('order.date'),'2026-12-06');assert.equal(h.ctx.location.search,'?order=count-entry-06');
  assert.deepEqual(h.ctx.apiReads,['count-entry-06']);assert.match(h.run('pinnedStatusHtml()'),/历史订单.*12-06.*当前共同单.*12-07/);
  await h.run('peerOpenCurrent()');await settle();assert.equal(h.run('order.date'),'2026-12-07');assert.equal(h.ctx.location.search,'');
 });
 test(role+' a Sunday-specific link that was current on opening does not silently change into a Monday order',async()=>{
  const {h}=entry(role,'https://example.test/ordering/?order=count-entry-06');await h.run('openSharedSession(sessionEpoch)');await settle();h.run("remote=mon;arrival(C.clone(mon.head))");await settle();
  assert.equal(h.ctx.location.search,'?order=count-entry-06');assert.equal(h.run('order.date'),'2026-12-06');assert.match(h.run('pinnedStatusHtml()'),/当前共同单.*12-07/);
 });
 test(role+' Monday draft replaces Sunday on the fixed entry and cannot be shared until Monday is finalized',async()=>{
  const {h}=entry(role);await h.run('openSharedSession(sessionEpoch)');await settle();
  h.run("globalThis.draftMon=C.clone(mon.head);draftMon.stage='draft';draftMon.revision=4;draftMon.draft.status='draft';arrival(draftMon)");await settle();
  assert.equal(h.run('order'),null);assert.equal(h.run('draft.date'),'2026-12-07');await assert.rejects(h.run("supplierExport('drinks')"),/定稿/);
  h.run("remote=mon;arrival(C.clone(mon.head))");await settle();assert.equal(h.run('order.date'),'2026-12-07');assert.equal(h.ctx.location.search,'');
 });
}
for(const role of ['owner','editor']){
 test(role+' waking the home screen waits for Monday, including a slow read and repeated resume events',async()=>{
  const {h,copies}=entry(role);await h.run('openSharedSession(sessionEpoch)');await settle();
  h.run("globalThis.nread=0;peerApi.read=()=>{nread++;return new Promise(r=>globalThis.replyHead=r);};wakeNeeded=true;");
  const w=h.run('recheckOnReturn()');h.run('wakeNeeded=true;recheckOnReturn()');assert.equal(h.run('nread'),1);
  await assert.rejects(h.run("supplierExport('drinks')"),/正在核对/);assert.equal(copies.length,0);
  h.run('replyHead(mon.head)');await w;await settle();assert.equal(h.run('order.date'),'2026-12-07');await h.run("supplierExport('drinks')");assert.equal(copies.at(-1),'12/7 천천향 주문\n코카콜라 5박스');assert.equal(h.run('nread'),1);
 });
 test(role+' failed foreground check protects live copy until retry, offline cache stays explicitly labeled',async()=>{
  const {h,copies}=entry(role);await h.run('openSharedSession(sessionEpoch)');await settle();
  await h.run("peerApi.read=async()=>{throw Error('unavailable');};wakeNeeded=true;recheckOnReturn()");
  await assert.rejects(h.run("supplierExport('drinks')"),/未能核对/);assert.equal(copies.length,0);
  h.ctx.navigator.onLine=false;assert.match(h.run('finalizedSupplierNote()'),/离线/);
  h.ctx.navigator.onLine=true;await h.run("peerApi.read=async()=>mon.head;recheckOnReturn()");await settle();
  await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/12\/7/);assert.equal(h.run('wakeGate()'),'');
 });
 test(role+' deliberately pinned old order is unaffected by home resume checks',async()=>{
  const {h}=entry(role,'https://example.test/ordering/?order=count-entry-06');h.run('remote=mon');await h.run('openSharedSession(sessionEpoch)');await settle();
  await h.run("peerApi.read=()=>{throw Error('unexpected fetch for historical link');};wakeNeeded=true;recheckOnReturn()");
  assert.equal(h.run('wakeGate()'),'');assert.equal(h.run('order.date'),'2026-12-06');
 });
}

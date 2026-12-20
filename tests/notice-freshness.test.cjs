'use strict';
// Existing foreground page, push arrives before the realtime listener.
// Real UI routing + live-session adapter and checkout guards, all fake transports.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {client}=require('./order-audit/fixture.cjs'),days=require('./order-audit/business-days.cjs');
const settle=()=>new Promise(r=>setImmediate(r));
async function open(role){
 const {h,copies}=client(role);
 h.ctx.location.href='https://example.test/ordering/';h.ctx.apiReads=[];h.ctx.performance={now:()=>100};
 h.run('('+days.toString()+')("14","15");remote=mon;bizDay=mon.order.date;');
 h.run(`
 const elm=()=>({addEventListener(){},hidden:true,textContent:'',style:{},dataset:{},classList:{add(){},toggle(){},remove(){}}});
 const see=elm(),dismissButton=elm(),label=elm(),content=elm();
 const hint={...elm(),querySelector:()=>label,querySelectorAll:()=>[see,dismissButton]};
 const dialog={...elm(),open:false,showModal(){this.open=true},close(){this.open=false},querySelector:()=>content};
 const get=document.getElementById;
 document.getElementById=id=>id==='notice-hint'?hint:id==='notice-detail'?dialog:get(id);
 navigator.serviceWorker={addEventListener(n,cb){globalThis.receive=tag=>cb({data:{type:'ccx-order-notice',tag}})}};
 // Keep this fixture inside the eight-hour window, relative to its own
 // verified shop clock. The VM has no dialog-capable thread renderer and
 // continues to exercise the original read-only fallback.
 mon.order.updatedBy='colleague';
 mon.order.updatedAt=Date.parse(bizDay+'T02:30:00Z');
 const first=C.clone(mon.order);
 const change=()=>{
  const next=C.clone(mon);
  next.order.updatedAt=Date.parse(bizDay+'T02:57:00Z');
  next.order.quantities['other:20']=7000;
  next.order.revision++;next.head.revision++;
  next.head.mutationId=next.order.mutationId='second';
  next.head.draft.items['other:20'].quantity='7';
  next.order.snapshot=JSON.stringify(next.head.draft);
  mon=remote=next;
  api.readRevision=async(id,m)=>C.clone(m==='second'?next.order:first);
  api.previousRevision=async()=>C.clone(first);
  api.history=async()=>[next.order,first].map(r=>C.clone(r));
 };
 `);
 h.run(fs.readFileSync(require.resolve('../ordering/notice-navigation.js'),'utf8'));
 await h.run('openSharedSession(sessionEpoch)');await settle();
 assert.match(h.run("blockText('drinks')"),/5박스/);
 return {h,copies};
}
for(const [raw,id] of [['approved-15','approved-15'],['amend-second','second']]){
 test('verified notification anchors exact group message '+raw+' without changing the latest supplier text',async()=>{
  const {h,copies}=await open('editor');
  h.run("releaseLocked=false;const shown=[];orderThread.open=(view,mid)=>{shown.push([view,mid]);return true;};change();receive('count-entry-15/"+raw+"')");
  await settle();await settle();
  assert.deepEqual(JSON.parse(h.run('JSON.stringify(shown)')),[['thread',id]]);
  assert.equal(h.run('window.ccxNoticeNavigation.hasPending()'),false);
  assert.equal(h.run('hint.hidden'),true);
  assert.equal(h.run('order.revision'),2);
  await h.run("supplierExport('drinks')");assert.match(copies[0],/7박스/);
 });
}
test('a legacy tag relies on its own saved time, never the latest revision time',async()=>{
 const {h}=await open('editor');
 h.run("releaseLocked=false;const shown=[];orderThread.open=(view,mid)=>{shown.push(mid);return true;};first.updatedAt=Date.parse(bizDay+'T03:00:00Z')-8*3600000;change();receive('count-entry-15/approved-15')");
 await settle();await settle();
 assert.equal(h.run('hint.dataset.noticeState'),'expired');
 assert.equal(h.run('shown.length'),0);
 assert.equal(h.run('window.ccxNoticeNavigation.hasPending()'),false);
 h.run("receive('count-entry-15/amend-second')");
 await settle();await settle();
 assert.deepEqual([...h.run('shown')],['second']);
 assert.equal(h.run('order.revision'),2);
});
for(const role of ['owner','editor']){
 for(const tag of ['approved-15','amend-second'])for(const preview of [false,true]){
  test(role+' push before listener / '+tag+' / '+(preview?'old preview':'order'),async()=>{
   const {h,copies}=await open(role);
   if(preview)h.run("supplierPreview('drinks')");
   h.run("change();receive('count-entry-15/"+tag+"')");
   await settle();
   assert.equal(h.run('dialog.open'),false);
   assert.equal(h.run('order.revision'),2);
   assert.equal(h.run('screen'),'order');
   assert.equal(h.run('preparedExport'),null);
   assert.match(h.run('label.textContent'),/已打开/);
   h.run('see.onclick()');await settle();
   assert.match(h.run('content.textContent'),tag==='approved-15'?/历史定稿记录/:/改单记录/);
   h.run('if(dialog.open)dialog.close()');
   if(preview)await assert.rejects(h.run('deliverPrepared(false)'));
   await h.run("supplierExport('drinks')");
   assert.equal(copies.length,1);
   assert.ok(copies.every(s=>s.includes('7박스')),'older quantity copied after a notification: '+JSON.stringify(copies));
   h.run('arrival(C.clone(mon.head))');await settle();
   await h.run("supplierExport('drinks')");
   assert.match(copies.at(-1),/7박스/);
  });
 }
 test(role+' delayed share rejection after backgrounding skips clipboard fallback',async()=>{
  const {h,copies}=await open(role);
  h.run("navigator.share=async()=>await new Promise((_,r)=>globalThis.rejectShare=r)");
  const pending=h.run("supplierExport('drinks',true)");
  h.run("document.visibilityState='hidden';wakeNeeded=true;change();rejectShare(Error('share unavailable'))");
  await pending.catch(()=>{});
  assert.deepEqual(copies,[]);
 });
}

test('offline tap, failed lookup and explicit retry do not release old text',async()=>{
 const {h,copies}=await open('editor');
 h.run("change();const oldRead=peerApi.read;navigator.onLine=false;receive('count-entry-15/amend-second')");
 await settle();assert.equal(h.run("see.textContent"),'重试');
 await assert.rejects(h.run("supplierExport('drinks')"));
 h.run("navigator.onLine=true;peerApi.read=async()=>{throw Error('network')};see.onclick()");
 await settle();
 await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
 h.run("peerApi.read=oldRead;see.onclick()");await settle();
 assert.equal(h.run('order.revision'),2);await h.run("supplierExport('drinks')");
 assert.match(copies[0],/7박스/);
});
test('busy tap does not steal an input or release old text after dismissing',async()=>{
 const {h,copies}=await open('owner');
 h.run("change();keypad=true;editId='other:20';editRaw='1.';receive('count-entry-15/amend-second')");
 await settle();assert.equal(h.run('editRaw'),'1.');assert.equal(h.run('see.textContent'),'查看最新');
 h.run("dismissButton.onclick();keypad=false;editId=editRaw=null");
 await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
 await h.run("recheckOnReturn()");await settle();await h.run("supplierExport('drinks')");
 assert.match(copies[0],/7박스/);
});
test('repeated taps share a fresh follow-up, previous response cannot grant copy',async()=>{
 const {h,copies}=await open('owner');
 h.run("const delayed=[],older=C.clone(mon.head);peerApi.read=()=>new Promise(done=>delayed.push(done));receive('count-entry-15/approved-15');change();receive('count-entry-15/amend-second');delayed[0](older)");
 await settle();
 await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
 h.run('delayed[1](mon.head)');await settle();
 assert.equal(h.run('see.textContent'),'改单明细');assert.equal(h.run('dialog.open'),false);
 await h.run("supplierExport('drinks')");assert.match(copies[0],/7박스/);
});
test('a different order never replaces the current one, even when clicked from a link',async()=>{
 const {h}=await open('owner');h.run("receive('count-entry-14/approved-14')");await settle();
 assert.equal(h.run("order.id"),'count-entry-15');assert.match(h.run('label.textContent'),/另一张/);
 assert.equal(h.run('dialog.open'),false);
});
test('old history is explicit and cannot steal focus after switching accounts',async()=>{
 const {h}=await open('owner');
 h.run("change();receive('count-entry-15/approved-15')");await settle();
 h.run("api.readRevision=()=>new Promise(done=>globalThis.later=done);see.onclick();sessionEpoch++;window.ccxNoticeNavigation.reset();later(first)");
 await settle();
 assert.equal(h.run('dialog.open'),false);assert.equal(h.run('content.textContent'),'');
});
for(const storage of [true,false])test('unsaved amendment survives attempted history lookup, storage '+storage,async()=>{
 const {h}=await open('owner');
 if(!storage)h.run('sessionStorage.setItem=()=>{throw Error("quota")}');
 h.run("setAmendment('other:20','9','박스')");
 assert.equal(h.run("amendLocked()"),true);
 await assert.rejects(h.run("openOrder(sun.order.id)"),/本机修改/);
 await assert.rejects(h.run("peerNewBlank({scope:['drinks'],date:bizDay})"),/本机修改/);
 assert.equal(h.run("amendmentEntries()[0][1].raw"),'9');assert.equal(h.run('order.id'),h.run('mon.order.id'));
});
for(const kind of ['switch','reopen','removed'])test('preserve pending edits when a peer changes the order / '+kind,async()=>{
 const {h,copies}=await open('editor');h.ctx.kind=kind;
 h.run("setAmendment('other:20','9','박스');const newer=C.clone(mon.head);newer.revision++;newer.mutationId='changed';if(kind==='switch')newer.localId=newer.orderId=newer.draft.id='count-new-order';if(kind==='removed')newer.draft.scope=['kr'];else newer.stage=newer.draft.status='draft';arrival(newer)");
 await settle();
 assert.equal(h.run('order.id'),h.run('mon.order.id'));assert.equal(h.run("amendmentEntries()[0][1].raw"),'9');
 assert.equal(h.run("canAmend()"),false);assert.equal(h.run("heldAmendment()"),true);
 await assert.rejects(h.run("supplierExport('drinks')"));assert.equal(copies.length,0);
});
for(const stage of ['draft','finalized'])test('old notification from history cannot revive last order when a new '+stage+' already exists',async()=>{
 const {h,copies}=await open('owner');h.ctx.nextStage=stage;
 await h.run('openOrder(sun.order.id)');
 h.run(`remote=C.clone(mon);remote.head.orderId=remote.head.localId=remote.head.draft.id='count-new';
 remote.head.stage=nextStage;remote.head.draft.status=nextStage==='draft'?'draft':'reviewed';
 remote.head.revision++;remote.head.mutationId='newer';
 receive('count-entry-15/approved-15')`);
 await settle();await settle();
 assert.equal(h.run("peerLatest.orderId"),'count-new');
 assert.equal(h.run("order.id"),'count-entry-14');
 assert.match(h.run('label.textContent'),/另一张/);
 await assert.rejects(h.run("supplierExport('drinks')"));
 assert.deepEqual(copies,[]);
});
test('from history a notice for the current order opens its verified new version',async()=>{
 const {h,copies}=await open('editor');await h.run('openOrder(sun.order.id)');
 h.run("change();receive('count-entry-15/approved-15')");await settle();await settle();
 assert.equal(h.run('order.revision'),2);assert.equal(h.run('order.id'),'count-entry-15');
 await h.run("supplierExport('drinks')");assert.match(copies[0],/7박스/);
});
for(const [selector,action] of [['#ccx-order-stats','view'],['.ccx-trace','view'],['#ccx-order-stats','sheet'],['#ccx-order-stats','typing'],['.ccx-trace','other']]){
 test('fullscreen panel on notice '+selector+' '+action,async()=>{
  const {h}=await open('editor');h.ctx.panelSelector=selector;h.ctx.action=action;
  h.run(`screen='more';
  const origQuery=document.querySelector;
  const pane={open:true,close(){this.open=false},firstElementChild:{shadowRoot:{
   querySelector:q=>q==='#shade .sheet'&&action==='sheet',
   activeElement:action==='typing'?{matches:()=>true}:null
  }}};
  document.querySelector=s=>s===panelSelector?pane:origQuery(s);
  change();receive(action==='other'?'count-entry-14/approved-14':'count-entry-15/amend-second')`);
  await settle();
  assert.equal(h.run('pane.open'),action!=='view');
  if(action==='view'){
   assert.equal(h.run('screen'),'order');
   assert.equal(h.run('order.revision'),2);
  }else if(action==='other')assert.match(h.run('label.textContent'),/另一张/);
  else assert.match(h.run('label.textContent'),/已保留/);
 });
}

'use strict';
// Exercise the actual gate with the same isolated production UI as order-audit.
// No registration, login, writes, notifications or real clipboard calls.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
function setup(role='editor'){
 const {h}=client(role);
 h.run(`document.visibilityState='visible';releaseLocked=false;auth={currentUser:user};
  shopEpoch=sessionEpoch;cloudReady=true;cloudPhase='saved';entryPhase="ready";peerLatest.date=order.date;
  clockAnchor={epoch:sessionEpoch,ms:Date.parse(order.date+"T12:00:00+09:00"),tick:clockTick(),slack:2,wall:Date.now(),source:"server"};`);
 assert.equal(h.run('updateBlocker()'),'','healthy confirmed order');
 return h;
}
const toDraft=`order=null;amendment=null;draft.status='draft';
 peerLatest=peerBase={...peerLatest,draft:C.clone(draft),stage:'draft'}`;
for(const [reason,changes] of [
 ['network',['navigator.onLine=false','navigator.onLine=undefined','isolatedDraft=true','document.hidden=true']],
 ['account',['entryPhase="waiting"','accountSubmitting=true','auth.currentUser=null','member=null','configFailed=true','releaseLocked=true',
  'document.querySelectorAll=()=>[{value:"typing"}]']],
 ['input',['keypad=true','textMode=true','editId="cn:9";editRaw="1."','amendmentCell="cn:9"','setup84={}',
  'orderSearchOpen=true','searchComposing=true','document.activeElement={matches:()=>true}']],
 ['pending',['busy=true','vaultRunning=true','cloudWriting=true','peerFlight={}','peerRestoreFlight={}',
  'orderStageWriting=true','orderFlight={}','document.querySelector=()=>({open:true})','preparedExport={kind:"supplier"}']],
 ['notices',['window.ccxNoticeNavigation={hasPending:()=>true}','noticeDetailFlight={}','wakeNeeded=true',
  'wakeRead={client:peerApi,epoch:sessionEpoch}','firstRead={}','cachedHead=peerApi']],
 ['conflicts',['orderAutoBlocked=true','cloudConflict=true','localConflict=true','cellReview={}','peerConflict="冲突"']],
 ['unsaved',['localSaveFailed=true','localBlocked=true','orderLocalFailed=true','orderDirty=true','orderMutation={}',
  'cloudPending=true','cloudPhase="failed"','orderLocalRaw="pending"','order.quantities["cn:9"]++',
  'orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:"failed"}','amendment.saving=true',
  'amendment.unread=true','amendment.requestId="pending-retry"','setAmendment("cn:9","7","箱")']],
 ['unknown outcome',['order=null','peerLatest=null','peerLatest={...peerLatest,revision:2}',
  'peerLatest={...peerLatest,mutationId:"another"}','delete order.quantities["cn:9"]',
  'peerViewing=false','cloudReady=false','firstRead={failed:true}','localStorage.getItem=()=>{throw Error("unavailable")}']],
])for(const change of changes)test('update guard / '+reason+' / '+change,()=>{
 const h=setup();
 h.run(change);
 const data='JSON.stringify([draft,order,amendment,editId,editRaw,keypad,preparedExport])';
 const before=h.run(data),block=h.run('updateBlocker()');
 assert.match(block,/[\u3400-\u9fff]/);
 assert.equal(h.run(data),before,'the check must not dismiss, normalize or save edits');
});

test('update guard / saved draft, dirty draft and incomplete deferred decimal after reopening',()=>{
 const h=setup('owner');
 h.run(toDraft);
 assert.equal(h.run('updateBlocker()'),'');
 h.run('draft.items["cn:9"].quantity="2."');
 assert.match(h.run('updateBlocker()'),/同步/);
 h.run('draft.deferred={"cn:9":true};peerBase.draft=C.clone(draft)');
 assert.equal(h.run('peerDirty()'),false);
 assert.match(h.run('updateBlocker()'),/小数/);
 h.run('draft.items["cn:9"].quantity="2.5";peerBase.draft=C.clone(draft)');
 assert.equal(h.run('updateBlocker()'),'');
 h.run('draft.status="reviewed";peerBase.draft=C.clone(draft)');
 assert.ok(h.run('updateBlocker()'),'reviewed locally without a matching final');
});
test('update guard / another window writes before its storage event is delivered',()=>{
 const h=setup();
 h.run('saveLocalEnvelope()');
 assert.equal(h.run('updateBlocker()'),'');
 const key=h.run('KEY');
 h.saved.set(key,'from another tab');
 assert.ok(h.run('updateBlocker()'));
 assert.equal(h.saved.get(key),'from another tab');
});
test('update guard / signing out cannot release local edits or a pending notification',()=>{
 const h=setup();
 h.run('entryPhase="signed-out";auth.currentUser=user=member=order=peerApi=draft=peerBase=peerLatest=null');
 assert.equal(h.run('updateBlocker()'),'');
 h.run('cloudPending=true');
 assert.ok(h.run('updateBlocker()'));
 h.run('cloudPending=false;window.ccxNoticeNavigation={hasPending:()=>true}');
 assert.ok(h.run('updateBlocker()'));
});
test('update guard / real save acknowledgement cannot release a newer pending edit',async()=>{
 const h=setup();
 h.run(toDraft+`;peerApi.save=(base,sent)=>new Promise(resolve=>{
  globalThis.acceptSave=()=>resolve({...base,draft:sent,revision:base.revision+1});
 });Core().edit(draft,"cn:9","quantity","3");persistLocal();`);
 const first=h.run('peerSave()');
 assert.ok(h.run('updateBlocker()'));
 h.run('Core().edit(draft,"cn:9","quantity","31");persistLocal();acceptSave()');
 await first;
 assert.equal(h.run('draft.items["cn:9"].quantity'),'31');
 assert.ok(h.run('updateBlocker()'));
 const last=h.run('peerSave()');
 h.run('acceptSave()');
 await last;
 assert.equal(h.run('updateBlocker()'),'');
 assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items['cn:9'].quantity,'31');
});
for(const act of ['copy','share'])test('update guard / '+act+' pending until the platform responds',async()=>{
 const h=setup();
 let done;
 const transfer=()=>new Promise(resolve=>{done=resolve;});
 h.ctx.navigator.clipboard.writeText=transfer;
 h.ctx.navigator.share=transfer;
 h.run('interactionFeedback.play=()=>{}');
 const button={dataset:{act,cat:'cn'}};
 const action=h.handlers.click({target:{closest:s=>s==='[data-act]'?button:null}});
 assert.equal(typeof done,'function','platform transfer is invoked on the tap');
 assert.ok(h.run('updateBlocker()'));
 done();
 await action;
 assert.equal(h.run('updateBlocker()'),'');
});

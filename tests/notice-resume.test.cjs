'use strict';
// The banner is driven only by the verified adapter. No push access or cleanup
// connection is provided here: neither a timer nor a resume is a read receipt.
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const code=new vm.Script(fs.readFileSync(require.resolve('../ordering/notice-navigation.js'),'utf8'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const finalTag='count-first/order-v1',amendTag='count-first/amend-order-v2';
function setup(){
 const checks=[],reads=[],queuedClose=[];
 const el=()=>({textContent:'',hidden:false,dataset:{},addEventListener(type,fn){this[type+'Handler']=fn;}});
 const label=el(),view=el(),dismiss=el(),body=el(),window={};
 const hint={...el(),hidden:true,querySelector:()=>label,querySelectorAll:()=>[view,dismiss]};
 const dialog={...el(),open:false,querySelector:()=>body,showModal(){this.open=true;},
  close(){this.open=false;queuedClose.push(this.closeHandler);}};
 const worker=el(),location=new URL('https://test.invalid/ordering/');
 code.runInNewContext({window,document:{getElementById:id=>id==='notice-hint'?hint:dialog},
   location,navigator:{serviceWorker:worker},URL});
 const adapter={
  editing:()=>false,
  latest:(tag,active)=>new Promise((resolve,reject)=>checks.push({tag,active,resolve,reject})),
  read:tag=>new Promise(resolve=>reads.push({tag,resolve}))
 };
 const nav=window.ccxNoticeNavigation;
 nav.ready(adapter);
 return {nav,view,dismiss,dialog,body,hint,label,checks,reads,adapter,queuedClose,
   tap:tag=>worker.messageHandler({origin:location.origin,data:{type:'ccx-order-notice',tag}})};
}
const results={current:'',updated:'原记录',amendment:'改单明细',draft:'原记录',other:'只读查看',editing:'查看最新',retry:'重试'};
function expectResult(s,result){
 assert.equal(s.hint.hidden,result==='current');
 assert.equal(s.nav.hasPending(),result!=='current');
 assert.equal(s.hint.dataset.noticeState,result==='current'?'':result);
 if(result!=='current'){
  assert.equal(s.view.hidden,false);
  assert.equal(s.view.textContent,results[result]);
 }
}
for(const start of ['read failed','manual retry pending','still reading']){
 for(const result of Object.keys(results)){
  for(const late of (start==='read failed'?['none']:['late success','late error'])){
   test('notice resume / '+[start,result,late].join(' / '),async()=>{
    const s=setup(),tag=result==='amendment'?amendTag:finalTag;
    s.tap(tag);
    if(start==='manual retry pending'){
     s.checks[0].resolve('retry');await settle();expectResult(s,'retry');s.view.onclick();
    }
    const count=s.checks.length,old=s.checks.at(-1);
    if(start==='read failed'){old.reject(Error('read failed'));await settle();expectResult(s,'retry');}
    const resumed=s.nav.resume();
    assert.equal(s.checks.length,count+1);assert.equal(old.active(),false);
    assert.equal(s.hint.dataset.noticeState,'checking');assert.equal(s.view.hidden,true);
    assert.equal(s.checks[count].tag,tag);s.checks[count].resolve(result);await resumed;
    expectResult(s,result);
    if(late==='late success')old.resolve('current');
    if(late==='late error')old.reject(Error('old network failure'));
    await settle();expectResult(s,result);assert.equal(s.reads.length,0);
    if(result!=='retry')assert.equal(s.nav.resume(),undefined);
    assert.equal(s.checks.length,count+1);
   });
  }
 }
}
for(const action of ['dismiss','sign out','another tag','same tag again']){
 test('new action while resuming a pending notice / '+action,async()=>{
  const s=setup();s.tap(finalTag);const resumed=s.nav.resume();
  if(action==='dismiss')s.dismiss.onclick();
  else if(action==='sign out')s.nav.reset();
  else s.tap(action==='another tag'?amendTag:finalTag);
  assert.equal(s.checks[1].active(),false);
  s.checks[1].resolve('current');s.checks[0].reject(Error('old'));await resumed;
  if(s.checks.length===3){
   assert.equal(s.hint.dataset.noticeState,'checking');
   const second=action==='another tag';
   assert.equal(s.checks[2].tag,second?amendTag:finalTag);
   s.checks[2].resolve(second?'amendment':'updated');await settle();
   expectResult(s,second?'amendment':'updated');
  }else{
   assert.equal(s.checks.length,2);expectResult(s,'current');
   assert.equal(s.nav.resume(),undefined);
  }
 });
}
test('queued history dialog close does not cancel the newer notice',async()=>{
 const s=setup();s.tap(finalTag);s.checks[0].resolve('updated');await settle();
 const history=s.view.onclick();
 assert.equal(s.dialog.open,true);assert.equal(s.reads[0].tag,finalTag);
 s.tap(amendTag);assert.equal(s.dialog.open,false);
 s.queuedClose.shift()();s.reads[0].resolve('old record');await history;
 assert.equal(s.body.textContent,'');assert.equal(s.checks[1].active(),true);
 s.checks[1].resolve('amendment');await settle();expectResult(s,'amendment');
 const next=s.view.onclick();assert.equal(s.reads[1].tag,amendTag);
 s.reads[1].resolve('new revision');await next;assert.equal(s.body.textContent,'new revision');
});
test('resume does not navigate away from an editor or turn editing into a retry',async()=>{
 const s=setup();s.tap(finalTag);s.checks[0].resolve('retry');await settle();
 s.adapter.editing=()=>true;assert.equal(s.nav.resume(),undefined);expectResult(s,'retry');
 s.adapter.editing=()=>false;const explicit=s.view.onclick();s.checks[1].resolve('editing');await explicit;
 assert.equal(s.nav.resume(),undefined);expectResult(s,'editing');
 assert.equal(s.checks.length,2);
});
test('an adapter without latest retains read-only fallback and no implicit retry',async()=>{
 const s=setup();s.nav.ready({editing:()=>false,openCurrent:()=>false,read:s.adapter.read});
 s.tap(finalTag);assert.equal(s.dialog.open,true);assert.equal(s.nav.resume(),undefined);
 s.reads[0].resolve('historical record');await settle();
 assert.equal(s.body.textContent,'historical record');assert.equal(s.checks.length,0);
});
for(const result of [...Object.keys(results),'unverified']){
 test('thread route requires verified current or read-only result / '+result,async()=>{
  const s=setup(),opened=[];
  s.adapter.thread=async(tag,mode,active)=>{opened.push([tag,mode,active()]);return true;};
  s.tap(amendTag);assert.deepEqual(opened,[]);
  s.checks[0].resolve(result);await settle();
  if(['current','amendment','updated','other','draft'].includes(result)){
   assert.deepEqual(opened,[[amendTag,result,true]]);expectResult(s,'current');
  }else{
   assert.deepEqual(opened,[]);expectResult(s,result==='unverified'?'retry':result);
  }
  assert.deepEqual(s.reads,[]);
 });
}
for(const stage of ['latest','thread']){
 test('verified old card expires in '+stage+' without opening its contents',async()=>{
  const s=setup();
  s.adapter.thread=async()=>stage==='thread'?'expired':true;
  s.tap(amendTag);s.checks[0].resolve(stage==='latest'?'expired':'updated');await settle();
  assert.equal(s.hint.dataset.noticeState,'expired');assert.equal(s.view.hidden,true);
  assert.equal(s.nav.hasPending(),false);assert.deepEqual(s.reads,[]);
  assert.match(s.label.textContent,/已过期/);assert.equal(s.nav.resume(),undefined);
  s.dismiss.onclick();assert.equal(s.hint.hidden,true);
 });
}
for(const action of ['reset','dismiss','new tag','fallback','failure']){
 test('a thread opening slowly honors cancellation and the original revision / '+action,async()=>{
  const s=setup(),gate=Promise.withResolvers(),calls=[];
  s.adapter.thread=(tag,mode,active)=>{calls.push({tag,mode,active});return gate.promise;};
  s.tap(amendTag);s.checks[0].resolve('updated');await settle();
  assert.equal(calls[0].tag,amendTag);assert.equal(calls[0].active(),true);
  if(action==='reset')s.nav.reset();
  if(action==='dismiss')s.dismiss.onclick();
  if(action==='new tag')s.tap(finalTag);
  if(action==='failure')gate.reject(Error('history unavailable'));
  else gate.resolve(action!=='fallback');
  await settle();
  if(action==='failure'||action==='fallback'){
   expectResult(s,'updated');
   const read=s.view.onclick();assert.equal(s.reads[0].tag,amendTag);
   s.reads[0].resolve('older revision');await read;assert.equal(s.body.textContent,'older revision');
  }else{
   assert.equal(calls[0].active(),false);
   if(action==='new tag'){
    assert.equal(s.hint.dataset.noticeState,'checking');assert.equal(s.checks[1].tag,finalTag);
    s.checks[1].resolve('editing');await settle();expectResult(s,'editing');
   }else expectResult(s,'current');
  }
 });
}

// Exercise the live session adapter as well as the banner itself. A recovery
// must consume one verification, not launch a second query to clear the UI.
const {client}=require('./order-audit/fixture.cjs'),days=require('./order-audit/business-days.cjs');
const notices={
 current:'count-entry-15/approved-15',amendment:'count-entry-15/amend-approved-15',
 updated:'count-entry-15/older',other:'count-entry-14/approved-14'
};
async function openShop(){
 const s=setup(),{h}=client('editor');
 h.ctx.location.href='https://example.test/ordering/';h.ctx.apiReads=[];h.ctx.performance={now:()=>100};
 h.window.ccxNoticeNavigation=s.nav;
 h.run('('+days.toString()+')("14","15");remote=mon;bizDay=mon.order.date;');
 await h.run('openSharedSession(sessionEpoch)');await settle();
 return {s,h};
}
for(const mode of ['offline','read failed','hidden before result']){
 for(const [result,tag] of Object.entries(notices)){
  test('verified notice after recovery / '+mode+' / '+result,async()=>{
   const {s,h}=await openShop();
   h.run('const pendingHeads=[];peerApi.read=()=>new Promise((resolve,reject)=>pendingHeads.push({resolve,reject}))');
   if(mode==='offline')h.ctx.navigator.onLine=false;
   s.tap(tag);
   if(mode==='read failed')h.run("pendingHeads.shift().reject(Error('read failure'))");
   if(mode==='hidden before result')h.run('document.visibilityState="hidden";wakeNeeded=true;pendingHeads.shift().resolve(mon.head)');
   await settle();
   expectResult(s,'retry');assert.ok(h.run('wakeGate()||exportOffline()'));
   h.run('document.visibilityState="visible";navigator.onLine=true;wakeNeeded=true;void recheckOnReturn()');
   assert.equal(h.run('pendingHeads.length'),1);
   assert.equal(s.hint.dataset.noticeState,'checking');assert.ok(h.run('wakeGate()'));
   h.run('pendingHeads.shift().resolve(mon.head)');await settle();await settle();
   expectResult(s,result);
   assert.equal(h.run('pendingHeads.length'),0);
   assert.equal(h.run('order.id'), 'count-entry-15');assert.equal(h.run('wakeGate()'),'');
  });
 }
}

// A listener can deliver a new head while the details requested by the
// notification are still in flight. Stale detail failures may not win.
for(const outcome of ['new first','old first','draft','other']){
 test('notice follows the replacement head during a slow detail read / '+outcome,async()=>{
  const {s,h}=await openShop();
  h.ctx.outcome=outcome;
  h.run(`
   const held=[];
   api.read=()=>new Promise((resolve,reject)=>{
    const snapshot=C.clone(remote.order);
    held.push({ok:()=>resolve(snapshot),fail:()=>reject(Error('old read failed'))});
   });
   const amendRemote=(id)=>{
    remote=C.clone(remote);
    remote.head.revision++;remote.order.revision++;
    remote.head.mutationId=remote.order.mutationId=id;
   };
   amendRemote('second');
  `);
  s.tap(notices.current);await settle();
  assert.equal(s.hint.dataset.noticeState,'checking');assert.equal(h.run('held.length'),1);
  h.run(`
   amendRemote('third');
   if(outcome==='draft'){
    remote.head.stage=remote.head.draft.status='draft';
   }else if(outcome==='other'){
    remote.head.localId=remote.head.orderId=remote.head.draft.id=remote.order.id='count-new-order';
    remote.order.snapshot=JSON.stringify(remote.head.draft);
   }
   arrival(C.clone(remote.head));
  `);
  await settle();
  if(outcome==='draft'||outcome==='other'){
   expectResult(s,outcome);
   if(outcome==='other')h.run('held[1].ok()');
   h.run('held[0].fail()');await settle();expectResult(s,outcome);return;
  }
  assert.equal(h.run('held.length'),2);
  if(outcome==='old first'){
   h.run('held[0].fail()');await settle();assert.equal(s.hint.dataset.noticeState,'checking');
  }
  h.run('held[1].ok()');await settle();expectResult(s,'updated');
  if(outcome==='new first'){h.run('held[0].fail()');await settle();}
  expectResult(s,'updated');assert.equal(h.run('order.mutationId'),'third');assert.equal(h.run('wakeGate()'),'');
 });
}

test('replacing incomplete details with the same version also waits for the fresh reply',async()=>{
 const {s,h}=await openShop();
 h.run(`
   delete order.quantities['other:20'];
   const pending=[];
   api.read=()=>new Promise(resolve=>pending.push(resolve));
 `);
 assert.equal(h.run('detailNeedsRetry()'),true);
 s.tap(notices.current);await settle();
 assert.equal(h.run('pending.length'),1);
 assert.equal(s.hint.dataset.noticeState,'checking');
 h.run('pending[0](C.clone(mon.order))');await settle();
 assert.equal(h.run('detailNeedsRetry()'),false);
 expectResult(s,'current');
});

for(const busySource of ['busy','keypad']){
 test('protected notice keeps export locked without reporting a failed request / '+busySource,async()=>{
  const {s,h}=await openShop();
  h.run(busySource+'=true');
  s.tap(notices.current);await settle();
  expectResult(s,'editing');
  assert.match(h.run('wakeGate()'),/通知/);
  h.run(busySource+'=false;returnPanel={client:peerApi,epoch:sessionEpoch,ready:true};updateReturnPanel()');
  assert.equal(h.run('returnPanel'),null);
  assert.ok(h.run('wakeGate()'));
  await s.view.onclick();await settle();
  expectResult(s,'current');assert.equal(h.run('wakeGate()'),'');
 });
}

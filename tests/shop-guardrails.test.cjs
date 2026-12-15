'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const twoDays=require('./order-audit/business-days.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const tick=(h,stamp,slack=0)=>{
 h.ctx.testMs=Date.parse(stamp+'+09:00');h.ctx.testSlack=slack;
 h.run("clockAnchor={epoch:sessionEpoch,ms:testMs,slack:testSlack,tick:100,source:'server'}");
};
const at=(h,time,slack)=>tick(h,'2026-12-14T'+time,slack);
async function fresh(role='owner'){
 const {h,journal}=client(role);h.journal=journal;h.ctx.apiReads=[];
 h.run('('+twoDays.toString()+")('13','14')");
 await h.run('openSharedSession(sessionEpoch)');await settle();
 h.run(`releaseLocked=false;globalThis.performance={now:()=>100};globalThis.calls=[];globalThis.answers=[];
  api.sealHistory=()=>{};sheetRequest=spec=>{answers.push(spec);return true;};
  peerApi.amend=async (id,changes,req,check)=>{check(peerLatest.date);calls.push('amend');return {...C.clone(peerLatest),mutationId:req,revision:3}};
  peerApi.reopen=async (head,check)=>{check(head.date);calls.push('reopen');return {...C.clone(head),stage:'draft',revision:3,draft:{...C.clone(head.draft),status:'draft'}}};
  peerApi.newBlank=async (next,base,check)=>{check(next.date);calls.push(next.date);return {date:next.date,stage:'draft',draft:next,localId:next.id,orderId:next.id,revision:base.revision+1}};
  peerApi.save=async (base,next)=>{calls.push('scope');return {...C.clone(base),revision:base.revision+1,draft:C.clone(next)}};
  screen='count';`);
 at(h,'02:59:59');
 h.click=async act=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act}}:null}});
 h.edit=()=>h.run("setAmendment('other:20','3',draft.items['other:20'].unit)");
 return h;
}
async function adjust(role){
 const h=await fresh(role);
 h.run(`screen='more';draft.status='draft';order=null;
  peerLatest=peerBase={...C.clone(sun.head),revision:1,stage:'draft',draft:C.clone(draft)};
  render()`);
 await h.click('scope-adjust');assert(h.run('setup84?.adjust'));
 h.run("setup84.scope=['kr','drinks']");return h;
}
for(const role of ['owner','editor']){
 for(const [time,slack,open] of [['00:00:00',0,true],['02:59:59.999',0,true],['02:59:59.999',1,false],['03:00:00',0,false],['08:00:00',0,false]]){
  test(role+' yesterday actions at '+time+' slack '+slack,async()=>{
   const h=await fresh(role);at(h,time,slack);
   assert.equal(h.run('canAmend()'),open);
   assert.equal(h.run('!dispatchBlock()'),open);
   assert.equal(h.run('!finalizeBlock()'),open);
   assert.equal(h.run('dockHtml().includes(\'data-act="reopen"\')'),open);
   if(open)await h.run("changeOrderStage('pending')");
   else await assert.rejects(h.run("changeOrderStage('pending')"),/03:00|只读/);
   assert.equal(h.ctx.calls.length,+open);
   const m=await fresh(role);at(m,time,slack);m.edit();await m.run('saveAmendments()');
   assert.equal(m.ctx.calls.length,+open);
  });
 }
 test(role+' a KST midnight today order stays editable at 03:00, yesterday loses authority on early switch',async()=>{
  const h=await fresh(role);h.run("peerLatest=mon.head");assert(!h.run('canAmend()'));
  await assert.rejects(h.run("changeOrderStage('pending')"));
  h.run('order=mon.order;peerLatest=peerBase=mon.head;loadAmendment(order)');
  at(h,'03:00:00');assert(h.run('canAmend()'));assert.equal(h.run('amendmentBlock()'),'');
  h.run('clockAnchor=null');assert(!h.run('canAmend()'));assert.equal(h.ctx.calls.length,0);
 });
 test(role+' unfinished local edit is preserved across 03:00, save and reopen stay closed',async()=>{
  const h=await fresh(role);h.edit();const before=[...h.journal];assert(before.length);
  at(h,'03:00:00');h.run('updateSupplierNetworkNotes()');await h.run('saveAmendments()');
  assert.deepEqual([...h.journal],before);assert.equal(h.ctx.calls.length,0);
  assert.match(h.run('dockHtml()'),/03:00.*本机修改/);assert.match(h.run('dockHtml()'),/amend-discard/);
 });
 test(role+' reopened confirmation and in-flight approval must still be within the window',async()=>{
  const h=await fresh(role);h.run('sheetRequest=()=>new Promise(r=>globalThis.choose=r)');
  const flight=h.run("changeOrderStage('pending')");at(h,'03:00:01');h.run('choose(true)');
  await assert.rejects(flight,/03:00/);assert.equal(h.ctx.calls.length,0);
  const m=await fresh(role);m.edit();m.run('peerApi.amend=async(id,c,req,check)=>{await new Promise(r=>globalThis.accept=r);check(order.date);calls.push(id)}');
  const task=m.run('saveAmendments()');await settle();at(m,'03:00:00');m.run('accept()');await task;
  assert.equal(m.ctx.calls.length,0);assert(m.run('amendLocked()'));assert(m.journal.size);
 });
 test(role+' scope picker expires on same-ID finalization without changing committed draft',async()=>{
  const h=await adjust(role);h.run('peerReceive(C.clone(sun.head))');await settle();assert.equal(h.run('setup84'),null);
  await h.click('scope-start');assert.equal(h.run('draft.scope.join()'),'drinks');
  assert(!h.run('peerDirty()'));assert.equal(h.ctx.calls.length,0);
 });
 test(role+' a newer revision cancels a pending destructive selection',async()=>{
  const h=await adjust(role);
  h.run("setup84.scope=['kr'];sheetRequest=()=>new Promise(r=>globalThis.resolveSheet=r)");
  const flight=h.click('scope-start');await settle();
  h.run("peerReceive({...C.clone(peerLatest),revision:2});resolveSheet(true)");await flight;
  assert.equal(h.ctx.calls.length,0);assert.equal(h.run("draft.items['other:20'].quantity"),'2');assert(!h.run('peerDirty()'));
 });
 test(role+' switching to a new order while the scope picker is open does not carry over the old selection',async()=>{
  const h=await adjust(role);
  h.run("peerReceive({...C.clone(mon.head),stage:'draft',draft:{...C.clone(mon.head.draft),status:'draft'}})");
  await settle();assert.equal(h.run('setup84'),null);await h.click('scope-start');
  assert.equal(h.run('draft.id'),h.run('mon.head.localId'));
  assert.equal(h.run('draft.scope.join()'),'drinks');
  assert.equal(h.run("draft.items['other:20'].quantity"),'5');
  assert(!h.run('peerDirty()'));assert.equal(h.ctx.calls.length,0);
 });
 test(role+' explicitly removing a category clears its quantities only on confirmation',async()=>{
  for(const consent of [false,true]){
   const h=await adjust(role);
   h.ctx.consent=consent;h.run("setup84.scope=['kr'];sheetRequest=spec=>{answers.push(spec);return consent}");
   await h.click('scope-start');assert.equal(h.ctx.answers.length,1);
   assert.match(h.ctx.answers[0].body,/清除/);assert.equal(h.ctx.calls.length,+consent);
   assert.equal(h.run('draft.scope.join()'),consent?'kr':'drinks');
   assert.equal(h.run("draft.items['other:20'].quantity"),consent?'':'2');
   assert(!h.run('peerDirty()'));
  }
 });
 test(role+' scope is applied only after successful save and never on failure',async()=>{
  for(const ok of [false,true]){
   const h=await adjust(role);
   h.run(`peerApi.save=async(base,next)=>{await new Promise((r,j)=>{globalThis.finishSave=r;globalThis.breakSave=()=>j(Error('offline'))});return {...base,revision:2,draft:next}}`);
   const task=h.click('scope-start');await settle();
   assert.equal(h.run('draft.scope.join()'),'drinks');h.run(ok?'finishSave()':'breakSave()');await task;
   assert.equal(h.run('draft.scope.join()'),ok?'kr,drinks':'drinks');
   assert(!h.run('peerDirty()'));
  }
 });
}
for(const [date,allowed] of [['2026-12-12',false],['2026-12-13',true],['2026-12-14',true],['2026-12-15',true],['2026-12-21',true],['2026-12-22',false],['2027-12-14',false],['2027-02-29',false],['',false]]){
 test('new count bounded by verified KST day: '+date,async()=>{
  const h=await fresh();h.ctx.dayToOpen=date;
  const task=h.run("peerNewBlank({date:dayToOpen,scope:['kr']})");
  if(!allowed)await assert.rejects(task);else await task;
  assert.equal(h.ctx.calls.length,+allowed);assert.equal(h.ctx.answers.length,+allowed);
  if(allowed){
   assert.match(h.ctx.answers[0].body,/原单.*已定稿 · 第 1 版/);
   assert.doesNotMatch(h.ctx.answers[0].body,/第 2 版/,'shared draft saves are not order versions');
  }
  if(allowed&&date>'2026-12-14'){
   assert.match(h.ctx.answers[0].body,/提前开单.*才能定稿/);
   assert.match(h.ctx.answers[0].body,/原单.*不能再复制/);
   assert.match(h.run('finalizeBlock()'),/才可定稿/);
  }
 });
}
test('new count does not guess an order version from an unpaired shared save',async()=>{
 const h=await fresh();
 h.run("order.mutationId='unpaired';sheetRequest=spec=>{answers.push(spec);return false}");
 await h.run("peerNewBlank({date:'2026-12-14',scope:['kr']})");
 assert.equal(h.ctx.calls.length,0);
 assert.match(h.ctx.answers[0].body,/原单.*已定稿/);
 assert.doesNotMatch(h.ctx.answers[0].body,/第 \d+ 版/);
});
test('seven days includes leap day and New Year; late opening and cancelled warning do not replace an order',async()=>{
 const h=await fresh();
 for(const [day,max] of [['2028-02-23','2028-03-01'],['2026-12-30','2027-01-06']]){
  tick(h,day+'T10:00:00');assert.equal(h.run('openingBounds(verifiedDay()).max'),max);
 }
 at(h,'02:59:59');h.run("sheetRequest=()=>false");await h.run("peerNewBlank({date:'2026-12-21',scope:['kr']})");
 h.run("sheetRequest=()=>new Promise(r=>globalThis.finish=r)");
 const pending=h.run("peerNewBlank({date:'2026-12-13',scope:['kr']})");
 await settle();at(h,'03:00:00');h.run('finish(true)');await assert.rejects(pending,/营业日已经结束/);
 assert.equal(h.ctx.calls.length,0);assert.equal(h.run('order.id'),h.run('sun.head.orderId'));
});
test('the public package includes both archive images and detects a missing lazily referenced asset',()=>{
 const {check,references}=require('../scripts/check-site-assets.cjs'),files=require('../scripts/site-files.cjs');
 check(files);
 for(const name of ['assets/storefront.jpg','redesign-preview/logo.jpg','ordering/assets/icons/icon-192-v67.png']){
  assert.throws(()=>check(files.filter(f=>f!==name)),/unpublished resource/);
 }
 assert.deepEqual(references('redesign-preview/preview.bundle.js',`<img src="../brand.jpg?v=123"><i style="background:url('../new.png')">`),['brand.jpg','new.png']);
});
async function backupFixture(role,day){
 const h=await fresh(role);at(h,'08:00:00');h.ctx.backupDay=day;
 h.run(`openingDay=async()=>verifiedDay();
  const prior=C.clone(sun.head.draft);prior.date=backupDay;
  globalThis.archiveFile=JSON.stringify({draft:prior});
  globalThis.archive={size:archiveFile.length,text:async()=>archiveFile};
  globalThis.preRestore=C.clone(order);
  globalThis.savedDraft=null;
  const originalNew=peerApi.newBlank;
  peerApi.newBlank=async (candidate,base,check)=>{
   savedDraft=C.clone(candidate);
   if(base.revision!==sun.head.revision||base.orderId!==sun.head.orderId)throw Error('wrong head');
   return originalNew(candidate,base,check);
  }`);
 return h;
}
for(const role of ['owner','editor']){
 for(const day of ['2026-12-12','2026-12-13','2026-12-14','2026-12-19']){
  test(role+' backup restoration requires consent, keeps source, and preserves decisions for '+day,async()=>{
   const h=await backupFixture(role,day);
   const expected=day<'2026-12-14'?'2026-12-14':day;
   const original=h.ctx.archiveFile;
   await h.run('restoreBackupFile(archive)');
   assert.equal(h.ctx.answers.length,1);
   assert.equal(h.ctx.answers[0].action,day===expected?'保留副本并恢复':'按今天恢复');
   assert.equal(h.ctx.answers[0].title,'恢复为全店新的共同盘货');
   assert.match(h.ctx.answers[0].body,/所有成员将进入新的共同盘货/);
   assert.match(h.ctx.answers[0].body,/当前单立即不能再复制/);
   if(day>'2026-12-14')assert.match(h.ctx.answers[0].body,/才能定稿/);
   assert.equal(h.ctx.archiveFile,original);
   assert.deepEqual([...h.ctx.calls],[expected]);assert.equal(h.ctx.savedDraft.date,expected);
   assert.notEqual(h.ctx.savedDraft.id,h.run('preRestore.id'));assert.equal(h.ctx.savedDraft.status,'draft');
   assert.equal(h.ctx.savedDraft.items['other:20'].quantity,'2');assert.equal(h.ctx.savedDraft.deferred['other:20'],true);
   assert.equal(h.run('peerLatest.localId'),h.ctx.savedDraft.id);
  });
 }
 for(const why of ['cancel','another order','uncommitted edits','far future','time changed']){
  test(role+' restore does not replace the current order on '+why,async()=>{
   const h=await backupFixture(role,why==='far future'?'2026-12-22':'2026-12-13');
   if(why==='cancel')h.run("sheetRequest=()=>false");
   if(why==='another order')h.run("sheetRequest=()=>{peerLatest=mon.head;return true}");
   if(why==='uncommitted edits'){at(h,'02:59:00');h.edit();}
   if(why==='time changed'){
    at(h,'02:59:00');h.run("sheetRequest=()=>{clockAnchor.ms+=60000;return true}");
   }
   if(why==='cancel'||why==='another order')await h.run('restoreBackupFile(archive)');
   else await assert.rejects(h.run('restoreBackupFile(archive)'),/未保存|7 天|营业日已经结束/);
   assert.equal(h.ctx.calls.length,0);assert(h.run('JSON.stringify(order)===JSON.stringify(preRestore)'));
   assert.equal(h.ctx.savedDraft,null);
  });
 }
}

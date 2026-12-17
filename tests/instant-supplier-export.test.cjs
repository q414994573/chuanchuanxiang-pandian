const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Core=require('../count-core.js');
const source=require('../current-order.json');
const legacy=fs.readFileSync(require.resolve('./redesign-interactions.test.cjs'),'utf8');
const body=legacy.slice(legacy.indexOf('function harness('),legacy.indexOf("test('production mode"));
const harness=Function('require','Core','source',`const fs=require('node:fs'),vm=require('node:vm');${body};return harness;`)(require,Core,source);
const setup=(role,offline=false)=>{
 const h=harness(true),deliveries=[],calls=[];
 h.ctx.navigator={onLine:!offline,clipboard:{writeText(text){calls.push('clipboard');deliveries.push({kind:'copy',text});return Promise.resolve();}},share({text}){calls.push('share');deliveries.push({kind:'share',text});return Promise.resolve();}};
 h.run(`buildSample('boss');sample=false;member={role:'${role}',name:'测试账号'};order.orderStage='finalized';baseQty={...order.quantities};orderBase=C.clone(order);api={read:()=>{throw Error('copied with unnecessary server read')}};`);
 return {h,deliveries,calls};
};
for(const role of ['owner','editor'])for(const cat of ['kr','cn','other','drinks']){
 test(`one tap copy and share are equally immediate for ${role} / ${cat}`,async()=>{
  const {h,deliveries,calls}=setup(role);
  const expected=h.run(`blockText('${cat}')`);
  const copying=h.run(`supplierExport('${cat}')`);
  assert.deepEqual(calls,['clipboard'],'clipboard must be invoked synchronously');await copying;
  assert.equal(h.run('lastToast'),'已复制');
  const sharing=h.run(`supplierExport('${cat}',true)`);
  assert.deepEqual(calls,['clipboard','share'],'system share must be invoked synchronously');await sharing;
  assert.deepEqual(deliveries,[{kind:'copy',text:expected},{kind:'share',text:expected}]);
  assert.equal(h.run('order.revision'),h.run('orderBase.revision'));
  assert.equal(h.run('preparedExport'),null,'one tap must not force a preview');
 });
 test(`repeat alternate buttons need zero network reads for ${role} / ${cat}`,async()=>{
  const {h,deliveries}=setup(role);
  for(let i=0;i<8;i++)await h.run(`supplierExport('${cat}',${i%2===1})`);
  assert.equal(deliveries.length,8);
  assert.ok(deliveries.every(x=>x.text===deliveries[0].text));
 });
 test(`offline copy and share use exactly the last confirmed version for ${role} / ${cat}`,async()=>{
  const {h,deliveries}=setup(role,true);
  await h.run(`supplierExport('${cat}')`);assert.equal(h.run('lastToast'),'已复制');
  await h.run(`supplierExport('${cat}',true)`);assert.match(h.run('lastToast'),/离线/);
  assert.deepEqual(deliveries.map(x=>x.kind),['copy','share']);
  assert.match(h.run(`blockHtml('${cat}')`),/当前离线/);
 });
 test(`optional preview never becomes a mandatory extra step for ${role} / ${cat}`,async()=>{
  const {h,deliveries}=setup(role);
  h.run(`supplierPreview('${cat}')`);
  assert.equal(deliveries.length,0);
  assert.match(h.run('exportPanel()'),/订货文字预览/);
  await h.run('deliverPrepared(false)');assert.equal(h.run('lastToast'),'已复制');
  await h.run('deliverPrepared(true)');
  assert.deepEqual(deliveries.map(x=>x.kind),['copy','share']);
 });
}
test('offline preview keeps the version notice visible while confirming a copy',async()=>{
 const {h,deliveries}=setup('editor',true);
 h.run("supplierPreview('cn')");
 await h.run('deliverPrepared(false)');
 assert.deepEqual(deliveries,[{kind:'copy',text:h.run("blockText('cn')")}]);
 assert.equal(h.run('lastToast'),'已复制');
 assert.match(h.run('exportPanel()'),/当前离线.*已确认的定稿版本/);
});
for(const role of ['owner','editor']){
 test(`unfinalized order never exports on either account (${role})`,async()=>{
  const {h,deliveries}=setup(role);
  h.run(`order.orderStage='pending'`);
  await assert.rejects(h.run(`supplierExport('kr')`),/定稿/);
  assert.throws(()=>h.run(`supplierPreview('kr')`),/定稿/);
  assert.equal(deliveries.length,0);
 });
 test(`unsaved stock, quantities and units block both accounts (${role})`,async()=>{
  for(const field of ['qty','stock','unit']){
   const {h,deliveries}=setup(role);
   const line=field==='qty'?"order.quantities['kr:7']+=1000":field==='stock'?"stocks['kr:43']='77'":"order.units['kr:7']='箱'";
   h.run(line);
   await assert.rejects(h.run(`supplierExport('kr')`),/先完成保存/);
   assert.equal(deliveries.length,0);
  }
 });
 test(`reopening, new revision or another order invalidates an old preview (${role})`,async()=>{
  for(const change of ["order.orderStage='pending'","order.revision++","order.id='other-order'"]){
   const {h,deliveries}=setup(role);
   h.run(`supplierPreview('kr')`);h.run(change);
   await assert.rejects(h.run('deliverPrepared(false)'),/切换|定稿/);
   assert.equal(deliveries.length,0);
  }
 });
 test(`no exported copy marks the order sent or changes any quantities (${role})`,async()=>{
  const {h}=setup(role);
  const before=h.run('JSON.stringify([order.quantities,order.units,order.sent,order.revision,order.orderStage])');
  for(let i=0;i<6;i++)await h.run(`supplierExport('cn',${i%2===1})`);
  assert.equal(h.run('JSON.stringify([order.quantities,order.units,order.sent,order.revision,order.orderStage])'),before);
 });
}

for(const role of ['owner','editor']){
 test(`a newer shared finalization invalidates displayed and prepared supplier text before the new order read completes (${role})`,async()=>{
  const {h,deliveries}=setup(role);
  h.run(`peerEnabled=true;peerViewing=true;order.id='count-export-race';order.mutationId='first-final';
   orderBase=C.clone(order);peerBase={localId:draft.id,orderId:order.id,stage:'finalized',revision:3,
   mutationId:'first-final',draft:C.clone(draft)};peerLatest=peerBase;
   supplierPreview('cn');globalThis.newOrder={...C.clone(order),revision:3,mutationId:'second-final'};
   newOrder.quantities['cn:9']=4500;api={read:()=>new Promise(resolve=>globalThis.finishRead=resolve),history:async()=>[]};
   peerReceive({...peerBase,revision:7,mutationId:'second-final'});`);
  assert.equal(h.run('typeof finishRead'),'function','the new order read is in flight');
  assert.equal(h.run('exportPanel()'),'','obsolete quantities are hidden before any action');
  for(const action of ["supplierExport('cn')","supplierExport('cn',true)","deliverPrepared(false)"]){
   await assert.rejects(h.run(action),/更新|变化/);
  }
  assert.throws(()=>h.run("supplierPreview('cn')"),/更新|变化/);
  await assert.rejects(h.run("changeOrderStage('pending')"),/更新/);
  assert.equal(deliveries.length,0);
  assert.equal(h.run('exportPanel()'),'');
  assert.match(h.run("blockHtml('cn')"),/复制本类订货文字" disabled/);
  h.run('finishRead(newOrder)');
  await new Promise(resolve=>setImmediate(resolve));
  await h.run("supplierExport('cn')");
  assert.equal(deliveries.length,1);
  assert.match(deliveries[0].text,/鸡精 4\.5箱/);
 });
}
test('explicitly opened historical final order can still be copied while a different shared count is active',async()=>{
 const {h,deliveries}=setup('editor');
 h.run("peerEnabled=true;peerViewing=false;peerLatest={orderId:'count-new',stage:'draft',mutationId:'other'}");
 await h.run("supplierExport('cn')");
 assert.equal(deliveries.length,1);
});

function confirmedEditor(role){
 const result=setup(role),{h}=result,cache=new Map();
 h.ctx.sessionStorage={getItem:key=>cache.get(key),setItem:(key,value)=>cache.set(key,value),removeItem:key=>cache.delete(key)};
 h.ctx.crypto=require('node:crypto').webcrypto;
 h.run(`user={uid:member.role};peerEnabled=true;peerViewing=true;peerApi={amend:async()=>{throw Error('offline test')}};
  order.id='count-batch-check';orderBase=C.clone(order);peerLatest={orderId:order.id,stage:'finalized'};loadAmendment(order);`);
 return result;
}
for(const role of ['owner','editor']){
 test(role+' blocks every supplier and existing preview until amended values are confirmed or undone',async()=>{
  const {h,deliveries}=confirmedEditor(role);
  h.run(`supplierPreview('cn');globalThis.original=confirmedAmount('cn:9');setAmendment('cn:9','5.375',original.unit);`);
  for(const cat of ['kr','cn','other','drinks'])for(const sharing of [false,true]){
   await assert.rejects(h.run(`supplierExport('${cat}',${sharing})`),/保存/);
   assert.throws(()=>h.run(`supplierPreview('${cat}')`),/保存/);
  }
  await assert.rejects(h.run('deliverPrepared(false)'),/保存/);
  assert.equal(deliveries.length,0);
  h.run(`amendment=null;loadAmendment(order)`);
  assert.equal(h.run("amendmentEntries()[0][1].raw"),'5.375');
  h.run(`setAmendment('cn:9',C.textQuantity(original.amount),original.unit)`);
  assert.equal(h.run('amendLocked()'),false);await h.run("supplierExport('cn')");
  assert.equal(deliveries.length,1);
 });
 test(role+' preserves batches after failure, shows both conflicting amounts and removes already-matching edits',async()=>{
  const {h}=confirmedEditor(role);
  h.run(`sheetRequest=spec=>{globalThis.reviewText=spec.body;return true;};setAmendment('cn:9','4.5',order.units['cn:9']);setAmendment('cn:5','7',order.units['cn:5']);`);
  await h.run('saveAmendments()');
  assert.match(h.run('amendmentSummary()'),/重试保存/);
  h.run(`order.quantities['cn:9']=6000;order.quantities['cn:5']=7000;beginOrderSession(order)`);
  assert.equal(h.run('amendmentEntries().length'),1);
  assert.match(h.run('amendmentSummary()'),/原定稿.*云端最新 6箱.*本机拟改 4\.5箱/);
  assert.match(h.run('amendmentSummary()'),/采用云端.*保留本机/);
  assert.doesNotMatch(h.run('amendmentSummary()'),/同事|对方/);
  h.run(`setAmendment('cn:9',C.textQuantity(amendment.changes['cn:9'].base.amount),order.units['cn:9']);`);
  assert.equal(h.run('amendLocked()'),true,'old quantity still differs from the current cloud order');
  h.run(`setAmendment('cn:9','6',order.units['cn:9']);`);
  assert.equal(h.run('amendLocked()'),false);
 });
}
test('draft whole-order button points to deferred and unchecked items and summarizes four suppliers at completion',()=>{
 const {h}=confirmedEditor('editor');
 h.run(`order=null;draft.status='draft';draft.seen=Object.fromEntries(draft.catalog.map(p=>[p.id,true]));draft.deferred={'cn:9':true};delete draft.seen['cn:5'];delete draft.seen['kr:7'];`);
 assert.match(h.run('draftOrderHtml()'),/去核对剩余 3 项/);assert.match(h.run('draftOrderHtml()'),/2 项未盘 · 1 项待定/);
 h.run(`draft.deferred={};draft.seen['cn:5']=true;draft.seen['kr:7']=true;`);
 assert.match(h.run('draftOrderHtml()'),/确认整单/);assert.match(h.run('draftOrderHtml()'),/本次订 .*? · .*? · .*? · .*? · /);
});
test('one tap confirms the entire counted draft after cloud synchronization with no second dialog',async()=>{
 const h=harness(true);let calls=0;h.ctx.navigator={onLine:true};
 h.ctx.confirm=()=>{throw Error('unexpected second confirmation');};
 h.ctx.finalWrite=async(base,reviewed)=>{
  calls++;assert.equal(reviewed.status,'reviewed');assert.equal(reviewed.catalog.length,151);
  assert.ok(reviewed.catalog.every(p=>reviewed.items[p.id].processed));
 };
 h.run(`user={uid:'test'};member={role:'editor'};peerEnabled=true;peerViewing=true;
  for(const p of draft.catalog){if(p.id==='cn:45')Core().edit(draft,p.id,'unit','봉');if(p.id==='other:11')Core().edit(draft,p.id,'unit','세트');Core().finish(draft,p.id,true);draft.seen[p.id]=true;}
  peerBase={revision:1,stage:'draft',localId:draft.id,orderId:draft.id,draft:C.clone(draft)};
  peerLatest=peerBase;peerApi={amend(){},finalize:finalWrite};peerReceive=()=>{};`);
 await h.run('peerFinalize()');assert.equal(calls,1);
 h.ctx.navigator.onLine=false;await assert.rejects(h.run('peerFinalize()'),/离线/);assert.equal(calls,1);
});

test('switching accounts while a final tap waits for a save never submits under the second account',async()=>{
 const h=harness(true);h.ctx.navigator={onLine:true};
 h.run(`user={uid:'fixturea'};member={role:'owner',name:'大伟'};peerEnabled=true;peerViewing=true;
  for(const p of draft.catalog){if(p.id==='cn:45')Core().edit(draft,p.id,'unit','봉');if(p.id==='other:11')Core().edit(draft,p.id,'unit','세트');Core().finish(draft,p.id,true);draft.seen[p.id]=true;}
  peerBase={revision:1,stage:'draft',localId:draft.id,orderId:draft.id,draft:C.clone(draft)};
  globalThis.writes=[];peerLatest=peerBase;peerApi={amend(){},finalize:async()=>writes.push('fixturea')};
  peerReceive=()=>{};peerSave=()=>new Promise(resolve=>globalThis.finishSave=resolve);`);
 const pending=h.run('peerFinalize()');
 h.run(`sessionEpoch++;user={uid:'boss'};member={role:'editor',name:'老板娘'};
  peerApi={amend(){},finalize:async()=>writes.push('boss')};finishSave();`);
 await pending;assert.deepEqual(Array.from(h.ctx.writes),[]);
});

function pendingFirstFinalization() {
 const h = harness(true);
 h.ctx.navigator = { onLine: true };
 h.run(`user={uid:'rehearsal-editor'};member={role:'editor'};peerEnabled=true;peerViewing=true;
  for(const p of draft.catalog){
   if(p.id==='cn:45')Core().edit(draft,p.id,'unit','봉');
   if(p.id==='other:11')Core().edit(draft,p.id,'unit','세트');
   Core().finish(draft,p.id,true);draft.seen[p.id]=true;
  }
  peerBase={revision:1,stage:'draft',localId:draft.id,orderId:draft.id,draft:C.clone(draft)};
  peerLatest=peerBase;
  peerApi={amend(){}};`);
 return h;
}

for (const outcome of ['commit failed', 'signed out while committing', 'committed while notification pending']) {
 test('first confirmation starts its notification only for the committed active session: ' + outcome, async () => {
  const h = pendingFirstFinalization(), started = Promise.withResolvers(), commit = Promise.withResolvers();
  const notice = Promise.withResolvers(), calls = [], accepted = [];
  h.ctx.window.ccxPhone = { finalized(...args) { calls.push(args); return notice.promise; } };
  h.ctx.cloudWrite = () => { started.resolve(); return commit.promise; };
  h.ctx.acceptCloud = record => accepted.push(record);
  h.run('peerApi.finalize=cloudWrite;peerReceive=acceptCloud;');
  const pending = h.run('peerFinalize()');
  await started.promise;
  assert.equal(calls.length, 0);
  const result = { orderId: 'count-rehearsal', mutationId: 'saved-revision' };
  if (outcome === 'commit failed') {
   commit.reject(Error('store unavailable'));
   await assert.rejects(pending, /store unavailable/);
  } else {
   if (outcome === 'signed out while committing') h.run('sessionEpoch++;user=null;');
   commit.resolve(result);
   await pending;
  }
  if (outcome === 'committed while notification pending') {
   assert.deepEqual(calls, [[result.orderId, result.mutationId]]);
   assert.deepEqual(accepted, [result]);
   assert.equal(h.run('screen'), 'order');
  } else {
   assert.deepEqual(calls, []);
   assert.deepEqual(accepted, []);
  }
  assert.equal(h.run('busy'), false);
  notice.resolve();
 });
}

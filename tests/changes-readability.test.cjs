'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
function fixture(role='editor'){
 const app=client(role),{h}=app;
 h.click=act=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act}}:null}});
 h.run(`releaseLocked=false;orderCat='cn';window.localStorage=localStorage;
  const startTime=Date.parse('2026-12-20T20:37:00+09:00');
  clockAnchor={epoch:sessionEpoch,source:'server',ms:startTime+3600000,tick:clockTick(),wall:Date.now(),slack:0};
  function orderSnapshot(row){
   const d=JSON.parse(row.snapshot);
   d.id=row.id;d.date=row.date;
   for(const id of Object.keys(row.quantities)){
    const item=d.items[id];
    item.quantity=C.textQuantity(row.quantities[id]);
    item.decision=item.quantity?'order':'skip';
   }
   row.snapshot=JSON.stringify(d);
   return d;
  }
  Object.assign(order,{updatedBy:role,updatedByName:'于姐',updatedAt:new Date(startTime).toISOString(),date:'2026-12-20'});
  draft=orderSnapshot(order);peerLatest={...peerLatest,localId:draft.id,date:draft.date,draft:C.clone(draft)};
  function changeIdentity(id){
   for(const row of [order,...history]){row.id=id;orderSnapshot(row);}
   draft=JSON.parse(order.snapshot);
   peerLatest={...peerLatest,localId:id,orderId:id,draft:C.clone(draft)};
  }
  function nextChange(id,amount,author='other-member'){
   const previous=order,next=C.clone(order);
   next.revision++;next.mutationId='save-order-'+next.revision;
   next.updatedBy=author;next.updatedByName=author===role?'于姐':'大伟';next.quantities[id]=amount;
   next.updatedAt=new Date(startTime+60000*(next.revision-1)).toISOString();
   draft=orderSnapshot(next);
   peerLatest={...peerLatest,draft:C.clone(draft),mutationId:next.mutationId,revision:peerLatest.revision+1};
   const earlier=history[0]?.revision===previous.revision?history.slice(1):[];
   acceptOrder(next,true);history=[C.clone(next),previous,...earlier];syncThread();
  }
  function showPart(revision,part){
   syncThread();
   orderThread.see('save-order-'+revision,part);
  }
  nextChange('cn:9',3000);`);
 return app;
}
function noNewChanges(h){
 const banner=h.run('yellowBanner()');
 assert.match(banner,/data-act="order-thread"/);
 assert.doesNotMatch(banner,/order-summary|thread-retry|yellow-only|yellow-ok|知道了/);
 assert.equal(h.run('orderThread.unread().length'),0);
 assert.equal(h.run('bossChanges().length'),0);
}
for(const role of ['owner','editor']){
 test(role+' reads exactly the exposed message and keeps accounts, orders and later revisions separate',()=>{
  const {h}=fixture(role);
  const banner=h.run('yellowBanner()');
  assert.match(banner,/第 2 版 · 大伟提交 · 1 样有变化/);
  assert.match(banner,/data-act="order-summary"/);
  assert.match(banner,/data-act="order-thread"/);
  assert.doesNotMatch(banner,/yellow-only|yellow-ok|只看未确认变动|知道了/);
  h.run("showPart(2,'kr:7')");assert.equal(h.run('orderThread.unread().length'),1);
  h.run("showPart(2,'cn:9')");noNewChanges(h);
  h.run('orderThread.reset()');
  noNewChanges(h); // Unsent read receipts survive a reload.
  h.run("user={uid:'another-user'}");assert.match(h.run('yellowBanner()'),/第 2 版.*1 样有变化/);
  h.run("user={uid:role};changeIdentity('count-another-order')");
  assert.match(h.run('yellowBanner()'),/第 2 版.*1 样有变化/);
  h.run("changeIdentity('count-sequence-audit')");noNewChanges(h);
  h.run("nextChange('cn:9',4000)");assert.match(h.run('yellowBanner()'),/第 3 版/);
  h.run("nextChange('cn:9',5000)");
  assert.match(h.run('yellowBanner()'),/第 4 版.*2 次修改.*1 样有变化/);
  assert.match(h.run("blockHtml('cn')"),/data-read-message="save-order-4" data-read-part="cn:9"/);
  h.run("showPart(4,'cn:9')");
  assert.deepEqual(Array.from(h.run('orderThread.unread().map(m=>m.revision)')),[3]);
  assert.doesNotMatch(h.run("blockHtml('cn')"),/data-read-message="save-order-3"/,'a superseded quantity is not evidence of reading its message');
  h.run("nextChange('cn:9',6000,user.uid)");
  assert.deepEqual(Array.from(h.run('orderThread.unread().map(m=>m.revision)')),[3],'self-submission cannot read an older message');
  h.run("showPart(3,'cn:9')");noNewChanges(h);
 });
 test(role+' order view, clipboard, preview and share retain every confirmed row in this category only',async()=>{
  const {h,copies}=fixture(role),before=h.run("blockText('cn')"),shares=[];
  h.ctx.navigator.share=async({text})=>shares.push(text);
  assert.equal(h.run("orderedCount('cn')"),3);
  assert.equal(h.run("rowsOf('cn').active.length"),3);
  assert.equal(h.run("rowsOf('kr').active.length"),3);
  assert.match(h.run("blockHtml('cn')"),/data-read-message="save-order-2" data-read-part="cn:9"/);
  assert.doesNotMatch(h.run("blockHtml('kr')"),/data-read-message|仅显示本版变动/);
  assert.equal(h.run("prepareSupplierPreview('cn').text"),before);
  await h.run("supplierExport('cn')");
  await h.run("supplierExport('cn',true)");
  assert.deepEqual(copies,[before]);assert.deepEqual(shares,[before]);
  assert.match(copies[0],/辣椒段 30봉[\s\S]*鸡精 3箱/);
  assert.equal(h.run('orderThread.unread().length'),1,'dispatch alone does not mark a message read');
  h.run("nextChange('other:18',0);orderCat='drinks'");
  assert.equal(h.run("orderedCount('drinks')"),0);
  assert.equal(h.run("rowsOf('drinks').gray.some(p=>p.id==='other:18')"),true);
  assert.match(h.run("blockHtml('drinks')"),/data-read-part="other:18"/);
  await h.run("supplierExport('drinks')");await h.run("supplierExport('drinks',true)");
  assert.match(copies[1],/\n这次不订$/);assert.equal(shares[1],copies[1]);
 });
}
test('incomplete, stale or unpaired history offers retry without a fabricated message or highlights',()=>{
 const {h}=fixture();h.run("nextChange('cn:9',4000);globalThis.fullHistory=C.clone(history)");
 for(const edit of ["history.pop()","history[1].revision=1","history[0].revision=2","history[1].id='different'",
  "history[0].mutationId='different'","delete history[0].updatedBy","delete history[1].quantities['cn:9']",
  "delete history[1].units['cn:9']","history[1].quantities['cn:9']=null","peerLatest.mutationId='newer'"]){
  h.run('history=C.clone(fullHistory);'+edit);
  const banner=h.run('yellowBanner()');
  assert.match(banner,/data-act="thread-retry"/,edit);
  assert.doesNotMatch(banner,/data-act="order-(thread|summary)"|样有变化/,edit);
  assert.equal(h.run('bossChanges().length'),0,edit);
 }
});
test('a browser storage failure allows reading in memory and does not hide future messages',()=>{
 const {h}=fixture();h.run("orderThread.reset();localStorage.getItem=localStorage.setItem=()=>{throw Error('blocked')}");
 assert.match(h.run('yellowBanner()'),/第 2 版/);
 h.run("showPart(2,'cn:9')");noNewChanges(h);
 h.run("nextChange('cn:9',4000)");assert.match(h.run('yellowBanner()'),/第 3 版/);
});
test('a multi-category local edit is marked on both rows and excluded from the saved order backup',async()=>{
 const {h}=fixture();
 h.run("setAmendment('cn:9','7',order.units['cn:9']);setAmendment('kr:7','8',order.units['kr:7'])");
 assert.match(h.run('amendmentSummary()'),/本机待保存 2 项 · 涉及 2 类.*保存全部 2 项.*放弃全部 2 项/);
 assert.match(h.run("amendmentEditor(product('kr:7'))"),/本机待保存/);
 assert.match(h.run("amendmentEditor(product('cn:9'))"),/本机待保存/);
 assert.doesNotMatch(h.run("amendmentEditor(product('cn:5'))"),/本机待保存/);
 const note='仅备份已定稿的第 2 版。不含本机待保存的 2 项修改。';
 assert.ok(h.run('moreHtml()').includes(note));
 let blob;
 h.ctx.Blob=Blob;h.ctx.URL=class extends URL{static createObjectURL(file){blob=file;return 'blob:test'}};
 h.document.createElement=()=>({click(){}});
 h.run('downloadOrderBackup()');
 assert.ok(h.ctx.lastToast.includes(note));
 const record=JSON.parse(await blob.text());
 assert.equal(record.draft.items['cn:9'].quantity,'3');
 assert.equal(record.draft.items['kr:7'].quantity,'10');
 assert.equal(h.run('amendmentEntries().length'),2);
 h.run("amendment.exitRequested=true;sheetRequest=spec=>{globalThis.logoutText=spec.body;return false}");
 assert.match(h.run('logoutControls()'),/本机待保存的全部 2 项修改/);
 await h.run("leaveAccount('logout-discard')");
 assert.match(h.ctx.logoutText,/放弃本机待保存的全部 2 项修改并退出登录/);
 assert.equal(h.run('amendmentEntries().length'),2);
 await h.click('amend-discard');
 assert.equal(h.run('amendmentEntries().length'),0);
 assert.doesNotMatch(h.run("amendmentEditor(product('cn:9'))"),/本机待保存/);
});

test('three unread amendments retain additions, cancellation and full cross-category lists until read individually',()=>{
 const {h}=fixture('editor');
 // Reproduce 20 December with invented quantities on the existing test order.
 h.run("nextChange('kr:7',0);nextChange('kr:26',1000)");
 const changes=JSON.parse(h.run('JSON.stringify(bossChanges())'));
 assert.equal(changes.length,3);
 assert.deepEqual(new Set(changes.map(c=>c.id)),new Set(['cn:9','kr:7','kr:26']));
 assert.equal(changes.find(c=>c.id==='kr:7').after,0);
 assert.match(h.run('yellowBanner()'),/第 4 版.*3 次修改.*3 样有变化/);
 const original=h.run("blockText('kr')");
 assert.equal(h.run("rowsOf('kr').active.length"),3);
 assert.equal(h.run("rowsOf('kr').gray.length"),1);
 assert.equal(h.run("rowsOf('cn').active.length"),3);
 assert.match(h.run("blockHtml('kr')"),/data-read-message="save-order-3" data-read-part="kr:7"/);
 h.run("showPart(4,'kr:26')");
 assert.deepEqual(Array.from(h.run('orderThread.unread().map(m=>m.revision)')),[2,3]);
 assert.equal(h.run("blockText('kr')"),original);
 h.run("showPart(2,'cn:9');showPart(3,'kr:7')");noNewChanges(h);
 h.run("nextChange('kr:26',2000)");
 assert.equal(h.run('bossChanges().length'),1);
 h.run("user={uid:'another-reader'}");
 assert.equal(h.run('bossChanges().length'),3);
});
test('unread reversal remains available to review and never enters a supplier export',()=>{
 const {h}=fixture();
 h.run("nextChange('kr:26',1000);nextChange('kr:26',0)");
 assert.equal(h.run("bossChanges().find(c=>c.id==='kr:26').restored"),true);
 assert.equal(h.run("rowsOf('kr').gray.some(p=>p.id==='kr:26')"),true);
 assert.doesNotMatch(h.run("blockText('kr')"),new RegExp(h.run("product('kr:26').name")));
});
for(const role of ['owner','editor']){
 test(role+' sees a supplier reminder before saving changes or reopening, without a second prompt or handoff',async()=>{
  const {h,copies}=fixture(role);
  const reminder='如已发给供货商，请记得通知对方本次变更。';
  const text=h.run("blockText('cn')");
  assert.equal(h.run("amendmentSummary()"),'');
  h.run("setAmendment('cn:9','4',order.units['cn:9'])");
  const html=h.run("amendmentSummary()");
  assert.equal(html.split(reminder).length,2);
  assert(html.indexOf(reminder)<html.indexOf('data-act="amend-save"'));
  h.run("setAmendment('cn:9','3',order.units['cn:9'])");
  assert.equal(h.run('amendmentSummary()'),'');
  const dialogs=[];
  h.ctx.capture=spec=>{dialogs.push(spec);return false;};
  h.run('sheetRequest=capture');
  for(const edit of ['','delete peerApi.amend']){
   if(edit)h.run(edit);
   await h.run("changeOrderStage('pending')");
   assert.equal(dialogs.at(-1).body.split(reminder).length,2);
   assert.equal(dialogs.at(-1).action,'重新盘货');
   assert.equal(h.run('order.orderStage'),'finalized');
  }
  assert.equal(dialogs.length,2);
  assert.equal(h.run("blockText('cn')"),text);
  assert(!text.includes(reminder));
  assert.deepEqual(copies,[]);
 });
}

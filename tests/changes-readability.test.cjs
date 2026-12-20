'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
function fixture(role='editor'){
 const app=client(role),{h}=app;
 h.click=act=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act}}:null}});
 h.run(`releaseLocked=false;orderCat='cn';
  function nextChange(id,amount,author='other-member'){
   const previous=order,next=C.clone(order);
   next.revision++;next.mutationId='save-'+next.revision;
   next.updatedBy=author;next.updatedByName='大伟';next.quantities[id]=amount;
   peerLatest={...peerLatest,mutationId:next.mutationId,revision:peerLatest.revision+1};
   const earlier=history[0]?.revision===previous.revision?history.slice(1):[];
   acceptOrder(next,true);history=[C.clone(next),previous,...earlier];
  }
  nextChange('cn:9',3000);`);
 return app;
}
for(const role of ['owner','editor']){
 test(role+' acknowledges only the visible revision, independently of account and order',async()=>{
  const {h}=fixture(role);
  assert.match(h.run('yellowBanner()'),/第 2 版 · 大伟提交 · 1 样有变化/);
  await h.click('yellow-only');assert.equal(h.run('yellowOnly'),true);
  await h.click('yellow-ok');assert.equal(h.run('yellowOnly'),false);
  assert.equal(h.run('yellowBanner()'),'');
  h.run('seenOrderChanges.clear()');
  assert.equal(h.run('yellowBanner()'),'','the recorded acknowledgement survives a reload');
  h.run("user={uid:'another-user'}");assert.match(h.run('yellowBanner()'),/第 2 版/);
  h.run("user={uid:role};order.id=peerLatest.orderId=history[0].id=history[1].id='another-order'");
  assert.match(h.run('yellowBanner()'),/第 2 版/);
  h.run("order.id=peerLatest.orderId=history[0].id=history[1].id='count-sequence-audit'");
  assert.equal(h.run('yellowBanner()'),'');
  h.run("nextChange('cn:9',4000)");assert.match(h.run('yellowBanner()'),/第 3 版/);
  await h.click('yellow-only');
  h.run("nextChange('cn:9',5000)");assert.equal(h.run('yellowOnly'),false);
  assert.match(h.run('yellowBanner()'),/第 4 版/);
  h.run("nextChange('cn:9',6000,user.uid)");assert.equal(h.run('yellowBanner()'),'');
 });
 test(role+' change filter labels and exports all confirmed rows in this category only',async()=>{
  const {h,copies}=fixture(role),before=h.run("blockText('cn')");
  assert.equal(h.run("orderedCount('cn')"),3);
  await h.click('yellow-only');
  assert.match(h.run('yellowBanner()'),/aria-pressed="true".*看全部/);
  assert.equal(h.run("rowsOf('cn').active.length"),1);
  assert.match(h.run("blockHtml('cn')"),/仅显示本版变动。复制、分享和查看文字包含本类全部 3 样已订商品/);
  assert.match(h.run("blockHtml('kr')"),/本分类没有本版变动/);
  assert.match(h.run("blockHtml('kr')"),/本类全部 3 样已订商品/);
  await h.run("supplierExport('cn')");
  assert.deepEqual(copies,[before]);assert.match(copies[0],/辣椒段 30봉[\s\S]*鸡精 3箱/);
  h.run("nextChange('other:18',0)");await h.click('yellow-only');
  assert.equal(h.run("orderedCount('other')"),0);
  assert.match(h.run("blockHtml('other')"),/本类没有已订商品.*这次不订/);
  await h.run("supplierExport('other')");assert.match(copies[1],/\n这次不订$/);
 });
}
test('incomplete, stale or unpaired history never reports a change',()=>{
 const {h}=fixture();h.run("nextChange('cn:9',4000);globalThis.fullHistory=C.clone(history)");
 for(const edit of ["history.pop()","history[1].revision=1","history[0].revision=2","history[1].id='different'",
  "history[0].mutationId='different'","delete history[0].updatedBy","delete history[1].quantities['cn:9']",
  "delete history[1].units['cn:9']","history[1].quantities['cn:9']=null","peerLatest.mutationId='newer'"]){
  h.run('history=C.clone(fullHistory);'+edit);
  assert.equal(h.run('yellowBanner()'),'',edit);
 }
});
test('a browser storage error still allows this version to be dismissed in memory',async()=>{
 const {h}=fixture();h.run("localStorage.getItem=localStorage.setItem=()=>{throw Error('blocked')}");
 assert.match(h.run('yellowBanner()'),/第 2 版/);await h.click('yellow-ok');
 assert.equal(h.run('yellowBanner()'),'');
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

test('three unacknowledged saved amendments retain additions, cancellation and category filters',async()=>{
 const {h}=fixture('editor');
 // Reproduce 20 December with invented quantities on the existing test order.
 h.run("nextChange('kr:7',0);nextChange('kr:26',1000)");
 const changes=JSON.parse(h.run('JSON.stringify(bossChanges())'));
 assert.equal(changes.length,3);
 assert.deepEqual(new Set(changes.map(c=>c.id)),new Set(['cn:9','kr:7','kr:26']));
 assert.equal(changes.find(c=>c.id==='kr:7').after,0);
 assert.match(h.run('yellowBanner()'),/第 4 版.*3 样有变化.*只看未确认变动/);
 const original=h.run("blockText('kr')");
 await h.click('yellow-only');
 assert.equal(h.run("rowsOf('kr').active.length"),1);
 assert.equal(h.run("rowsOf('kr').gray.length"),1);
 assert.equal(h.run("rowsOf('cn').active.length"),1);
 assert.equal(h.run("blockText('kr')"),original);
 await h.click('yellow-ok');
 assert.equal(h.run('yellowBanner()'),'');
 h.run("nextChange('kr:26',2000)");
 assert.equal(h.run('bossChanges().length'),1);
 h.run("user={uid:'another-reader'}");
 assert.equal(h.run('bossChanges().length'),3);
});
test('unacknowledged reversal is marked but is not included in the supplier export',async()=>{
 const {h}=fixture();
 h.run("nextChange('kr:26',1000);nextChange('kr:26',0)");
 assert.equal(h.run("bossChanges().find(c=>c.id==='kr:26').restored"),true);
 await h.click('yellow-only');
 assert.equal(h.run("rowsOf('kr').gray.some(p=>p.id==='kr:26')"),true);
 assert.doesNotMatch(h.run("blockText('kr')"),new RegExp(h.run("product('kr:26').name")));
});

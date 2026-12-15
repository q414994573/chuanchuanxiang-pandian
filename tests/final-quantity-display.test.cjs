'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
for(const role of ['owner','editor']){
 test(role+' finalized review and search distinguish a skipped product from one head of lettuce',()=>{
  const {h}=client(role);
  h.run("order.quantities['kr:3']=0;order.units['kr:3']='통'");
  const row=()=>h.run("searchInput(product('kr:3'),'qty')");
  assert.match(row(),/class="final-quantity-status">不订</);assert.match(row(),/aria-label="양상추 订货数量，不订"/);
  assert.doesNotMatch(row(),/통|—/);assert.match(h.run("searchHotCard(product('kr:3'),0,false)"),/订货：不订</);
  h.run("order.quantities['kr:3']=1000");assert.match(row(),/>1통</);assert.doesNotMatch(row(),/不订/);
  h.run("order.quantities['kr:3']=1250");assert.match(row(),/>1\.25통</);
  h.run("peerViewing=false;order.quantities['kr:3']=0");
  assert.match(row(),/不订/);assert.doesNotMatch(row(),/통|data-act=|<select/);
  h.run("delete order.quantities['kr:3']");assert.match(row(),/待核对/);assert.doesNotMatch(row(),/不订/);
 });
 test(role+' editing a final distinguishes an explicit cancellation from an unfinished amendment',()=>{
  const {h}=client(role);
  h.run("order.quantities['kr:3']=1000;order.units['kr:3']='통';setAmendment('kr:3','','통')");
  const label=()=>h.run("finalQuantityDisplay(product('kr:3')).label");
  assert.equal(label(),'待填写');assert.equal(h.run('amendLocked()'),true);
  h.run("setAmendment('kr:3','0','통')");assert.equal(label(),'不订');
  h.run("setAmendment('kr:3','2','통')");assert.equal(label(),'2통');
  assert.equal(h.run("order.quantities['kr:3']"),1000);
 });
 test(role+' draft blanks and pending items never receive the final skipped label',()=>{
  const {h}=client(role);h.run("order=null;draft.status='draft';draft.seen={};draft.items['kr:3'].decision='pending';draft.items['kr:3'].quantity='';draft.deferred={}");
  const markup=()=>h.run("searchInput(product('kr:3'),'qty')+searchHotCard(product('kr:3'),0,false)");
  assert.doesNotMatch(markup(),/不订/);assert.match(markup(),/未填写/);
  h.run("draft.deferred['kr:3']=true");assert.match(markup(),/待定/);assert.doesNotMatch(markup(),/不订/);
 });
 test(role+' scoped count and search show the same unambiguous decision without changing the draft',()=>{
  const {h}=client(role);
  h.run("order=null;draft.status='draft';draft.scope=['kr'];draft.seen={};draft.deferred={};keypad=false;screen='count';viewCat='kr';draft.items['kr:3'].decision='pending';draft.items['kr:3'].quantity=''");
  const count=()=>h.run("countCell(product('kr:3'),draft.catalog.findIndex(p=>p.id==='kr:3'),'qty')");
  const search=()=>h.run("searchInput(product('kr:3'),'qty')");
  const check=status=>{
   const before=h.run('JSON.stringify(draft)');
   for(const cell of [count(),search()]){
    assert.ok(cell.includes('>'+status+'</span>'));
    assert.doesNotMatch(cell,/통|单位未定/);
   }
   assert.ok(h.run("searchHotCard(product('kr:3'),0,false)").includes('订货：'+status));
   assert.equal(h.run('JSON.stringify(draft)'),before);
  };
  assert.equal(h.run('searchScope()'),'本单范围 · 韩国');
  assert.equal(h.run("labelFor(product('kr:3'),'qty','')"),'양상추 已清空数量');
  assert.match(h.run('countGapButtons()'),/下一个未完成项/);
  check('未盘');
  h.run("draft.deferred['kr:3']=true");check('待定');
  assert.equal(h.run("deferredBadge('kr:3',true)"),'');
  h.run("draft.items['kr:3'].decision='order';draft.items['kr:3'].quantity='3'");
  assert.match(h.run("deferredBadge('kr:3',true)"),/待定 · 保留原值/);
  assert.match(count(),/>3<.*>통</);assert.match(search(),/>3<.*>통</);
  assert.match(h.run("searchHotCard(product('kr:3'),0,false)"),/待定 · 保留原值 3통/);
  h.run("delete draft.deferred['kr:3'];draft.items['kr:3'].decision='skip';draft.items['kr:3'].quantity=''");
  check('不订');
  h.run("keypad=true;pos=draft.catalog.findIndex(p=>p.id==='kr:3');field='qty';editId='kr:3';editField='qty';editRaw='';textMode=true");
  for(const cell of [count(),search()])assert.match(cell,/<input [^>]*value=""/);
  assert.equal(h.run("draft.items['kr:3'].decision"),'skip');
 });
}
test('independent standby displays an online-only notice without installation and cache controls',()=>{
 const {h}=client('owner');
 h.run("location.hostname='q414994573.github.io'");
 assert.match(h.run("moreHtml()"),/添加到手机桌面/);
 assert.match(h.run("toolsHealth()"),/主站应急入口.*独立备用站需要单独登录.*id="cache-health"/);
 h.run("location.hostname='ccx-standby-414994573.pages.dev'");
 const html=h.run("moreHtml()");
 assert.match(html,/独立备用站使用说明/);assert.match(html,/未同步的输入仍留在原入口/);
 assert.doesNotMatch(html,/添加到手机桌面|添加到主屏幕/);
 assert.match(h.run("toolsHealth()"),/仅供在线使用，不提供离线安装/);
 assert.doesNotMatch(h.run("toolsHealth()"),/id="cache-health"/);
});

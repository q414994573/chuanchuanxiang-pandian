'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
for(const role of ['owner','editor']){
 test(role+' finalized review and search distinguish a skipped product from one head of lettuce',()=>{
  const {h}=client(role);
  h.run("order.quantities['kr:3']=0;order.units['kr:3']='통'");
  const row=()=>h.run("searchInput(product('kr:3'),'qty')");
  assert.match(row(),/class="final-quantity-status">未订</);assert.match(row(),/aria-label="양상추 订货数量，未订"/);
  assert.doesNotMatch(row(),/통|—/);assert.match(h.run("searchHotCard(product('kr:3'),0,false)"),/订货：未订</);
  h.run("order.quantities['kr:3']=1000");assert.match(row(),/>1통</);assert.doesNotMatch(row(),/未订/);
  h.run("order.quantities['kr:3']=1250");assert.match(row(),/>1\.25통</);
  h.run("peerViewing=false;order.quantities['kr:3']=0");
  assert.match(row(),/未订/);assert.doesNotMatch(row(),/통|data-act=|<select/);
  h.run("delete order.quantities['kr:3']");assert.match(row(),/待核对/);assert.doesNotMatch(row(),/未订/);
 });
 test(role+' editing a final distinguishes an explicit cancellation from an unfinished amendment',()=>{
  const {h}=client(role);
  h.run("order.quantities['kr:3']=1000;order.units['kr:3']='통';setAmendment('kr:3','','통')");
  const label=()=>h.run("finalQuantityDisplay(product('kr:3')).label");
  assert.equal(label(),'待填写');assert.equal(h.run('amendLocked()'),true);
  h.run("setAmendment('kr:3','0','통')");assert.equal(label(),'未订');
  h.run("setAmendment('kr:3','2','통')");assert.equal(label(),'2통');
  assert.equal(h.run("order.quantities['kr:3']"),1000);
 });
 test(role+' draft blanks and pending items never receive the final skipped label',()=>{
  const {h}=client(role);h.run("order=null;draft.status='draft';draft.seen={};draft.items['kr:3'].decision='pending';draft.items['kr:3'].quantity='';draft.deferred={}");
  const markup=()=>h.run("searchInput(product('kr:3'),'qty')+searchHotCard(product('kr:3'),0,false)");
  assert.doesNotMatch(markup(),/未订/);assert.match(markup(),/未填写/);
  h.run("draft.deferred['kr:3']=true");assert.match(markup(),/待定/);assert.doesNotMatch(markup(),/未订/);
 });
}

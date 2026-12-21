'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const choices=require('../cloud/unit-options.cjs').choices;
function session(id,role,page){
 const {h}=client(role);
 Object.assign(h.ctx,{id,page});
 h.run(`
  releaseLocked=false;order=null;cloudReady=true;cloudPhase='saved';
  draft=Core().create(source,'2026-12-21','count-test-special-units');
  draft.scope=['kr','cn','other','drinks'];draft.seen={};draft.ackWrong={};
  for(const p of draft.catalog){
   if(p.id===id)continue;
   if(!draft.items[p.id].unit)Core().edit(draft,p.id,'unit',C.units.choices[p.id][0][0]);
   Core().edit(draft,p.id,'quantity','1');Core().finish(draft,p.id,false);draft.seen[p.id]=true;
  }
  screen=page;pos=draft.catalog.findIndex(p=>p.id===id);field='qty';
  orderCat=viewCat=Flow.catOf(draft.catalog[pos]);query=Flow.largeName(draft.catalog[pos]);
  peerLatest=peerBase={orderId:draft.id,localId:draft.id,date:draft.date,stage:'draft',revision:1,mutationId:'fake-entry',draft:C.clone(draft)};
  function openTest(){if(page==='order')openOrderKey(id);else openCount(pos,'qty');}
  function key(k){if(page==='order')typeOrderKey(k);else typeKey(k);}
  function finishTest(){if(page==='order')advanceOrder();else nextCell();}
  function payload(){
   const snapshot=C.clone(draft);
   for(const p of snapshot.catalog)Core().finish(snapshot,p.id,snapshot.items[p.id].decision!=='order');
   snapshot.status='reviewed';return C.submission(snapshot,Core(),source);
  }
  openTest();
 `);
 return h;
}
for(const [id,units] of Object.entries(choices))for(const [unit] of units){
 for(const page of ['count','order'])for(const role of ['owner','editor']){
  test(role+' '+page+' '+id+' '+unit+' rejects a digit before unit selection, then saves exactly 5',()=>{
   const h=session(id,role,page);h.ctx.unit=unit;
   assert.equal(h.run('draft.items[id].unit')||'','');
   assert.doesNotMatch(h.run("page==='count'?countPad():orderPad()"),/data-act="(plus|minus|zero|mode)"|本次不订/);
   try{h.run("key('1')");}catch(err){assert.match(err.message,/单位/);}
   assert.equal(h.run('draft.items[id].quantity'),'');
   if(page==='order')assert.equal(h.run('editRaw'),'');
   h.run("selectUnit(id,'qty',unit);key('5');finishTest()");
   const item=JSON.parse(h.saved.get(h.run('KEY'))).draft.items[id];
   assert.equal(item.unit,unit);assert.equal(item.quantity,'5');
   assert.equal(h.run('seen(id)'),true);
   const payload=h.run('payload()');
   assert.equal(payload.quantities[id],5000);assert.equal(payload.units[id],unit);
   assert.equal(Object.values(payload.quantities).filter(Boolean).length,h.run('draft.catalog.length'));
  });
 }
 for(const amount of ['5','12','1.5']){
  test(id+' '+unit+' gray row restores the entire '+amount+' only with the same unit',()=>{
   const h=session(id,'owner','order');Object.assign(h.ctx,{unit,amount,other:units.find(([u])=>u!==unit)[0]});
   h.run(`selectUnit(id,'qty',unit);for(const k of amount)key(k);closePad();openTest();
    for(const k of amount)key('del');closePad()`);
   assert.equal(h.run('restorableQty(id)'),amount);
   h.run('restoreLine(id)');assert.equal(h.run('qtyOf(id)'),amount);
   h.run(`openTest();for(const k of amount)key('del');closePad();selectUnit(id,'qty',other)`);
   assert.equal(h.run('restorableQty(id)'),'');assert.match(h.run("blockHtml(orderCat)"),/重新填写/);
   h.run("selectUnit(id,'qty',unit);selectUnit(id,'qty',other);restoreLine(id)");
   assert.equal(h.run('keypad&&editId'),id);assert.equal(h.run('editRaw'),'');
   assert.equal(h.run('draft.items[id].quantity'),'');
   h.run("key('3');finishTest()");
   const payload=h.run('payload()');assert.equal(payload.quantities[id],3000);assert.equal(payload.units[id],h.ctx.other);
  });
 }
}
test('a display-only number cannot be confirmed as a blank, and another draft never inherits a removed quantity',()=>{
 const h=session('cn:45','editor','order');
 h.run("selectUnit(id,'qty','봉');editRaw='1';advanceOrder()");
 assert.equal(h.run('keypad&&editId'),'cn:45');
 assert.equal(h.run('draft.items[id].decision'),'pending');assert.equal(h.run('seen(id)'),false);
 h.run("editRaw='';key('7');key('del');closePad();draft.id='count-other-order'");
 assert.equal(h.run('restorableQty(id)'),'');
});

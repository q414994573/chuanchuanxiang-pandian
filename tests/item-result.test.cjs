'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client,Core,source}=require('./order-audit/fixture.cjs');
const T=require('../redesign-preview/trace.cjs');
const {filterTrace}=require('../redesign-preview/trace-filter.cjs');
const result=require('../redesign-preview/item-result.cjs');
const full=()=>({...Core.create(source,'2026-12-13','count-roles'),scope:['kr','cn','other','drinks'],seen:{},deferred:{}});
const users={a:'大伟',b:'于姐',c:'老板娘'};
function save(prev,uid,id,value){
 const d=Core.clone(prev);
 if(value==='hold')d.deferred[id]=true;
 else{
  delete d.deferred[id];
  Core.edit(d,id,value==='skip'?'decision':'quantity',value);
 }
 T.record(prev,d,Core,uid,users[uid]);return d;
}
const expected={skip:'不订',hold:'待定','2':'已订','0.5':'已订','0':'未盘','1.':'未盘','0.':'未盘','':'未盘'};
for(const id of ['kr:7','cn:4','other:5','other:18'])test(id+' two consecutive decisions across all three accounts and eight inputs',()=>{
 const d=full();d.catalog=d.catalog.filter(p=>p.id===id);d.items={[id]:d.items[id]};
 let n=0;
 for(const [x,xStatus] of Object.entries(expected))for(const [y,yStatus] of Object.entries(expected)){
  for(const u of Object.keys(users))for(const v of Object.keys(users)){
   const first=save(d,u,id,x),last=save(first,v,id,y);
   assert.equal(result.current(first,id),xStatus);
   const wanted=yStatus==='未盘'?null:(x===y?u:v);
   const row=filterTrace(last,Core,{status:yStatus}).rows;
   assert.equal(row.length,1);
   assert.equal(row[0].owner?.u??null,wanted);
   assert.equal(result.complete(last,id),['已订','不订'].includes(yStatus));
   for(const user of Object.keys(users)){
    const r=filterTrace(last,Core,{user,status:yStatus});
    assert.equal(r.rows.length,+(user===wanted));
   }
   n++;
  }
 }
 assert.equal(n,576);
});
test('selected person, current result and history are not interchangeable',()=>{
 let d=full();
 for(const op of [['b','kr:4','2'],['a','kr:4','skip'],['b','kr:7','skip'],['b','cn:4','skip'],['b','cn:21','skip'],['c','cn:21','2'],['b','other:18','skip'],['b','other:18','3'],['b','other:18','skip'],['b','kr:5','2'],['a','kr:5','hold'],['b','kr:3','hold']])d=save(d,...op);
 const where={user:'b',userName:'于姐',status:'不订'};
 const r=filterTrace(d,Core,where);
 assert.deepEqual(r.rows.map(x=>x.p.id),['kr:7','cn:4','other:18']);
 assert.deepEqual(r.categories.map(c=>c[2]),[3,1,1,0,1]);
 assert.deepEqual(filterTrace(d,Core,{...where,status:'待定'}).rows.map(x=>x.p.id),['kr:3']);
 assert.deepEqual(filterTrace(d,Core,{...where,tab:3}).rows.map(x=>x.p.id),['other:18']);
 const time=filterTrace(d,Core,{...where,tab:1});
 assert.deepEqual(time.categories.map(c=>c[2]),[4,1,2,0,1]);
 assert.equal(time.timeline.length,5);
 assert(time.timeline.every(e=>e.u==='b'&&e.b==='不订'));
 assert.equal(filterTrace(d,Core,{...where,tab:1,query:'蒜'}).timeline.length,0);
 // An inconsistent current value must not be credited to the most recent known editor.
 Core.edit(d,'kr:7','quantity','7');
 assert.equal(filterTrace(d,Core,{...where,status:'已订',query:'大葱'}).rows.length,0);
 assert.equal(filterTrace(d,Core,{query:'大葱'}).rows[0].owner,null);
});
test('count, progress dots, review count, draft order and trace agree on an independently labelled cart',()=>{
 const {h}=client();const d=full();
 for(const p of d.catalog)Core.edit(d,p.id,'decision','skip');
 const scenarios=[
  ['kr:3','1.','통','未盘'],['kr:4','0','봉','未盘'],['kr:5','0.','통','未盘'],
  ['kr:7','0.5','단','已订'],['cn:3','1','  ','未盘'],['cn:4','1.1111','봉','未盘'],
  ['cn:45','2','','未盘'],['other:11','2','无效','未盘'],['other:18','2','박스','待定'],
  ['other:19','0.25','박스','已订'],['other:20','1000001','박스','未盘']
 ];
 for(const [id,q,unit,state] of scenarios){
  Core.edit(d,id,'quantity',q);Core.edit(d,id,'unit',unit);
  if(state==='待定')d.deferred[id]=true;
 }
 h.ctx.rowsForAudit=d;
 h.run('order=null;draft=rowsForAudit;screen="count";peerBase=peerLatest=null;amendment=null;viewCat="kr";');
 for(const [id,,,s] of scenarios){
  h.ctx.rowId=id;
  assert.equal(h.run('seen(rowId)'),s==='已订',id);
  assert.equal(h.run('progressSeen(rowId)'),s==='已订',id);
  assert.equal(h.run('confirmedOrderRow(product(rowId))'),s==='已订',id);
  assert.ok(filterTrace(d,Core,{status:s}).rows.some(r=>r.p.id===id),id);
 }
 assert.match(h.run('draftDockContent()'),/已盘 142\/151 · 8 项未盘 · 1 项待定/);
 assert.match(h.run('countGapButtons()'),/未完成 · 9/);
 assert.equal(h.run('allSeen()'),false);
 assert.deepEqual(Array.from(h.run("['kr','cn','other','drinks'].map(orderedCount)")),[1,0,0,1]);
 assert.equal(filterTrace(d,Core,{status:'不订'}).rows.length,140);
});
test('final-order edits never inflate category counts or change the saved result',()=>{
 const {h}=client();
 const snapshot=h.run('order.snapshot'),n=h.run("orderedCount('cn')");
 for(const [q,valid,delta] of [['1.',false,-1],['0.',false,-1],['',false,-1],['0.5',true,0],['0',false,-1],['2',true,0]]){
  h.ctx.q=q;
  h.run("setAmendment('cn:9',q,order.units['cn:9'])");
  assert.equal(h.run("confirmedOrderRow(product('cn:9'))"),valid);
  assert.equal(h.run("orderedCount('cn')"),n+delta);
  assert.match(h.run('orderCats()'),new RegExp('中国 '+(n+delta)+'样'));
  assert.equal(h.run("order.quantities['cn:9']"),2000);
  assert.equal(h.run('order.snapshot'),snapshot);
  assert.equal(h.run('amendLocked()'),q!=='2');
 }
});
test('hot cards, saved values and initially listed orders respect held quantities',()=>{
 const {h}=client();const d=full();
 Core.edit(d,'kr:7','quantity','3');d.deferred['kr:7']=true;
 Core.edit(d,'kr:4','quantity','1.');Core.edit(d,'kr:3','quantity','0.5');
 h.ctx.cart=d;h.run("order=null;draft=cart;screen='order';orderCat='kr';query='';searchActivity.clear()");
 const hot=id=>h.run("searchHotCard(product('"+id+"'),0,false)");
 assert.match(hot('kr:7'),/待定 · 保留原值 3단/);assert.doesNotMatch(hot('kr:7'),/订货：3단/);
 assert.match(hot('kr:4'),/订货：待核对/);assert.match(hot('kr:3'),/订货：0\.5통/);
 const picks=h.run('orderSearchHome()');
 assert.match(picks,/data-id="kr:3"/);assert.doesNotMatch(picks,/data-id="kr:(4|7)"/);
 assert.equal(d.items['kr:7'].quantity,'3');
});

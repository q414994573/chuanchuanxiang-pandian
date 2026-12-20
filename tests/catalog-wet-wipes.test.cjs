'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const Core=require('../count-core.js');
const Cloud=require('../cloud/core.cjs');
const Flow=require('../redesign-preview/count-flow.cjs');
const Search=require('../redesign-preview/search.cjs');
const Recovery=require('../redesign-preview/recovery.cjs');
const Stats=require('../redesign-preview/stats-data.cjs');
const Trace=require('../redesign-preview/trace.cjs');
const {filterTrace}=require('../redesign-preview/trace-filter.cjs');
const previous=require('../catalog-v150.json'),latest=require('../current-order.json');
const id='kr:67',wipes=latest.products.find(p=>p.id===id);

test('the 151-item catalog adds only wet wipes to Korean food',()=>{
 assert.equal(createHash('sha256').update(readFileSync(require.resolve('../catalog-v150.json'))).digest('hex'),
  'e3b77a97dbd154f58f68ab58b0777876acc2a0b743a46aef03e41dc7a41136d2');
 assert.equal(latest.products.length,151);
 assert.deepEqual(latest.products.filter(p=>p.id!==id),previous.products);
 assert.deepEqual(wipes,{id,cat:'kr',category:'韩国食品',row:67,name:'물티슈',stock:null,order:null,unit:'박스',hasStock:true,alias:'湿巾'});
 assert.equal(Flow.catOf(wipes),'kr');
 assert.deepEqual(Flow.countFields(wipes),Flow.countFields(latest.products.find(p=>p.id==='kr:66')));
 assert.deepEqual(latest.products.slice(52,55).map(p=>p.id),['kr:66',id,'cn:3']);
 assert.equal(Flow.largeName(wipes),'물티슈');
 assert.equal(Flow.smallName(wipes),'湿巾');
});
for(const term of ['물티슈','물 티슈','湿巾','ㅁㅌㅅ']){
 test('wipes search and category selection: '+term,()=>{
  const hits=Search.createIndex(latest.products).find(term);
  assert(hits.has(id));
  assert(Search.matches(wipes,term));
  const counts=Flow.searchHitCounts(latest.products,p=>hits.has(p.id));
  assert.equal(counts.kr,1);
  // Other suppliers can have matches for the same two initials.
  if(term!=='ㅁㅌㅅ')assert.equal(Flow.searchCatChoice(counts,'drinks'),'kr');
  assert(!Search.createIndex(previous.products).find(term).has(id));
 });
}
function submit(source,date,scope,quantity=''){
 const d=Core.create(source,date,'count-wipes-'+date);
 d.scope=scope;
 Core.edit(d,'cn:45','unit','봉');Core.edit(d,'other:11','unit','세트');
 for(const p of d.catalog){
  if(!Core.inScope(d,p))continue;
  const order=p.id===id&&quantity!=='';
  if(order)Core.edit(d,id,'quantity',quantity);
  Core.finish(d,p.id,!order);
 }
 d.status='reviewed';
 const snapshot=JSON.stringify(d),order={...Cloud.submission(d,Core,latest),id:d.id,revision:1,orderStage:'finalized'};
 assert.equal(order.snapshot,snapshot);
 return order;
}

test('150 snapshots round-trip without wipes, amended 151 quantities count once, outside is distinct from skipped',()=>{
 const old=submit(previous,'2026-12-16',['kr']);
 const first=submit(latest,'2026-12-17',['kr'],'1');
 const amended={...first,revision:2,quantities:{...first.quantities,[id]:2000}};
 const skipped=submit(latest,'2026-12-18',['kr']);
 const outside=submit(latest,'2026-12-19',['drinks']);
 const oldBefore=JSON.stringify(old);
 assert.equal(Recovery.fromOrder(old,latest).draft.items[id],undefined);
 assert.equal(Recovery.fromOrder(amended,latest).draft.items[id].quantity,'2');
 assert.equal(Recovery.fromOrder(amended,latest).draft.items[id].unit,'박스');
 assert.equal(Recovery.fromOrder(skipped,latest).draft.items[id].decision,'skip');
 assert.equal(Recovery.fromOrder(outside,latest).draft.items[id].decision,'pending');
 const report=Stats.report([amended,old,first,outside,skipped],latest.products,old.date,outside.date);
 const row=report.items.find(r=>r.p.id===id);
 assert.deepEqual([...row.present],[first.date,skipped.date,outside.date]);
 assert.deepEqual([...row.coverage],[first.date,skipped.date]);
 assert.deepEqual([...row.dates],[first.date]);
 assert.equal(row.units.get('박스').sum,2000);
 assert.equal(JSON.stringify(old),oldBefore);
 assert.throws(()=>Recovery.fromOrder({...first,units:{...first.units,[id]:'개'}},latest));
});

test('amendment history identifies wipes by Chinese and Korean names, carries the box unit',()=>{
 const before=Core.create(latest,'2026-12-17','count-wipes-trace');
 before.scope=['kr'];
 Core.edit(before,id,'quantity','1');Core.finish(before,id);
 const next=Core.clone(before);Core.edit(next,id,'quantity','2');Core.finish(next,id);
 Trace.record(before,next,Core,'a','甲','amend');
 for(const query of ['물티슈','湿巾']){
  const {timeline,names}=filterTrace(next,Core,{tab:1,category:'kr',query});
  assert.deepEqual(timeline.map(e=>[e.id,e.a,e.b]),[[id,'1박스','2박스']]);
  assert.match(names.get(id),/물티슈.*湿巾/);
 }
});

test('historic bag snapshots remain valid and separate from box orders in reports',()=>{
 const oldSource=require('../catalog-v151-bag.json');
 const old=submit(oldSource,'2026-12-20',['kr'],'1');
 const box=submit(latest,'2026-12-21',['kr'],'1');
 const before=JSON.stringify(old);
 assert.equal(Recovery.fromOrder(old,latest).draft.items[id].unit,'봉');
 assert.equal(Recovery.fromOrder(box,latest).draft.items[id].unit,'박스');
 const report=Stats.report([old,box],latest.products,old.date,box.date);
 const row=report.items.find(r=>r.p.id===id);
 assert.equal(row.units.get('봉').sum,1000);
 assert.equal(row.units.get('박스').sum,1000);
 assert.equal(JSON.stringify(old),before);
 const {check}=require('../validator/check.cjs');
 for(const order of [old,box]){
  const proof=check({body:order.snapshot,stage:'finalized',localId:order.id,revision:1,mutationId:'audit-1234567',date:order.date});
  assert.equal(proof.units[id],order.units[id]);
 }
});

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
const previous=require('../catalog-v149.json'),latest=require('../catalog-v150.json');
const id='other:25',coffee=latest.products.find(p=>p.id===id);

test('the 150-item catalog adds only boxed coffee to other goods, just before the drinks',()=>{
 assert.equal(createHash('sha256').update(readFileSync(require.resolve('../catalog-v149.json'))).digest('hex'),
  'b266f9d93664bb78bec2fab683fd3c2166f6d0fd756011fd677e816017c37e2b');
 assert.equal(latest.products.length,150);
 assert.deepEqual(latest.products.filter(p=>p.id!==id),previous.products);
 assert.deepEqual(coffee,{id,cat:'other',category:'其他商品',row:25,name:'커피',stock:null,order:null,unit:'박스',hasStock:false,alias:'咖啡'});
 assert.equal(Flow.catOf(coffee),'other');
 assert.deepEqual(Flow.countFields(coffee),['qty']);
 assert.deepEqual(latest.products.slice(-7,-4).map(p=>p.id),['other:24',id,'other:18']);
 assert.equal(Flow.largeName(coffee),'커피');
 assert.equal(Flow.smallName(coffee),'咖啡');
});
for(const term of ['커피','커 피','咖啡','ㅋㅍ']){
 test('coffee search and category selection: '+term,()=>{
  const hits=Search.createIndex(latest.products).find(term);
  assert(hits.has(id));
  assert(Search.matches(coffee,term));
  const counts=Flow.searchHitCounts(latest.products,p=>hits.has(p.id));
  assert.equal(counts.other,1);
  // Other suppliers can have matches for the same two initials.
  if(term!=='ㅋㅍ')assert.equal(Flow.searchCatChoice(counts,'drinks'),'other');
  assert(!Search.createIndex(previous.products).find(term).has(id));
 });
}
function submit(source,date,scope,quantity=''){
 const d=Core.create(source,date,'count-coffee-'+date);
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

test('149 snapshots round-trip without coffee, amended 150 quantities count once, outside is distinct from skipped',()=>{
 const old=submit(previous,'2026-12-16',['other']);
 const first=submit(latest,'2026-12-17',['other'],'1');
 const amended={...first,revision:2,quantities:{...first.quantities,[id]:2000}};
 const skipped=submit(latest,'2026-12-18',['other']);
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

test('amendment history identifies coffee by Chinese and Korean names, carries the box unit',()=>{
 const before=Core.create(latest,'2026-12-17','count-coffee-trace');
 before.scope=['other'];
 Core.edit(before,id,'quantity','1');Core.finish(before,id);
 const next=Core.clone(before);Core.edit(next,id,'quantity','2');Core.finish(next,id);
 Trace.record(before,next,Core,'a','甲','amend');
 for(const query of ['커피','咖啡']){
  const {timeline,names}=filterTrace(next,Core,{tab:1,category:'other',query});
  assert.deepEqual(timeline.map(e=>[e.id,e.a,e.b]),[[id,'1박스','2박스']]);
  assert.match(names.get(id),/커피.*咖啡/);
 }
});

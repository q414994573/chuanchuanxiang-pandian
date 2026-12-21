'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {Core,source,client}=require('./order-audit/fixture.cjs');
const Cloud=require('../cloud/core.cjs');
const Flow=require('../redesign-preview/count-flow.cjs');
const Search=require('../redesign-preview/search.cjs');
const Thread=require('../redesign-preview/thread-model.cjs');
const aliases=require('../redesign-preview/aliases.json');
const id='kr:68',wet='kr:67',orderId='count-kimchi-test',date='2026-12-21';

test('the 152-item release adds only 김치 and retains the exact prior catalog',()=>{
 const previous=readFileSync(require.resolve('../catalog-v151.json'));
 assert.equal(createHash('sha256').update(previous).digest('hex'),'a5614dfe83bdf448064147eb1c03a6227662aa1131d49868d4e05303ea1e7108');
 assert.deepEqual(source.products.filter(p=>p.id!==id),JSON.parse(previous).products);
 assert.equal(source.products.length,152);
 assert.equal(source.products.filter(p=>p.cat==='kr').length,55);
 assert.deepEqual(source.products.find(p=>p.id===id),{id,cat:'kr',category:'韩国食品',row:68,name:'김치',stock:null,order:null,unit:'박스',hasStock:true,alias:'泡菜'});
});

test('김치 is a stock and order item in Korean foods, searchable in both languages',()=>{
 const d=Core.create(source,date,orderId),pos=Flow.indexById(d.catalog,id),p=d.catalog[pos];
 assert.equal(d.catalog[pos-1].id,wet);
 assert.deepEqual([Flow.catOf(p),Flow.largeName(p),Flow.smallName(p),Flow.countFields(p)],['kr','김치','泡菜',['stock','qty']]);
 assert.deepEqual([d.items[id].stockUnit,d.items[id].unit,d.items[id].quantity],['박스','박스','']);
 const names=new Map(aliases.items.map(row=>[row.id,row.aliases]));
 const index=Search.createIndex(d.catalog,p=>names.get(p.id));
 for(const query of ['김치','泡菜','韩国泡菜','辣白菜'])assert.deepEqual([...index.find(query)],[id],query);
});

function confirmed(catalog,scope,qty,revision=1){
 const d=Core.create(catalog,date,orderId);
 d.scope=scope;
 for(const p of d.catalog){
  if(!Core.inScope(d,p))continue;
  if(p.id===id)Core.edit(d,id,'stock','1');
  if(p.id===id&&qty)Core.edit(d,id,'quantity',String(qty));
  Core.finish(d,p.id,p.id!==id||!qty);
 }
 d.status='reviewed';
 return {...Cloud.submission(d,Core,source),revision,orderStage:'finalized',
  updatedBy:'tester',updatedByName:'大伟',mutationId:'kimchi-test-'+revision};
}
test('both previous catalogues keep their own wipes unit and no extra item on review',()=>{
 for(const [catalog,unit] of [[require('../catalog-v151.json'),'박스'],[require('../catalog-v151-bag.json'),'봉']]){
  const result=confirmed(catalog,['kr'],0);
  assert.equal(result.units[wet],unit);
  assert.equal(Object.keys(result.quantities).length,151);
  assert(!Object.hasOwn(result.quantities,id));
  assert(!Object.hasOwn(result.units,id));
  assert.deepEqual(JSON.parse(result.snapshot).catalog,Core.create(catalog,date,orderId).catalog);
 }
});
test('Korean only and full counts keep inventory separate and report every 김치 revision in boxes',()=>{
 for(const scope of [['kr'],Flow.CATS.map(([cat])=>cat)]){
  const versions=[0,2,3,0].map((qty,i)=>confirmed(source,scope,qty,i+1)).reverse();
  assert.equal(JSON.parse(versions[2].snapshot).items[id].stock,'1');
  assert.equal(versions[2].quantities[id],2000);
  const model=Thread.build({...versions[0],id:orderId},versions);
  assert.deepEqual(model.messages.slice(1).flatMap(m=>m.edits.map(e=>[e.label,e.sub,e.previous,e.next])),[
   ['김치','泡菜','不订','2박스'],['김치','泡菜','2박스','3박스'],['김치','泡菜','3박스','不订']
  ]);
 }
 const excluded=confirmed(source,['cn'],2);
 assert.equal(excluded.quantities[id],0);
 assert.equal(JSON.parse(excluded.snapshot).items[id].decision,'pending');
});
test('copy and share send the same Korean line only to the right supplier and flag cancellations',async()=>{
 const {h,copies}=client(),shares=[];
 h.ctx.navigator.share=async({text})=>shares.push(text);
 h.run('order.quantities["kr:68"]=2000;orderBase=C.clone(order);baseQty={...order.quantities}');
 await h.run('supplierExport("kr")');
 await h.run('supplierExport("kr",true)');
 assert.deepEqual(shares,copies);
 assert.deepEqual(copies[0].split('\n').filter(line=>line.includes('김치')),['김치 2박스']);
 assert.doesNotMatch(h.run('blockText("cn")'),/김치|泡菜/);
 h.run('order.quantities["kr:68"]=0;order.revision++;orderBase=C.clone(order);baseQty={...order.quantities}');
 assert.match(h.run('dispatchCategoryHtml("kr")'),/김치.*2박스 → 不订/);
 assert.doesNotMatch(h.run('blockText("kr")'),/김치/);
});

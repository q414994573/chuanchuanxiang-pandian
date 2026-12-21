'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Core=require('../count-core.js'),Cloud=require('../cloud/core.cjs'),Flow=require('../redesign-preview/count-flow.cjs'),Search=require('../redesign-preview/search.cjs');
const source=require('../current-order.json'),legacy=require('../catalog-legacy.json');
const rows=[['kr:68','김치','박스'],['kr:67','물티슈','박스'],['kr:65','부추','단'],['kr:66','청양고추','봉'],['cn:94','馄饨','箱'],['cn:92','곤약말이（魔芋结）','봉'],['cn:93','날치알복주머니（飞鱼籽福袋）','봉'],['kr:64','무우','개'],['cn:89','郫县豆瓣酱','个'],['cn:90','갈비살','봉'],['cn:91','甜面酱','袋'],['kr:63','칼국수면','봉'],['kr:59','고추장(1kg)','개'],['kr:60','마늘쫑','단'],['kr:61','스위트칠리소스','병'],['kr:62','재래식 된장(1kg)','개'],['cn:85','酸菜','包'],['cn:86','榨菜','包'],['cn:87','冻豆角','包'],['cn:88','味精（1kg）','包']];
test('all legacy rows unchanged, current size, unique additions and correct categories',()=>{assert.deepEqual(source.products.filter(p=>legacy.products.some(old=>old.id===p.id)),legacy.products);assert.equal(source.products.length,152);assert.equal(new Set(source.products.map(p=>p.id)).size,152);assert.equal(source.products.filter(p=>p.cat==='kr').length,55);assert.equal(source.products.filter(p=>p.cat==='cn').length,76);});
for(const [id,name,unit] of rows)test(`${id} uses normal inventory, quantity, units, completion, export and lock`,()=>{
 const d=Core.create(source,'2026-10-27','count-expansion');const p=d.catalog.find(p=>p.id===id);assert.equal(p.name,name);assert.equal(p.unit,unit);assert.equal(p.cat,id.split(':')[0]);assert.equal(p.hasStock,true);assert.equal(d.items[id].stockUnit,unit);assert.equal(d.items[id].stock,'');assert.equal(d.items[id].decision,'pending');assert.equal(Core.complete(d,p),false);
 Core.edit(d,id,'stock','0');Core.edit(d,id,'quantity','2');assert.equal(Core.complete(d,p),false);Core.finish(d,id);assert.equal(Core.complete(d,p),true);assert.equal(d.items[id].stock,'0');
 for(const q of d.catalog)if(q.id!==id){if(q.id==='cn:45')Core.edit(d,q.id,'unit','봉');if(q.id==='other:11')Core.edit(d,q.id,'unit','세트');Core.finish(d,q.id,true);}d.status='reviewed';const payload=Cloud.submission(d,Core,source);assert.equal(payload.quantities[id],2000);assert.equal(payload.units[id],unit);assert.equal(Object.keys(payload.quantities).length,152);assert.throws(()=>Core.edit(d,id,'quantity','3'));assert.equal(Core.validate(JSON.parse(payload.snapshot),source),true);
});
test('old drafts and finalized snapshots remain valid and byte-for-byte unchanged',()=>{for(const status of ['draft','reviewed']){const d=Core.create(legacy,'2026-10-26','count-legacy');if(status==='reviewed')for(const p of d.catalog)Core.finish(d,p.id,true);d.status=status;const before=JSON.stringify(d);assert(Core.validate(d,source));assert.equal(JSON.stringify(d),before);}});
test('category navigation reaches every new item exactly once',()=>{const d=Core.create(source,'2026-10-27','count-nav');for(const cat of ['kr','cn']){let i=d.catalog.findIndex(p=>p.cat===cat),seen=[];for(let n=0;n<140;n++){seen.push(d.catalog[i].id);const next=Flow.advance(d.catalog,i);if(next.stay)break;i=next.index;}assert.deepEqual(seen,d.catalog.filter(p=>p.cat===cat).map(p=>p.id));}});
test('incomplete expanded catalogs are rejected',()=>{for(const count of [128,130,136]){const d=Core.create(source,'2026-10-27','count-invalid');d.catalog=d.catalog.slice(0,count);d.items=Object.fromEntries(d.catalog.map(p=>[p.id,d.items[p.id]]));assert.equal(Core.validate(d,source),false);}});

test('the 149-item catalog adds only two Korean lines and renames the same bean ID',()=>{
 const old=require('../catalog-v147.json'),previous=require('../catalog-v149.json');
 const kept=previous.products.filter(p=>!['kr:65','kr:66'].includes(p.id));
 assert.deepEqual(kept,old.products.map(p=>p.id==='cn:87'?{...p,name:'冻豆角',alias:'냉동 줄콩'}:p));
 for(const [catalog,bean] of [[old,'豆角'],[previous,'冻豆角'],[source,'冻豆角']]){
  const d=Core.create(catalog,'2026-12-11','count-catalog-149');const snapshot=JSON.stringify(d);
  const products=Core.sourceFor(d,source).products;
  assert.deepEqual(products,catalog.products);assert(Core.validate(d,source));
  assert.equal(Flow.largeName(d.catalog.find(p=>p.id==='cn:87')),bean);
  const index=Search.createIndex(products);
  for(const [term,id] of [['豆角','cn:87'],...(catalog!==old?[['冻豆角','cn:87'],['냉동 줄콩','cn:87'],['부추','kr:65'],['韭菜','kr:65'],['청양고추','kr:66'],['青阳辣椒','kr:66']]:[])]){
   assert(index.find(term).has(id),term);
  }
  assert.equal(JSON.stringify(d),snapshot);
  d.catalog.find(p=>p.id==='cn:87').name=bean==='豆角'?'冻豆角':'豆角';assert.equal(Core.validate(d,source),false);
 }
});

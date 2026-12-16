const {test}=require('node:test'),assert=require('node:assert/strict');
const Shared=require('../redesign-preview/shared-draft.cjs'),Core=require('../count-core.js'),source=require('../current-order.json');
const make=()=>Core.create(source,'2026-10-22','count-merge-check');
test('deferred state syncs with other-cell edits, survives reload, and prevents reviewed validity',()=>{
 const base=make(),a=structuredClone(base),b=structuredClone(base);a.deferred={'kr:43':true};a.seen={'kr:43':false};Core.edit(b,'cn:9','stock','4');
 const merged=Shared.merge(base,a,b);assert.equal(merged.deferred['kr:43'],true);assert.equal(merged.items['cn:9'].stock,'4');assert.notEqual(Shared.signature(base),Shared.signature(a));assert.ok(Core.validate(JSON.parse(JSON.stringify(merged)),source));
 assert.equal(require('../redesign-preview/draft-backup.cjs').meaningful(a),true);
 const full=make();for(const p of full.catalog){if(p.id==='cn:45')Core.edit(full,p.id,'unit','봉');if(p.id==='other:11')Core.edit(full,p.id,'unit','세트');Core.finish(full,p.id,true);}full.status='reviewed';assert.ok(Core.validate(full,source));full.deferred={'kr:43':true};assert.equal(Core.validate(full,source),false);
});
test('shared merge combines stock and order quantity on the same product, including zero',()=>{
 const base=make(),a=structuredClone(base),b=structuredClone(base);
 Core.edit(a,'kr:43','stock','0');Core.edit(b,'kr:43','quantity','2');
 const m=Shared.merge(base,a,b);assert.equal(m.items['kr:43'].stock,'0');assert.equal(m.items['kr:43'].quantity,'2');assert.ok(Core.validate(m,source));
});
test('same shared edit is idempotent and blank differs from explicit zero',()=>{
 const base=make(),a=structuredClone(base),b=structuredClone(base);
 Core.edit(a,'kr:43','stock','0');Core.edit(b,'kr:43','stock','0');
 assert.equal(Shared.merge(base,a,b).items['kr:43'].stock,'0');
 const next=structuredClone(a),remote=structuredClone(a);Core.edit(next,'kr:43','stock','');Core.edit(remote,'kr:43','stock','5');
 assert.throws(()=>Shared.merge(a,next,remote),e=>e.code==='shared/conflict');
});
test('shared merge rejects competing units, date changes, and catalog or draft replacement',()=>{
 const base=make(),a=structuredClone(base),b=structuredClone(base);
 Core.edit(a,'cn:45','unit','봉');Core.edit(b,'cn:45','unit','박스');assert.throws(()=>Shared.merge(base,a,b),/同一格/);
 a.date='2026-10-23';b.date='2026-10-24';assert.throws(()=>Shared.merge(base,a,b),/同一格/);
 b.catalog.pop();assert.throws(()=>Shared.merge(base,base,b),/目录/);b.id='count-new';assert.throws(()=>Shared.merge(base,base,b),/更换/);
});
for(const id of ['kr:43','cn:9'])test('scope expansion while entering '+id+' preserves work and adds sixteen pending rows',()=>{
 const base=make();base.scope=['kr','cn'];
 const local=structuredClone(base),expanded=structuredClone(base);
 Core.edit(local,id,'quantity','2');
 expanded.scope.push('other');
 for(const next of [Shared.merge(base,local,expanded),Shared.merge(base,expanded,local)]){
  assert.ok(Core.validate(next,source));
  assert.equal(next.items[id].quantity,'2');
  const added=next.catalog.filter(p=>Core.inScope(next,p)&&!Core.inScope(base,p));
  assert.equal(added.length,16);
  assert.ok(added.every(p=>next.items[p.id].decision==='pending'));
 }
});

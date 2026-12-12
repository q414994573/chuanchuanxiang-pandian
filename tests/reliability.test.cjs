const test=require('node:test'),assert=require('node:assert/strict'),Core=require('../count-core.js'),source=require('../current-order.json'),{check}=require('../validator/check.cjs'),r=require('../redesign-preview/recovery.cjs');
const draft=Core.create(source,'2026-12-12','count-review');
const input={stage:'draft',localId:draft.id,date:draft.date,mutationId:'test-mut-0001',revision:1,body:JSON.stringify(draft)};
for(const key of ['alias','category']){
 test('restore and server reject changed '+key,()=>{
  const d=structuredClone(draft);d.catalog[0][key]='wrong';const body=JSON.stringify(d);
  assert.throws(()=>r.restore(body,source,'count-new'));assert.throws(()=>check({...input,body}));
 });
}
for(const [key,val] of Object.entries({body:'not valid JSON',stage:'finalized',date:'2026-12-13',revision:0,localId:'count-other'}))test('validator rejects '+key,()=>assert.throws(()=>check({...input,[key]:val})));
test('original draft accepted',()=>assert.deepEqual(check(input),input));

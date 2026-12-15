'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../redesign-preview/trace.cjs');
const {confirmedProductEdits}=require('../redesign-preview/product-edits.cjs');

// In-memory, intentionally independent of the live catalog and store.
const id='kr:flower',other='cn:45',date='2026-12-15';
const products=[{id,name:'꽃빵',alias:'花卷',cat:'kr',unit:'봉'},{id:other,name:'示例',cat:'cn',unit:'봉'}];
const Core={inScope:(d,p)=>d.scope.includes(p.cat)};
const row=(quantity,unit='봉')=>({decision:quantity?'order':'skip',quantity,unit});
const blank=()=>({id:'count-flower',date,scope:['kr','cn'],catalog:products,items:{
 [id]:{...row(''),decision:'pending'},[other]:row('')
}});
function change(d,who,value,kind='save',key=id,unit='봉'){
 const next=structuredClone(d);
 if(value!=null)next.items[key]=row(value,unit);
 if(value==='')T.hint(next,key,who,'next');
 T.record(d,next,Core,who,who,kind,next);
 return next;
}
function version(d,n,who,orderStage='finalized'){
 const qty={},units={};
 for(const [key,r] of Object.entries(d.items)){
  qty[key]=Math.round(Number(r.quantity)*1000);units[key]=r.unit;
 }
 return {orderStage,date,quantities:qty,units,snapshot:JSON.stringify(d),revision:n,
  mutationId:'saved-'+n,updatedAt:'2026-12-15T12:21:02Z',updatedByName:who};
}
const first=change(change(blank(),'于姐',''),'老板娘',null,'finalize');
const second=change(first,'大伟','1','amend');
const one=version(first,1,'老板娘'),two=version(second,2,'大伟');
const order=head=>({...head,id:'count-flower'});
const edits=(...versions)=>confirmedProductEdits(order(versions[0]),versions,products);
test('only an explicit matching confirmation allows the first submitter to be called the confirmer',()=>{
 const html=v=>require('../redesign-preview/product-edits-view.cjs').productEditHtml(products[0],edits(two,v).get(id),date);
 assert.match(html({...one,updatedBy:'老板娘'}),/老板娘确认整单/);
 for(const old of [one,{...one,updatedBy:'别人'},{...one,updatedBy:'老板娘',snapshot:undefined}]){
  assert.doesNotMatch(html(old),/确认整单/);
  assert.match(html(old),/老板娘首次定稿/);
 }
});

test('flower roll: separate both product operators from the two version submitters, with no side effects',()=>{
 const input=JSON.stringify([one,two,products]);
 const list=edits(two,one).get(id);
 assert.equal(list.length,1);
 const e=list[0];
 assert.deepEqual([e.before,e.after,e.label],['不订','1봉','不订 → 1봉']);
 assert.deepEqual([e.beforeActor,e.afterActor],['于姐','大伟']);
 assert.deepEqual([e.previousActor,e.actor],['老板娘','大伟']);
 assert.deepEqual([e.previousRevision,e.revision,e.reopened,e.unitOnly],[1,2,false,false]);
 assert.deepEqual([e.previousAt,e.at],[one.updatedAt,two.updatedAt]);
 assert.equal(JSON.stringify([one,two,products]),input);
});
test('another product, same-minute edits, cancellation and return to the original value',()=>{
 const third=change(second,'于姐','2','amend',other);
 const fourth=change(third,'老板娘','','amend');
 const fifth=change(fourth,'于姐','1','amend');
 const all=edits(version(fifth,5,'于姐'),version(fourth,4,'老板娘'),version(third,3,'于姐'),two,one);
 assert.deepEqual(all.get(id).map(e=>[e.revision,e.beforeActor,e.afterActor,e.label]),[
  [2,'于姐','大伟','不订 → 1봉'],[4,'大伟','老板娘','1봉 → 不订'],[5,'老板娘','于姐','不订 → 1봉']
 ]);
 assert.deepEqual(all.get(other).map(e=>e.revision),[3]);
});
test('reopen through a declared pending version, with a different person finalizing',()=>{
 const opened=change(first,'大伟',null,'reopen');
 const updated=change(change(opened,'老板娘','1.50'),'于姐',null,'finalize');
 const third=version(updated,3,'于姐'),pending=version(first,2,'大伟','pending');
 const fourth=version(change(updated,'大伟','2','amend'),4,'大伟');
 const [a,b]=edits(fourth,third,pending,one).get(id);
 assert.deepEqual([a.reopened,a.afterActor,a.actor,a.after],[true,'老板娘','于姐','1.5봉']);
 assert.deepEqual([b.reopened,b.beforeActor,b.afterActor],[false,'老板娘','大伟']);
 assert.deepEqual(edits(fourth,third,one).get(id).map(e=>e.revision),[4]);
 assert.equal(edits(third,{...pending,orderStage:undefined},one).size,0);
});
test('foreign orders, stale versions and conflicting commit identities never produce a comparison',()=>{
 for(const bad of [{revision:3},{mutationId:'another'},{orderStage:'pending'}])
  assert.equal(confirmedProductEdits({...order(two),...bad},[two,one],products).size,0);
 for(const bad of [{id:'count-other'},{date:'2026-12-16'},{revision:2},{mutationId:two.mutationId},
  {snapshot:JSON.stringify({...first,id:'count-other'})}]){
  assert.equal(edits(two,{...one,...bad}).size,0);
 }
 assert.equal(confirmedProductEdits({...order(two),id:'test-count-flower'},[two,one],products).get(id)[0].beforeActor,'于姐');
});
test('missing or mismatched traces keep the committed amounts without guessing who handled the product',()=>{
 const old={...one,snapshot:undefined,updatedByName:undefined};
 const bad=structuredClone(second);
 bad.trace.events.at(-1).b='2봉';
 for(const snapshot of ['invalid',JSON.stringify(first),JSON.stringify(bad),JSON.stringify({...second,trace:null}),
    JSON.stringify({...second,trace:{...second.trace,id:'wrong'}})]){
  const [entry]=edits({...two,snapshot},old).get(id);
  assert.deepEqual([entry.beforeActor,entry.afterActor,entry.previousActor,entry.label],['','','','不订 → 1봉']);
 }
 const partial=structuredClone(second);
 partial.trace.events.at(-1).a='4봉';
 assert.equal(edits({...two,snapshot:JSON.stringify(partial)},one).get(id)[0].afterActor,'');
});
test('an item added to the scope is not attributed to the previous signer or labelled as skipped',()=>{
 const d=blank();d.scope=['cn'];
 const active=change(blank(),'大伟','2');
 const [entry]=edits(version(active,3,'老板娘'),version(d,2,'老板娘','pending'),version(d,1,'于姐')).get(id);
 assert.deepEqual([entry.label,entry.beforeActor,entry.afterActor],['未覆盖 → 2봉','','大伟']);
 assert.equal(edits(two,version(blank(),1,'于姐')).get(id)[0].before,'未盘');
});
test('a rolled trace page may prove only the new operator, including a decimal saved as 1.50',()=>{
 const d=change(first,'于姐','1.50','amend');
 d.trace={id:d.id,previous:'earlier-page-1',events:[]};
 const updated=change(d,'大伟','2','amend');
 const [entry]=edits(version(updated,3,'大伟'),version(d,2,'于姐')).get(id);
 assert.deepEqual([entry.label,entry.beforeActor,entry.afterActor],['1.5봉 → 2봉','','大伟']);
});
test('units are compared without conversion and a zero-unit edit cannot inherit the skip operator',()=>{
 const x=change(first,'大伟','2','amend',other);
 const y=change(x,'老板娘','2','amend',other,'박스');
 const z=change(y,'于姐','','amend',other,'박스');
 const w=change(z,'大伟','','amend',other,'봉');
 const [,unit,cancel,only]=edits(version(w,5,'大伟'),version(z,4,'于姐'),version(y,3,'老板娘'),version(x,2,'大伟'),one).get(other);
 assert.deepEqual([unit.label,unit.beforeActor,unit.afterActor],['2봉 → 2박스','大伟','老板娘']);
 assert.equal(cancel.label,'2박스 → 不订');
 assert.deepEqual([only.unitOnly,only.beforeActor,only.afterActor,only.label],[true,'','','单位 박스 → 봉（不订）']);
});

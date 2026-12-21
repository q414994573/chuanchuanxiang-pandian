'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {client,source}=require('./order-audit/fixture.cjs');
const names=require('../redesign-preview/product-names.cjs');
const aliases=require('../redesign-preview/aliases.json').items;
const {choices}=require('../cloud/unit-options.cjs');

function offline(){
 const {h}=client('editor'),dialogs=[],find={value:'泡菜',dispatchEvent(event){this.filtered=event.type==='input'&&event.bubbles;}};
 h.ctx.Event=Event;
 h.ctx.navigator.onLine=false;
 h.ctx.aliasFile=aliases;
 const get=h.document.getElementById;
 h.document.getElementById=id=>id==='local-find'?find:get(id);
 h.run("order=null;auth={currentUser:user};backupUid=user.uid;aliasById=new Map(aliasFile.map(a=>[a.id,a.aliases]));"+
  "draft=Core().create(source,'2026-12-21','count-offline-test');draft.scope=['kr','cn','other','drinks'];draft.seen={};draft.ackWrong={};"+
  "peerLatest=peerBase={localId:draft.id,stage:'draft',revision:2,draft:C.clone(draft)};saveLocalEnvelope();loadLocal()");
 assert.equal(h.run('openLocalOnly(user)'),true);
 const saved=()=>JSON.parse(h.saved.get(h.run('KEY')));
 const edit=async(id,...answers)=>{
  dialogs.length=0;
  h.ctx.answer=spec=>{dialogs.push(spec);assert.ok(answers.length,'unexpected extra question');return answers.shift();};
  h.ctx.item=id;
  await h.run('sheetRequest=answer;changeLocal(item)');
  assert.equal(answers.length,0);
 };
 return {h,dialogs,edit,saved,find};
}

for(const [id,options] of Object.entries(choices)){
 for(const [unit] of options)test('offline '+id+' saves explicit '+unit+' and quantity together, preserves the shared base',async()=>{
  const {h,dialogs,edit,saved,find}=offline();
  const before=saved(),writes=[],store=h.ctx.localStorage.setItem;
  h.ctx.localStorage.setItem=(key,raw)=>{writes.push(key);store(key,raw);};
  await edit(id,'2.125',unit);
  assert.equal(dialogs[0].input,'');
  assert.doesNotMatch(dialogs[0].body,/（）/);
  assert.deepEqual(structuredClone(dialogs[1].choices),options.map(([u,n])=>[u,'2.125 '+u+' · '+n]));
  assert.deepEqual(writes,[h.run('KEY')]);
  const after=saved(),row=after.draft.items[id];
  assert.equal(row.unit,unit);assert.equal(row.quantity,'2.125');
  assert.equal(row.stockUnit,before.draft.items[id].stockUnit);
  assert.equal(row.decision,'order');assert.equal(row.processed,true);assert.equal(after.draft.seen[id],true);
  assert.deepEqual(after.peerBase,before.peerBase);
  assert.equal(find.value,'泡菜');assert.equal(find.filtered,true);
  assert.equal(h.run('loadLocal();openLocalOnly(user)'),true);
  assert.ok(h.run('localOnlyHtml()').includes('2.125'+unit));
  assert.equal(h.run('Shared.merge(peerBase.draft,draft,peerBase.draft).items[item].unit'),unit);
  assert.equal(h.run("const other=C.clone(peerBase.draft);Core().edit(other,item,'quantity','4');Core().edit(other,item,'unit',draft.items[item].unit);Shared.conflicts(peerBase.draft,draft,other).includes(item)"),true);
 });
 test('offline '+id+' never guesses a unit or persists a partial answer',async()=>{
  const {h,edit,saved}=offline(),before=saved();
  for(const answers of [[null],['2.'],['1.2345'],['2',null],['2',''],['2','unlisted']]){
   await edit(id,...answers);
   assert.deepEqual(saved(),before);assert.deepEqual(structuredClone(h.run('draft')),before.draft);
  }
  await edit(id,'0');
  const r=saved().draft.items[id];
  assert.equal(r.unit,'');assert.equal(r.quantity,'');assert.equal(r.decision,'skip');
  assert.equal(h.run('Shared.result.current(draft,item)'),'不订');
 });
}

test('offline change can reselect a unit without converting, failed writes roll back both fields',async()=>{
 const {h,edit,saved}=offline(),id='cn:45';
 await edit(id,'7','봉');
 await edit(id,'7','박스');
 const before=saved();
 assert.equal(before.draft.items[id].unit,'박스');assert.equal(before.draft.items[id].quantity,'7');
 h.ctx.localStorage.setItem=()=>{throw Error('quota');};
 await edit(id,'3','봉');
 assert.deepEqual(saved(),before);assert.deepEqual(structuredClone(h.run('draft')),before.draft);
 assert.equal(h.run('localSaveFailed'),true);
});

test('offline unfinished quantity remains editable and deferring preserves it until confirmed',async()=>{
 const {h,edit,saved,dialogs}=offline(),id='kr:68';
 h.run("Core().edit(draft,'kr:68','quantity','2.');saveLocalEnvelope()");
 const markup=h.run('localOnlyHtml()');
 assert.match(markup,/输入未完成/);assert.doesNotMatch(markup,/2\.박스/);
 await h.run("changeLocal('kr:68',true)");
 assert.equal(saved().draft.items[id].quantity,'2.');
 assert.equal(h.run("Shared.result.current(draft,'kr:68')"),'待定');
 assert.equal(h.run("seen('kr:68')"),false);
 await edit(id,'2');
 assert.equal(dialogs[0].input,'2.');assert.equal(saved().draft.items[id].quantity,'2');
 assert.equal(h.run('Shared.result.current(draft,item)'),'已订');
 assert.ok(h.run('localOnlyHtml()').includes('2박스'));
});

test('offline account change while choosing a unit cancels the entire edit',async()=>{
 const {h,saved}=offline(),before=saved();
 await h.run("sheetRequest=spec=>{if(!spec.choices)return '2';auth.currentUser=null;return '봉';};changeLocal('cn:45')");
 assert.deepEqual(saved(),before);assert.deepEqual(structuredClone(h.run('draft')),before.draft);
});

test('offline names include all shop aliases and supplementary terms, without duplicate display names',()=>{
 const {h}=offline(),html=h.run('localOnlyHtml()');
 const rows=new Map([...html.matchAll(/data-local-row="([^"]*)"[^>]*><div[^>]*><button[^>]*data-id="([^"]+)">([^<]*)<\/button>/g)].map(([,key,id,label])=>[id,{dataset:{localRow:key},label}]));
 assert.equal(rows.size,source.products.length);
 for(const p of source.products){
  const {label}=rows.get(p.id);
  const terms=[...names.searchNames(p),...(aliases.find(a=>a.id===p.id)?.aliases||[])];
  for(const term of terms){
   h.ctx.testTerm=term;h.ctx.testRows=rows.values();
   h.run('filterLocal(testTerm,testRows)');
   assert.equal(rows.get(p.id).hidden,false,p.id+' '+term);
  }
  const title=label.split('　')[0],parts=title.split(' · ');
  assert.ok(parts.every(Boolean));assert.equal(parts.length,new Set(parts).size,p.id);
 }
});

'use strict';
// Compare per-row operation journals with the paged product view and timeline.
const assert=require('node:assert/strict');
const test=require('node:test');
const load=mod=>require('../'+mod);
const Core=load('count-core.js'),T=load('redesign-preview/trace.cjs');
const {filterTrace}=load('redesign-preview/trace-filter.cjs');
const cats=['kr','cn','other','drinks'];
// Derive the expected list by catalog position, independent of the UI helpers.
const cat=i=>i<55?'kr':i<131?'cn':i<147?'other':'drinks';
const users=['甲','乙','丙'],kinds=['未盘','待定','不订','已订'];
test('independent replay of 152 products across multiple pages, handoffs and 240 filters',async()=>{
 let d=Core.create(load('current-order.json'),'2026-12-13','count-audit-long-ops');
 d.scope=cats;d.deferred={};d.seen={};
 d.items['cn:45'].unit='봉';d.items['other:11'].unit='세트';
 const journal=[],pages=new Map(),rows=d.catalog.map((p,i)=>({id:p.id,cat:cat(i),actions:[],value:'',status:'未盘',user:''}));
 assert.equal(rows.length,152);
 const states=['不订','已订','待定','未盘','已订','不订','待定'];
 for(let round=0;round<81;round++){
  const user=users[round%3],next=Core.clone(d);
  for(const [i,row] of rows.entries()){
   if((i*17+round*19)%11<5||i+round<12)continue;
   const status=states[(round+3*i)%states.length],value=status==='已订'?String(1+((round*7+i)%20)/4):'';
   const id=row.id;
   delete next.deferred[id];
   if(status==='不订')Core.edit(next,id,'decision','skip');
   else Core.edit(next,id,'quantity',value);
   if(status==='待定')next.deferred[id]=true;
   if(status===row.status&&row.value===value)continue;
   row.status=status;row.user=status==='未盘'?'':user;row.value=value;
   const event={id,status,user,changed:!!row.actions.length};
   row.actions.push(event);journal.push(event);
  }
  T.record(d,next,Core,user,user,'save',null,()=>{
   const key='audit-page-'+round;pages.set(key,d);return key;
  });
  d=next;
 }
 const full=await T.expand(d,key=>pages.get(key));
 assert(pages.size>=5);assert(!full.trace.partial);
 assert.equal(T.events(full).filter(e=>e.left).length,80);
 assert.deepEqual(T.events(full).filter(e=>e.id).map(e=>[e.id,e.u]),journal.map(e=>[e.id,e.user]));
 let cases=0;
 for(const tab of [0,1])for(const status of ['',...kinds,'有变动'])for(const user of ['',...users]){
  const matches=e=>(!user||e.user===user)&&(!status||(status==='有变动'?e.changed:e.status===status));
  const wanted=rows.filter(row=>tab===1?row.actions.some(matches):matches({...row,changed:row.actions.length>1}));
  for(const category of ['',...cats]){
   const actual=filterTrace(full,Core,{tab,status,user,category});
   const selected=wanted.filter(row=>!category||row.cat===category);
   assert.deepEqual(actual.rows.map(r=>r.p.id),selected.map(r=>r.id),JSON.stringify({tab,status,user,category}));
   assert.deepEqual(actual.categories.map(([c,,n])=>[c,n]),['',...cats].map(c=>[c,wanted.filter(r=>!c||r.cat===c).length]));
   if(tab===1){
    const ids=new Set(selected.map(r=>r.id));
    assert.deepEqual(actual.timeline.filter(e=>e.id).map(e=>[e.id,e.u]),journal.filter(e=>ids.has(e.id)&&matches(e)).reverse().map(e=>[e.id,e.user]));
   }
   cases++;
  }
 }
 console.log('PASS',JSON.stringify({cases,items:rows.length,events:journal.length,changesOfUser:80,segments:pages.size+1}));
 assert.equal(cases,240);assert.equal(journal.length,6189);
});

test('quantity without the selected packaging never earns a completed item',()=>{
 const d=Core.create(load('current-order.json'),'2026-12-13','count-audit-missing-unit');
 d.scope=['cn','other'];
 for(const [id,unit] of [['cn:45','봉'],['other:11','세트']]){
  const before=Core.clone(d);Core.edit(d,id,'quantity','2');T.record(before,d,Core,'a','甲');
  assert.equal(filterTrace(d,Core,{user:'a',status:'已订'}).rows.some(r=>r.p.id===id),false);
  assert(filterTrace(d,Core,{status:'未盘'}).rows.some(r=>r.p.id===id));
  const partial=Core.clone(d);Core.edit(d,id,'unit',unit);T.record(partial,d,Core,'b','乙');
  assert(filterTrace(d,Core,{user:'b',status:'已订'}).rows.some(r=>r.p.id===id));
  assert.equal(filterTrace(d,Core,{tab:1,user:'a',status:'已订'}).rows.some(r=>r.p.id===id),false);
 }
});

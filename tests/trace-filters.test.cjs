'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const Core=require('../count-core.js'), source=require('../current-order.json');
const {filterTrace,firstSigner}=require('../redesign-preview/trace-filter.cjs');
const {client}=require('./order-audit/fixture.cjs');
const cats=['kr','cn','other','drinks'];
const users=['甲','乙','丙'];
const drinks=new Set(['other:18','other:19','other:20','other:21','other:22']);
const supplier=id=>drinks.has(id)?'drinks':id.split(':')[0];
const scopes=Array.from({length:15},(_,i)=>cats.filter((c,b)=>(i+1)&(1<<b)));
const statuses=['','已订','不订','待定','未盘','有变动'];
// Write expectations alongside the simulated actions. Do not derive them by
// reading the application's flags, category counts or state formatter.
function fixture(scope) {
 const d=Core.create(source,'2026-12-12','count-filter');
 d.scope=scope;d.deferred={};d.trace={id:d.id,events:[]};
 const expected=[],events=d.trace.events;
 for(const [i,p] of d.catalog.entries()){
  const {id}=p,unit=p.unit||(id==='cn:45'?'봉':'세트'),cat=supplier(id);
  if(!scope.includes(cat))continue;
  if(!p.unit)Core.edit(d,id,'unit',unit);
  const row={id,cat,actions:[],check:false,changed:false,status:'未盘',name:p.name+' '+(p.alias||'')};
  const add=(who,k,a,b)=>{
   const u=users[who%3];
   const e={t:events.length,k,n:u,u,id,a,b};
   // Independent expectations for this fixture's explicit actions.
   const result=k==='标为待定'?'待定':['直接下一项','定稿后修改','确认不订'].includes(k)?'不订':'已订';
   row.actions.push({e,result,changed:row.actions.length>0});events.push(e);
  };
  switch(i%7){
   case 0: break;
   case 1: Core.edit(d,id,'decision','skip');add(i,'直接下一项','未盘','不订');row.status='不订';row.check=true;break;
   case 2: Core.edit(d,id,'quantity','3');add(i,'填写订货','未盘','3'+unit);row.status='已订';break;
   case 3: d.deferred[id]=true;add(i,'标为待定','未盘','待定未盘');row.status='待定';row.check=true;break;
   case 4: Core.edit(d,id,'decision','skip');add(i,'填写订货','未盘','2'+unit);add(i+1,'定稿后修改','2'+unit,'不订');row.status='不订';row.check=row.changed=true;break;
   case 5: Core.edit(d,id,'quantity','2');add(i,'填写订货','未盘','1'+unit);add(i,'填写订货','1'+unit,'2'+unit);row.status='已订';row.changed=true;break;
   case 6: Core.edit(d,id,'quantity','4');add(i,'确认不订','未盘','不订');add(i+2,'填写订货','不订','4'+unit);row.status='已订';row.check=row.changed=true;
  }
  expected.push(row);
 }
 return {d,expected,events};
}
for(const scope of scopes)test('trace filters '+scope.join('+')+' · 432 combinations',()=>{
 const {d,expected,events}=fixture(scope),before=JSON.stringify(d);
 let n=0;
 for(const user of ['',...users])for(const status of statuses)for(const tab of [0,1,3])
 for(const query of ['','大葱','마늘','豆','콜라','不存在的商品']){
  const context={tab,status,user,query};
  const matchesAction=({e,result,changed})=>(!user||e.u===user)&&
    (!status||(status==='有变动'?changed:result===status));
  const all=expected.filter(r=>{
   if(!r.name.includes(query))return false;
   if(tab===1)return r.actions.some(matchesAction);
   return (!user||r.actions.at(-1)?.e.u===user)&&
     (!status||(status==='有变动'?r.changed:r.status===status))&&(tab!==3||r.check);
  });
  const counts=[all.length,...scope.map(c=>all.filter(r=>r.cat===c).length)];
  for(const category of ['',...scope]){
   const result=filterTrace(d,Core,{...context,category});
   const ids=all.filter(r=>!category||category===r.cat).map(r=>r.id);
   assert.deepEqual(result.rows.map(r=>r.p.id),ids,JSON.stringify({...context,category}));
   assert.equal(result.total,expected.length);
   assert.deepEqual(result.categories.map(a=>a[2]),scope.length>1?counts:[]);
   if(tab===1)assert.deepEqual(result.timeline,all.filter(r=>ids.includes(r.id))
     .flatMap(r=>r.actions.filter(matchesAction).map(a=>a.e)).reverse());
  }
  n++;
 }
 assert.equal(n,432);
 assert.equal(JSON.stringify(d),before);
});
test('trace searches support Korean initials, translations, custom aliases and multiple products within the saved scope',()=>{
 const {d}=fixture(['kr','cn']);
 const aliasesOf=p=>['cn:14','other:18'].includes(p.id)?['外婆面']:[];
 const before=JSON.stringify(d);
 const run=(query,opts={})=>filterTrace(d,Core,{query,aliasesOf,...opts});
 const ids=(...args)=>run(...args).rows.map(r=>r.p.id);
 assert.deepEqual(ids('중국당면'),['cn:14']);
 assert.deepEqual(ids('ㅈㄱㄷㅁ'),['cn:14']);
 assert.deepEqual(ids('外婆面'),['cn:14']);
 assert.deepEqual(ids('外婆面',{aliasesOf:undefined}),[]);
 assert.deepEqual(ids('大葱粉条'),['kr:7','cn:14']);
 assert.deepEqual(ids('大葱粉条',{category:'kr'}),['kr:7']);
 assert.equal(run('중국당면').names.get('cn:14'),'粉条 · 중국당면');
 assert.equal(run('새우살').names.get('cn:20'),'炒饭虾仁 · 虾仁');
 assert.deepEqual(ids('새우살'),['cn:20']);
 assert.equal(JSON.stringify(d),before);
});
test('old order signer needs evidence at the beginning of the chain',()=>{
 const version=(revision,orderStage,updatedByName)=>({revision,orderStage,updatedByName});
 const edit=version(3,'finalized','丙'),first=version(2,'finalized','乙'),pending=version(1,'pending','甲');
 assert.equal(firstSigner([edit,first,pending]),'乙');
 assert.equal(firstSigner([edit,pending]),'');
 assert.equal(firstSigner([first]),'');
 assert.equal(firstSigner([edit,first,version(1,'finalized','')]),'');
 assert.equal(firstSigner([edit,first,version(1,'finalized','甲')]),'甲');
});
test('handoff and finalization remain order-wide while category changes',()=>{
 const {d}=fixture(cats);
 const h={n:'乙',u:'乙',from:'甲',k:'换人操作',t:1,left:['kr:7','other:18']};
 const f={n:'丙',u:'丙',k:'确认整单',t:2};
 d.trace.events.push(h,f);
 for(const category of cats){
  const {timeline}=filterTrace(d,Core,{tab:1,category});
  assert.deepEqual(timeline.slice(0,2),[f,h]);
  const hand=filterTrace(d,Core,{tab:2,user:'甲',userName:'甲',status:'已订',category});
  assert.deepEqual(hand.timeline,[h]);assert.deepEqual(hand.categories,[]);
 }
});
test('first visit, unavailable worker, late reply, incomplete cache and timeout',async()=>{
 const {h}=client();Object.assign(h.ctx,{setTimeout,clearTimeout});const inspect=h.run('checkOfflineShell');
 const worker=ok=>({postMessage(message,[port]){assert.equal(message,'ccx-shell-status');port.postMessage({ok,version:'fixture'});port.close();}});
 assert.match(await inspect({controller:worker(true)},MessageChannel),/资源完整$/);
 assert.match(await inspect({getRegistration:async()=>({active:worker(true)})},MessageChannel),/重开后生效/);
 assert.match(await inspect({controller:worker(false)},MessageChannel),/未齐/);
 assert.match(await inspect({getRegistration:async()=>null},MessageChannel),/尚未就绪/);
 assert.match(await inspect(undefined,MessageChannel),/此浏览器/);
 assert.match(await inspect({getRegistration:async()=>{throw Error('blocked')}},MessageChannel),/无法核实/);
 let resolve,calls=0;
 const late=inspect({getRegistration:()=>new Promise(r=>resolve=r)},MessageChannel,10);
 assert.match(await late,/超时/);
 resolve({active:{postMessage(){calls++}}});await new Promise(r=>setImmediate(r));assert.equal(calls,0);
});

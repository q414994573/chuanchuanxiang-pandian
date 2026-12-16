'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Core=require('../count-core.js'),source=require('../current-order.json');
const {merge,trace:T}=require('../redesign-preview/shared-draft.cjs');
const {filterTrace}=require('../redesign-preview/trace-filter.cjs');
const {report}=require('../redesign-preview/stats-data.cjs');
const id='other:3',drink='other:18',date='2026-12-17';
const start=()=>({...Core.create(source,date,'count-trace-scope'),scope:['kr','other','drinks'],deferred:{}});
function save(base,who,change){
 const local=Core.clone(base);change(local);
 const next=merge(base,local,base);
 T.record(base,next,Core,who,who,'save',local);
 assert(Core.validate(next,source));
 return next;
}
function remove(d,ids=[id]){
 d.scope=['kr','drinks'];
 for(const key of ids){Core.edit(d,key,'decision','pending');delete d.deferred[key];}
}
function removed(){
 const first=save(start(),'甲',d=>Core.edit(d,id,'quantity','2'));
 return save(first,'乙',remove);
}
test('removing a group preserves just the affected products and the actual clearing actor',()=>{
 const d=removed(),snapshot=JSON.stringify(d);
 const active=d.catalog.filter(p=>Core.inScope(d,p)).length;
 const view=filterTrace(d,Core),row=view.rows.find(r=>r.p.id===id);
 assert.equal(view.total,active);
 assert.equal(view.rows.length,active+1);
 assert.equal(row.current,'已移出');
 assert.deepEqual(row.list.map(e=>[e.n,e.k,e.a,e.b]),[
  ['甲','填写订货','未盘','2박스'],['乙','移出范围并清空','2박스','已移出']
 ]);
 assert.equal(row.owner.n,'乙');
 assert.equal(row.list.at(-1).t,T.events(d).at(-1).t);
 assert.equal(T.events(d).at(-1).k,'调整盘货范围 · 移出其他商品');
 assert.deepEqual(filterTrace(d,Core,{category:'other',user:'乙',status:'已移出'}).rows,[row]);
 for(const status of ['未盘','已订','不订','待定'])
  assert.equal(filterTrace(d,Core,{query:'炸粉',status}).rows.length,0);
 assert.equal(filterTrace(d,Core,{tab:3,query:'炸粉'}).rows.length,0);
 const timeline=opt=>filterTrace(d,Core,{tab:1,...opt}).timeline;
 assert.deepEqual(timeline({query:'炸粉'}).filter(e=>e.id),row.list.slice().reverse());
 assert.deepEqual(timeline({user:'甲',query:'튀김가루',status:'已订'}),[row.list[0]]);
 assert.deepEqual(timeline({user:'乙',status:'已移出'}),[row.list[1]]);
 assert.equal(timeline({status:'未盘'}).length,0);
 assert.equal(timeline({category:'drinks'}).some(e=>e.id===id),false);
 assert.equal(filterTrace(d,Core,{tab:2}).names.get('other:14').includes('纸杯'),true);
 assert.equal(JSON.stringify(d),snapshot);
 assert.equal(Core.orders(d,'other').length,0);
 const order={id:d.id,date,revision:1,orderStage:'finalized',snapshot,units:{},
  quantities:Object.fromEntries(d.catalog.map(p=>[p.id,0]))};
 const item=report([order],source.products,date,date).items.find(r=>r.p.id===id);
 assert.equal(item.count,0);
 assert.equal(item.coverage.size,0);
});
test('re-adding a group never revives quantities or creates an item handoff',()=>{
 const out=removed(),again=save(out,'丙',d=>d.scope.push('other'));
 assert.equal(T.events(again).length,T.events(out).length+1);
 assert.equal(T.events(again).at(-1).k,'调整盘货范围 · 加入其他商品');
 assert.equal(Core.orders(again,'other').length,0);
 const current=filterTrace(again,Core,{query:'炸粉'}).rows[0];
 assert.equal(current.current,'未盘');assert.equal(current.owner,null);
 assert.equal(current.list.length,2);
 assert.equal(filterTrace(again,Core,{tab:1,status:'已移出'}).timeline.length,1);
 const newSave=save(again,'丙',d=>Core.edit(d,id,'quantity','4'));
 const latest=filterTrace(newSave,Core,{query:'炸粉'}).rows[0];
 assert.equal(latest.value,'4박스');assert.equal(latest.list.length,3);
 assert.equal(latest.owner.n,'丙');
});
test('a scope edit can clear a hold or skip without touching the separate drinks group',()=>{
 const first=save(start(),'甲',d=>{
  Core.edit(d,drink,'quantity','1');
  Core.edit(d,id,'decision','skip');d.deferred['other:14']=true;
 });
 const d=save(first,'乙',x=>remove(x,[id,'other:14']));
 assert.deepEqual(Core.orders(d,'other').map(p=>p.id),[drink]);
 assert.deepEqual(filterTrace(d,Core,{status:'已移出'}).rows.map(r=>r.p.id),[id,'other:14']);
 assert.equal(filterTrace(d,Core,{category:'drinks',status:'已订'}).rows[0].p.id,drink);
});
test('an empty scope change records only the order event, and a no-op creates nothing',()=>{
 const out=save(start(),'甲',d=>remove(d,[]));
 assert.equal(T.events(out).length,1);assert.equal(T.events(out)[0].id,undefined);
 assert.equal(filterTrace(out,Core,{status:'已移出'}).rows.length,0);
 const same=save(out,'乙',d=>d.scope.reverse());
 assert.deepEqual(T.events(same),T.events(out));
});
test('paged old records stay readable without inferring why a prior quantity was cleared',async()=>{
 const d=removed(),list=T.events(d).filter(e=>e.id===id);
 const key='page-123456789';
 d.trace={id:d.id,events:[{...list[1],k:'清空数量',b:'未盘'}],previous:key};
 const view=await T.expand(d,async k=>{
  assert.equal(k,key);return {id:d.id,trace:{id:d.id,events:[list[0]]}};
 });
 const rows=filterTrace(view,Core,{query:'炸粉'}).rows;
 assert.equal(rows[0].current,'已移出');
 assert.deepEqual(rows[0].list.map(e=>e.k),['填写订货','清空数量']);
 assert.equal(filterTrace(view,Core,{tab:1,status:'已移出'}).timeline.length,0);
 assert.equal(T.events(d).length,1);
});
test('the product details and timeline show the removal without exposing an internal product ID',async()=>{
 const d=removed(),previous=globalThis.document;
 const node=()=>({selectedIndex:0,value:'',options:[{}],selectedOptions:[{}],replaceChildren(){}});
 const [dateInput,search,picker,person,status,out]=Array.from({length:6},node);
 const parts={article:out};
 const bar={children:[],replaceChildren(){this.children=[];},
  get childElementCount(){return this.children.length;},
  set innerHTML(html){this.children=[...html.matchAll(/data-cat="([^"]*)"/g)].map(m=>({dataset:{cat:m[1]},setAttribute(){}}));}};
 const modal={setAttribute(){},addEventListener(){},showModal(){this.open=true;},
  querySelector:s=>s==='.tr-categories'?bar:(parts[s]??=node()),
  querySelectorAll:s=>s==='input'?[dateInput,search]:s==='select'?[picker,person,status]:[]};
 const click=dataset=>modal.onclick({target:{closest:()=>({dataset,getBoundingClientRect:()=>({top:0})})}});
 try{
  globalThis.document={createElement:()=>modal,body:{style:{},append(){}}};
  T.open({Core,record:{orderId:d.id,draft:d}});
  search.value='炸粉';search.oninput();
  assert.match(out.innerHTML,/已移出本单范围/);
  out.querySelectorAll=()=>[];
  await click({tr:'item',id});
  assert.match(out.innerHTML,/甲 · 填写订货/);
  assert.match(out.innerHTML,/乙 · 移出范围并清空/);
  await click({tr:'tab',i:'1'});
  assert.match(out.innerHTML,/已移出本单范围/);
  assert.match(out.innerHTML,/炸粉/);
  assert.match(out.innerHTML,/乙 · 移出范围并清空/);
  assert.doesNotMatch(out.innerHTML,/other:3/);
 }finally{
  if(previous===undefined)delete globalThis.document;else globalThis.document=previous;
 }
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {report,series,shift,fetchRange}=require('../redesign-preview/stats-data.cjs');
const from='2027-02-01',to='2027-02-28';
const cn={id:'cn:1',name:'粉条',cat:'cn'},kr={id:'kr:4',name:'蔬菜',cat:'kr'};
const drinks={id:'other:18',name:'饮料',cat:'other'},other={id:'other:9',name:'纸巾',cat:'other'};
const catalog=[cn,kr,drinks,other];
const day=n=>'2027-02-'+String(n).padStart(2,'0');
function order(id,date,n,scope=['cn'],revision=1){
 return {id,date,revision,orderStage:'finalized',mutationId:id+'-'+revision,snapshot:JSON.stringify({date,catalog,scope}),
  quantities:{'cn:1':n,'kr:4':2000,'other:18':500,'other:9':5000},
  units:{'cn:1':'包','kr:4':'捆','other:18':'瓶','other:9':'包'}};
}
const product=(data,p)=>data.items.find(r=>r.p.id===p.id);
function example(){
 const quantities={2:2,4:2,7:0,9:3,11:0,14:2,16:3,18:1,21:2,23:0,25:1,28:2};
 const records=[];
 for(let d=1;d<=28;d++){
  if(d%7===6)continue;
  const scope=d in quantities?['kr','cn']:['kr'];
  if(d===9)records.push(order('o9',day(d),1000,scope),order('o9',day(d),2000,scope,2),order('extra',day(d),1000));
  else records.push(order('o'+d,day(d),1000*(quantities[d]||0),scope));
 }
 records.push(order('test-exclude',day(9),100000),order('pending',day(9),7000),
  {...order('pending',day(9),7000,['cn'],2),orderStage:'pending'});
 return records.reverse();
}
test('statistics: design example, 25 final orders, 9 out of 12 covered days, latest edits and sources',()=>{
 const data=report(example(),catalog,from,to),r=product(data,cn);
 assert.deepEqual([data.days.length,data.ordered.size,data.count],[28,24,25]);
 assert.deepEqual([r.present.size,r.coverage.size,r.dates.size,r.count,r.end],[24,12,9,10,to]);
 assert.deepEqual(r.sources.get(day(9)).sort((a,b)=>a.n-b.n),[
  {id:'extra',revision:1,n:1000,unit:'包'},{id:'o9',revision:2,n:2000,unit:'包'}]);
 assert.equal(r.sources.get(day(7))[0].n,0);
 assert(!r.sources.has(day(1)));assert(!r.present.has(day(6)));
 assert.equal(r.units.get('包').sum,18000);
 assert.deepEqual(series(r.units.get('包'),data.days,r.coverage).week.map(w=>w.n),[0,8000,0,4000,0,0,6000]);
 assert.deepEqual(product(data,kr).units.get('捆').sum,48000);
});
test('statistics: every weekday subset compared to independent day tables, including covered zeroes',()=>{
 const records=example();
 for(let mask=0;mask<128;mask++){
  const weekdays=new Set(Array.from({length:7},(_,i)=>i).filter(i=>mask&(1<<i)));
  const data=report(records,catalog,from,to,weekdays),r=product(data,cn);
  const expected=values=>values.reduce((s,n,i)=>s+(!mask||(mask&(1<<i))?n:0),0);
  assert.equal(data.days.length,28);
  assert.equal(data.ordered.size,expected([4,4,4,4,4,4,0]));
  assert.equal(data.count,expected([4,4,5,4,4,4,0]));
  assert.equal(r.present.size,data.ordered.size);
  assert.equal(r.coverage.size,expected([4,0,4,0,4,0,0]));
  assert.equal(r.sources.size,r.coverage.size);
  assert.equal(r.dates.size,expected([3,0,3,0,3,0,0]));
  assert.equal(r.count,expected([3,0,4,0,3,0,0]));
  assert.equal(r.units.get('包')?.sum||0,expected([6000,0,8000,0,4000,0,0]));
  for(const row of data.items)for(const [unit,u] of row.units){
   for(const [date,n] of u.byDay){
    assert.equal(n,row.sources.get(date).reduce((s,x)=>s+(unit===x.unit?x.n:0),0));
   }
  }
 }
});
test('statistics: Tuesday outside scope is not a zero and never lowers frequency',()=>{
 const records=example().map(o=>o.id==='o23'?order(o.id,o.date,0,['kr']):o);
 const data=report(records,catalog,from,to,new Set([2])),r=product(data,cn);
 assert.equal(r.present.size,4);
 assert.deepEqual(series(r.units.get('包'),data.days,r.coverage).week[1],{label:'二',times:3,n:8000,days:3});
});
test('statistics: old names, new and historical products, drinks vs other, duplicate revisions and mixed units',()=>{
 const added={id:'kr:5',cat:'kr',name:'新品'},renamed={...cn,name:'新名称'};
 const a=order('a',day(1),2000,['cn','drinks']);
 const b=order('b',day(1),125,['cn','other']);
 b.units[cn.id]='箱';
 const data=report([a,b,{...a}],[renamed,added],from,to);
 assert.equal(data.count,2);
 assert.equal(product(data,cn).p.name,'新名称');
 assert.deepEqual([product(data,cn).catalogIndex,product(data,added).catalogIndex,product(data,kr).catalogIndex],[0,1,2]);
 assert.equal(product(data,added).present.size,0);
 assert.equal(product(data,kr).present.size,1);
 assert.equal(product(data,kr).coverage.size,0);
 assert.equal(product(data,drinks).sources.get(day(1))[0].id,'a');
 assert.equal(product(data,other).sources.get(day(1))[0].id,'b');
 const r=product(data,cn);
 assert.deepEqual([r.coverage.size,r.dates.size,r.count],[1,1,2]);
 assert.deepEqual([...r.units.values()].map(u=>u.sum),[2000,125]);
});
test('statistics: ambiguous inputs fail rather than silently dropping products or returning partial totals',()=>{
 const a=order('a',from,1000);
 for(const bad of [{id:''},{date:'broken'},{revision:0},{snapshot:'bad'},{snapshot:'{}'},
  {quantities:{...a.quantities,orphan:1}},{units:{}},{quantities:{[cn.id]:1.5}},
  ...[[],['cn','cn'],['unknown'],'kr'].map(scope=>({snapshot:JSON.stringify({date:from,scope,catalog})})),
  {snapshot:JSON.stringify({date:from,catalog:[cn,cn]})}]){
  assert.throws(()=>report([{...a,...bad}],catalog,from,to));
 }
 for(const conflict of [{mutationId:'x'},{date:day(3)},{orderStage:'pending'},{quantities:{...a.quantities,[cn.id]:1}}]){
  assert.throws(()=>report([a,{...a,...conflict}],catalog,from,to),/冲突/);
 }
 assert.throws(()=>report([a],catalog,from,to,new Set([7])));
 assert.throws(()=>report([a],catalog,'2026-12-12',to));
});
test('statistics: nonoverlapping chunks preserve every day through a leap year regardless of completion order',async()=>{
 const calls=[];let reading=0,max=0;
 const api={async statistics(a,b){
  calls.push([a,b]);max=Math.max(max,++reading);
  if(a==='2028-01-01')await new Promise(r=>setImmediate(r));
  const rows=[];
  for(let date=a;date<=b;date=shift(date,1))rows.push(order(date,date,1000));
  reading--;return rows;
 }};
 const records=await fetchRange(api,'2028-01-01','2028-12-31',()=>true);
 assert.equal(max,2);assert.equal(calls.length,12);assert.equal(records.length,366);
 for(let i=0;i<366;i++)assert.equal(records[i].date,shift('2028-01-01',i));
 const summary=report(records,catalog,'2028-01-01','2028-12-31');
 assert.equal(product(summary,cn).units.get('包').sum,366000);
 assert.equal(summary.count,366);
 for(const n of [1,7,28,31,32,62,63,90]){
  calls.length=0;
  const rs=await fetchRange(api,from,shift(from,n-1));
  assert.equal(rs.length,n);
  assert.equal(calls.length,Math.ceil(n/31));
  assert(calls.every(([a,b])=>a<=b&&b<=shift(a,30)));
 }
});
test('statistics: stale requests, unread chunks and wrong response windows do not yield any aggregate',async()=>{
 const bad={statistics:async()=>{throw Error('offline');}};
 await assert.rejects(fetchRange(bad,from,to,()=>false),{name:'AbortError'});
 let live=true;
 await assert.rejects(fetchRange({statistics:async()=>{live=false;return [];}},from,to,()=>live),{name:'AbortError'});
 await assert.rejects(fetchRange({statistics:async a=>a===from?[]:bad.statistics()},from,shift(from,89)),/offline/);
 for(const payload of [null,{},[order('wrong','2027-03-01',10)]]){
  await assert.rejects(fetchRange({statistics:async()=>payload},from,to),/分段数据异常/);
 }
 await assert.rejects(fetchRange(bad,to,from),/日期范围无效/);
});
test('statistics: synthetic submissions from the ten supported catalog versions and all scope combinations',()=>{
 const Core=require('../count-core.js'),Cloud=require('../cloud/core.cjs'),source=require('../current-order.json');
 for(const size of [129,137,138,142,144,146,147,149,150,151]){
  // Build through the app's compatibility mapper, then submit a fresh fake order.
  const prior={catalog:Array.from({length:size},()=>({}))};
  if(size>129&&size<149)prior.catalog[0]={id:'kr:59',name:'고추장(2kg)'};
  const version=Core.sourceFor(prior,source);
  assert.equal(version.products.length,size);
  for(let mask=0;mask<16;mask++){
   const d=Core.create(version,from,'count-synthetic-'+size+'-'+mask);
   if(mask)d.scope=['kr','cn','other','drinks'].filter((_,i)=>mask&(1<<i));
   const bought=new Set();
   for(const p of d.catalog){
    if(!Core.inScope(d,p))continue;
    if(p.unit){Core.edit(d,p.id,'quantity','1.125');bought.add(p.id);}
    Core.finish(d,p.id,!p.unit);
   }
   d.status='reviewed';d.reviewedAt='2027-02-01T10:00:00Z';
   const o={...Cloud.submission(d,Core,source),id:d.id,revision:1,orderStage:'finalized'};
   const data=report([o],source.products,from,from);
   assert.equal(data.count,1);
   for(const r of data.items){
    const exists=Object.hasOwn(d.items,r.p.id);
    assert.equal(r.present.has(from),exists);
    assert.equal(r.coverage.has(from),exists&&Core.inScope(d,r.p));
    assert.equal(r.dates.has(from),bought.has(r.p.id));
    if(r.dates.size)assert.equal(r.units.get(d.items[r.p.id].unit).sum,1125);
   }
  }
 }
});

// An actual scoped submission has a zero for every out-of-scope item.
// The statistics reader deliberately excludes them from coverage/totals.
test('real scoped order refuses a positive out-of-scope item before submission',()=>{
 const Core=require('../count-core.js'),Cloud=require('../cloud/core.cjs'),source=require('../current-order.json');
 const d=Core.create(source,from,'count-stats-scope-verification');d.scope=['kr'];
 for(const p of d.catalog)if(Core.inScope(d,p))Core.finish(d,p.id,true);
 d.status='reviewed';d.reviewedAt=from+'T10:00:00Z';
 const out=d.catalog.find(p=>!Core.inScope(d,p)&&p.unit);
 const o={...Cloud.submission(d,Core,source),id:d.id,revision:1,orderStage:'finalized'};
 assert.equal(o.quantities[out.id],0);
 assert.equal(report([o],source.products,from,from).items.find(r=>r.p.id===out.id).coverage.size,0);
 d.items[out.id].decision='order';d.items[out.id].quantity='1';
 assert.throws(()=>Cloud.submission(d,Core,source));
});

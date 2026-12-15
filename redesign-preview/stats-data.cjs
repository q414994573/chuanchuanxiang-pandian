'use strict';
const Period=require('./period.cjs'),Flow=require('./count-flow.cjs');
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const stamp=d=>Date.parse(d+'T00:00:00Z');
const shift=(d,n)=>iso(stamp(d)+86400000*n);
const weekday=d=>(new Date(stamp(d)).getUTCDay()+6)%7;
const today=()=>iso(Date.now()+9*3600000);
function range(day,mode){
 if(!Period.day(day)||!['week','month'].includes(mode))throw Error('请选择日期');
 const week=mode==='week',start=week?shift(day,-weekday(day)):day.slice(0,7)+'-01';
 const month=n=>iso(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1+n,1));
 const next=week?shift(start,7):month(1);
 return {start,end:shift(next,-1),next,prev:week?shift(start,-7):month(-1)};
}
function validateRange(from,to){
 if(!Period.official(from)||!Period.day(to)||from>to)throw Error('日期范围无效');
}
// The store accepts at most 31 inclusive days per query. A partially read
// period is never returned, even when a later request resolves first.
async function fetchRange(api,from,to,alive=()=>true){
 validateRange(from,to);
 const chunks=[],results=[];
 for(let start=stamp(from);start<=stamp(to);start+=31*86400000){
  chunks.push([iso(start),iso(Math.min(start+30*86400000,stamp(to)))]);
 }
 let next=0,stopped=false;
 function check(){
  if(!alive())throw Object.assign(Error('统计查询已取消'),{name:'AbortError'});
 }
 async function worker(){
  while(!stopped&&next<chunks.length){
   check();
   const i=next++,[a,b]=chunks[i];
   const records=await api.statistics(a,b);
   check();
   if(!Array.isArray(records)||records.some(r=>!Period.day(r?.date)||r.date<a||r.date>b))throw Error('统计分段数据异常');
   results[i]=records;
  }
 }
 try{
  await Promise.all([worker(),worker()]);
  check();
  return results.flat();
 }finally{stopped=true;}
}
const add=(a,b)=>{if(!Number.isSafeInteger(a+b))throw Error('数量过大');return a+b;};
const groups=new Set(Flow.CATS.map(([id])=>id));
function sameFields(a,b){
 if(a===b)return true;
 return !!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
}
function latestOrders(records,from,to){
 const latest=new Map();
 for(const o of records){
  if(typeof o?.id!=='string'||!o.id.trim())throw Error('订单编号异常');
  if(o.id.startsWith('test-'))continue;
  if(!Period.day(o.date))throw Error('订单日期异常');
  if(o.date<from||o.date>to)continue;
  if(!Number.isSafeInteger(o.revision)||o.revision<1)throw Error('版本异常');
  const last=latest.get(o.id);
  // A single cloud document has one immutable business date.
  if(last&&last.date!==o.date)throw Error('订单日期冲突');
  if(last?.revision===o.revision&&(last.mutationId!==o.mutationId||last.orderStage!==o.orderStage||
    last.snapshot!==o.snapshot||!sameFields(last.quantities,o.quantities)||!sameFields(last.units,o.units)))throw Error('版本冲突');
  if(!last||o.revision>last.revision)latest.set(o.id,o);
 }
 return [...latest.values()].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
}
function report(records,products,from,to,weekdays=new Set()){
 validateRange(from,to);
 if(!(weekdays instanceof Set)||[...weekdays].some(n=>!Number.isInteger(n)||n<0||n>6))throw Error('星期筛选异常');
 const days=[];
 for(let t=stamp(from);t<=stamp(to);t+=86400000)days.push(iso(t));
 const items=new Map(),ordered=new Set();
 function row(p){
  if(typeof p?.id!=='string'||!p.id.trim())throw Error('商品编号异常');
  if(!items.has(p.id))items.set(p.id,{p,catalogIndex:items.size,end:to,units:new Map(),dates:new Set(),coverage:new Set(),present:new Set(),sources:new Map(),count:0});
  return items.get(p.id);
 }
 products.forEach(row);
 if(items.size!==products.length)throw Error('商品编号重复');
 let count=0;
 for(const o of latestOrders(records,from,to)){
  if(o.orderStage!=='finalized')continue;
  if(weekdays.size&&!weekdays.has(new Date(stamp(o.date)).getUTCDay()))continue;
  const d=JSON.parse(o.snapshot);
  if(d?.date!==o.date||!Array.isArray(d.catalog)||!d.catalog.length||!o.quantities||!o.units)throw Error('订单资料不完整');
  if(Object.hasOwn(d,'scope')&&(!Array.isArray(d.scope)||!d.scope.length||new Set(d.scope).size!==d.scope.length||
   d.scope.some(k=>!groups.has(k))))throw Error('盘货范围异常');
  const seen=new Set();count++;ordered.add(o.date);
  for(const p of d.catalog){
   const r=row(p);
   if(seen.has(p.id))throw Error('商品编号异常');
   seen.add(p.id);
   // Presence, coverage and a positive order are different facts.
   r.present.add(o.date);
   const cat=Flow.catOf(p);
   if(!groups.has(cat))throw Error('商品分类异常');
   if(d.scope&&!d.scope.includes(cat))continue;
   const n=o.quantities[p.id],unit=o.units[p.id]??'';
   if(!Number.isSafeInteger(n)||n<0||n>1000000000)throw Error('数量异常');
   if(typeof unit!=='string'||(n&&!unit.trim()))throw Error('缺少单位');
   r.coverage.add(o.date);
   if(!r.sources.has(o.date))r.sources.set(o.date,[]);
   r.sources.get(o.date).push({id:o.id,revision:o.revision,n,unit});
   if(!n)continue;
   r.count++;r.dates.add(o.date);
   if(!r.units.has(unit))r.units.set(unit,{unit,sum:0,byDay:new Map()});
   const u=r.units.get(unit);u.sum=add(u.sum,n);u.byDay.set(o.date,add(u.byDay.get(o.date)||0,n));
  }
  if(Object.keys(o.quantities).some(id=>!seen.has(id)))throw Error('订货目录不完整');
 }
 return {count,ordered,days,items:[...items.values()].sort((a,b)=>b.dates.size-a.dates.size||b.count-a.count)};
}
// Pass a product's coverage set for the frequency denominator. Calendar
// counts without coverage are retained only for the original series API.
function series(u,days,coverage){
 const daily=days.map(day=>({day,n:u.byDay.get(day)||0}));
 let high=null,low=null;
 const week=Array.from('一二三四五六日',label=>({label,n:0,times:0,days:0}));
 for(const {day,n} of daily){
  if(coverage&&!coverage.has(day))continue;
  const w=week[weekday(day)];w.n=add(w.n,n);w.days++;
  if(n){w.times++;high=Math.max(high??n,n);low=Math.min(low??n,n);}
 }
 return {daily,week,high,low};
}
module.exports={range,report,series,today,shift,fetchRange};

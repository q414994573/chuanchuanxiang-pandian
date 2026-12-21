'use strict';

const Flow=require('./count-flow.cjs'), Names=require('./product-names.cjs');
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const dayDiff=(end,start)=>(Date.parse(end)-Date.parse(start))/86400000;
const filled=value=>value!=null&&String(value).trim()!=='';

function inRange(value,min,max){
 if(!filled(min)&&!filled(max))return true;
 return value!==null&&(!filled(min)||value>=Number(min))&&(!filled(max)||value<=Number(max));
}

// A missing unit can be called zero only when the product was actually
// covered and no quantity was ordered in any other unit.
function unitSum(r,unit){
 if(!r?.coverage.size)return null;
 return r.units.get(unit)?.sum??(r.units.size?null:0);
}
function comparison(r,previous,unit){
 if(!unit){
  const units=new Set([...r.units.keys(),...(previous?.units.keys()||[])]);
  // Every previously ordered unit fell to zero. This is unambiguous
  // only if we covered the product and did not order any other unit.
  if(units.size>1&&r.coverage.size&&!r.units.size&&previous?.coverage.size)return {change:-100,trend:'down'};
  if(units.size>1)return {change:null,trend:''};
  unit=units.values().next().value;
 }
 const a=unitSum(r,unit),b=unitSum(previous,unit);
 if(a===null||b===null)return {change:null,trend:''};
 return {change:b?(a-b)*100/b:null,trend:a>b?'up':a<b?'down':'flat'};
}

// Quantity variation uses positive daily totals, not individual tickets.
// Work in integer thousandths until the final ratios.
function coefficient(u){
 if(!u||u.byDay.size<5||!u.sum)return null;
 const mean=u.sum/u.byDay.size;
 let ss=0;
 for(const x of u.byDay.values())ss+=(x-mean)**2;
 return Math.sqrt(ss/u.byDay.size)*100/mean;
}

// Product cards, rankings and the calendar share this precedence. The caller
// checks for a finalized order in the period/day before looking at the item.
function productStatus(r,day){
 const has=set=>day?set?.has(day):set?.size;
 return has(r?.dates)?'ordered':has(r?.coverage)?'zero':has(r?.present)?'outside':'absent';
}
function metrics(r,previous,unit=''){
 const days=r.dates.size,base=r.coverage.size;
 const rate=base?days*100/base:null;
 const status=productStatus(r);
 const activity=base<5?'insufficient':rate>=70?'high':rate<30?'low':'medium';
 let first,last;
 for(const d of r.dates){
  if(!first||d<first)first=d;
  if(!last||d>last)last=d;
 }
 const gap=days>=2?dayDiff(last,first)/(days-1):null;
 const idle=last&&r.end?dayDiff(r.end,last):null;
 const u=unit?r.units.get(unit):r.units.size===1?r.units.values().next().value:null;
 const cv=coefficient(u);
 const variation=cv===null?'':cv<=20?'steady':cv<=50?'normal':'large';
 return {rate,days,gap,idle,cv,variation,activity,status,...comparison(r,previous,unit)};
}

function matches(m,f){
 if((f.status&&m.status!==f.status)||(f.activity&&m.activity!==f.activity)||
    (f.variation&&m.variation!==f.variation)||(f.trend&&m.trend!==f.trend))return false;
 if(!inRange(m.days,f.daysMin,f.daysMax)||!inRange(m.rate,f.rateMin,f.rateMax)||
    !inRange(m.gap,f.gapMin,f.gapMax))return false;
 // Most recent N days includes the end day. "More than 30" is strictly >30.
 if(f.recent&&(m.idle===null||(f.recent==='older30'?m.idle<=30:m.idle>=Number(f.recent))))return false;
 return true;
}

const sorts=new Map([
 ['rateDesc',['rate',-1]],['rateAsc',['rate',1]],['daysDesc',['days',-1]],
 ['gapDesc',['gap',-1]],['idle',['idle',-1]],['growth',['change',-1]],
 ['decline',['change',1]],['variance',['cv',-1]],['catalog',['catalog',1]]
]);

function filterRows(data,prior,f={},aliasesOf=()=>[]){
 const priorById=new Map(prior?.items.map(r=>[r.p.id,r]));
 const words=String(f.query||'').trim().split(/\s+/).filter(Boolean).map(norm);
 const sort=sorts.get(f.sort);
 const rows=[];
 data.items.forEach((r,i)=>{
  const p=r.p;
  if(f.cats?.length&&!f.cats.includes(Flow.catOf(p)))return;
  if(f.unit&&!r.units.has(f.unit))return;
  if(words.length){
   const names=[p.name,p.alias,Names.large(p),Names.small(p),...Names.searchNames(p),...aliasesOf(p)].map(norm);
   if(!words.every(word=>names.some(name=>name.includes(word))))return;
  }
  const m=metrics(r,priorById.get(p.id),f.unit);
  if(!matches(m,f))return;
  const value=sort?.[0]==='catalog'?r.catalogIndex:m[sort?.[0]];
  rows.push({r,i,value});
 });
 // A sort never filters out rows, even if eligibility differs by metric.
 if(sort)rows.sort((a,b)=>{
  const av=Number.isFinite(a.value),bv=Number.isFinite(b.value);
  return (av&&bv?(a.value-b.value)*sort[1]:Number(bv)-Number(av))||a.i-b.i;
 });
 return rows.map(({r,i})=>({r,i}));
}
module.exports={filterRows,metrics,productStatus};

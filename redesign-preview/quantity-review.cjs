'use strict';
const Period=require('./period.cjs');
const Flow=require('./count-flow.cjs');
const Result=require('./item-result.cjs');
const Cloud=require('../cloud/core.cjs');

// Amounts in cloud orders are integers in thousandths, even for weight units.
function unusual(amount,base){
 return [amount,base].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1e9) &&
   (amount>=3*base || base>=3*amount);
}
function typoRisk(current,last){
 try{return unusual(Cloud.quantity(String(current??'').trim()),Cloud.quantity(String(last??'').trim()));}
 catch{return false;}
}
const key=(id,unit)=>JSON.stringify([id,unit]);
function index(records,day){
 const refs=new Map();
 if(!Period.official(day))return refs;
 for(const o of records){
  if(!o.id||o.id.startsWith('test-')||!Period.official(o.date)||o.date>=day||o.orderStage!=='finalized')continue;
  let d;try{d=JSON.parse(o.snapshot);}catch{continue;}
  if(d?.date!==o.date||!Array.isArray(d.catalog))continue;
  for(const p of d.catalog){
   if(!p?.id||d.scope&&!d.scope.includes(Flow.catOf(p)))continue;
   const n=o.quantities?.[p.id],unit=o.units?.[p.id];
   if(!Number.isSafeInteger(n)||n<=0||n>1e9||!Result.validUnit(p.id,unit))continue;
   const k=key(p.id,unit),prev=refs.get(k);
   const time=o.createdAt?.toMillis?.()||0;
   if(!prev||prev.date<o.date||prev.date===o.date&&time>prev.time)refs.set(k,{amount:n,unit,date:o.date,time});
  }
 }
 return refs;
}
function previous(refs,d,id){
 const row=d?.items?.[id];
 return row&&refs?.get(key(id,row.unit));
}
function draftRisk(refs,d,p){
 if(!d||Result.current(d,p.id)!=='已订')return null;
 const ref=previous(refs,d,p.id);
 if(!ref||ref.date>=d.date)return null;
 const row=d.items[p.id];
 if(!typoRisk(row.quantity,ref.amount/1000))return null;
 return {id:p.id,from:ref.amount/1000+ref.unit,to:row.quantity+row.unit,source:ref.date};
}
function changeRisk(id,c){
 if(!c)return null;
 const {base,raw,unit}=c;
 if(!base?.amount||!raw)return null;
 const cancel=/^0+(?:\.0{1,3})?$/.test(raw);
 if(!cancel&&base.unit===unit&&!typoRisk(raw,base.amount/1000))return null;
 return {id,from:base.amount/1000+base.unit,to:cancel?'本次不订':raw+unit,source:'本单原数'};
}
function summary(rows,name){
 return rows.map(r=>name(r.id)+'　'+r.source+' '+r.from+' → '+r.to).join('\n');
}
function panel(rows,name,escape,editable=false){
 if(!rows.length)return '';
 const lines=rows.map(r=>{
  const text=escape(summary([r],name));
  return editable?'<button type="button" class="review-line" data-act="warn" data-id="'+escape(r.id)+'">'+text+' ›</button>':'<div class="review-line">'+text+'</div>';
 }).join('');
 return '<details class="card qty-review"><summary>请核对数量 · '+rows.length+' 样</summary>'+lines+'</details>';
}
module.exports={unusual,typoRisk,index,previous,draftRisk,changeRisk,summary,panel};

'use strict';
const {progressSeen}=require('./count-flow.cjs');
const state=(d,id)=>{
 const r=d.items[id];
 return (d.deferred?.[id]?'待定':'')+(r.decision==='skip'?'不订':r.quantity?r.quantity+r.unit:'未盘');
};
function events(d){
 const t=d?.trace;
 return t?.id===d.id&&Array.isArray(t.events)?t.events.filter(e=>e&&typeof e.n==='string'&&typeof e.u==='string'&&Number.isFinite(e.t)&&typeof e.k==='string'&&(!e.left||Array.isArray(e.left))):[];
}
function hint(d,id,uid,kind){
 if(uid)(d.traceHints??={})[id]={uid,kind};
}
function record(before,d,Core,uid,name,kind='save',local=null){
 const old=events(before),add=[],t=Date.now();
 const push=(k,extra)=>add.push({k,t,u:uid,n:name,...extra});
 delete d.traceHints;
 if(kind==='save'||kind==='amend'){
  for(const p of d.catalog){
   const id=p.id,a=state(before,id),b=state(d,id);
   if(a===b)continue;
   const h=local?.traceHints?.[id];
   const direct=h?.uid===uid&&h.kind==='next'&&b==='不订'&&a==='未盘';
   const erased=h?.uid===uid&&h.kind==='erased'&&b==='不订';
   push(kind==='amend'?'定稿后修改':erased?'删空后不订':direct?'直接下一项':b.startsWith('待定')?'标为待定':b==='不订'?'确认不订':b==='未盘'?'清空数量':'填写订货',{id,a,b});
  }
  const last=old.findLast(e=>e.id&&e.k!=='定稿后修改');
  if(kind==='save'&&add.length&&last&&last.u!==uid){
   const left=before.catalog.filter(p=>Core.inScope(before,p)&&!progressSeen(before,p.id)).map(p=>p.id);
   add.unshift({k:'换人操作',t,u:uid,n:name,from:last.n,left});
  }
 }else push(kind==='reopen'?'重新打开':'确认整单');
 if(!add.length)return;
 const list=old.concat(add);
 const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
 delete d.trace;
 const budget=Math.min(100000,395000-bytes(d));
 let size=128,i=list.length;
 while(i>0&&list.length-i<800&&(size+=bytes(list[i-1])+1)<=budget)i--;
 if(budget>128)d.trace={id:d.id,partial:i>0||!!before.trace?.partial,events:list.slice(i)};
}
module.exports={events,state,record,hint,open:options=>require('./trace-view.cjs')(options)};

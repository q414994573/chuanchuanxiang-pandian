'use strict';
const {complete}=require('./item-result.cjs');
const {CATS}=require('./count-flow.cjs');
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
function record(before,d,Core,uid,name,kind='save',local=null,roll=null){
 const old=events(before),add=[],t=Date.now();
 const push=(k,extra)=>add.push({k,t,u:uid,n:name,...extra});
 delete d.traceHints;
 if(kind==='save'||kind==='amend'){
  for(const p of d.catalog){
   const id=p.id,a=state(before,id),b=state(d,id);
   if(a===b)continue;
   // Only a committed transition can explain a clear. Older records may be
   // ordinary edits and must never be relabelled when viewing a later scope.
   if(kind==='save'&&Core.inScope(before,p)&&!Core.inScope(d,p)&&b==='未盘'){
    push('移出范围并清空',{id,a,b:'已移出'});
    continue;
   }
   const h=local?.traceHints?.[id];
   const direct=h?.uid===uid&&h.kind==='next'&&b==='不订'&&a==='未盘';
   const erased=h?.uid===uid&&h.kind==='erased'&&b==='不订';
   push(kind==='amend'?'定稿后修改':erased?'删空后不订':direct?'直接下一项':b.startsWith('待定')?'标为待定':b==='不订'?'确认不订':b==='未盘'?'清空数量':'填写订货',{id,a,b});
  }
  const last=old.findLast(e=>e.id&&e.k!=='定稿后修改')||before.trace?.lastActor;
  if(kind==='save'&&add.length&&last&&last.u!==uid){
   const left=before.catalog.filter(p=>Core.inScope(before,p)&&!complete(before,p.id)).map(p=>p.id);
   add.unshift({k:'换人操作',t,u:uid,n:name,from:last.n,left});
  }
  // A scope-only change (including re-adding an empty group) is an order
  // event. It cannot claim a product or create an extra handoff.
  if(kind==='save'&&Array.isArray(before.scope)&&Array.isArray(d.scope)){
   const changes=[];
   for(const [cat,,title] of CATS){
    const was=before.scope.includes(cat),now=d.scope.includes(cat);
    if(was!==now)changes.push((now?'加入':'移出')+title);
   }
   if(changes.length)push('调整盘货范围 · '+changes.join('、'));
  }
 }else push(kind==='reopen'?'重新打开':'确认整单');
 if(!add.length)return;
 const list=old.concat(add);
 const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
 delete d.trace;
 const budget=Math.min(100000,395000-bytes(d));
 let size=128,i=list.length;
 while(i>0&&list.length-i<800&&(size+=bytes(list[i-1])+1)<=budget)i--;
 // Historical imports without a cloud transaction retain their partial flag.
 // A live save seals the entire previous page before starting its successor.
 if(roll){
  const prev=before.trace?.id===before.id?before.trace:null;
  const last=list.findLast(e=>e.id&&e.k!=='定稿后修改')||prev?.lastActor;
  const trace={id:d.id,partial:!!prev?.partial,events:list};
  if(prev?.previous)trace.previous=prev.previous;
  if(last)trace.lastActor={u:last.u,n:last.n};
  if(list.length>800||bytes(trace)>budget){
   if(!old.length)throw Error('本单空间不足，已保留本机修改，请先备份');
   trace.events=add;
   trace.previous=roll();
   if(!trace.previous||add.length>800||bytes(trace)>budget)throw Error('未能完整保存轨迹，已保留本机输入，请先备份');
  }
  d.trace=trace;
  return;
 }
 if(budget>128)d.trace={id:d.id,partial:i>0||!!before.trace?.partial,events:list.slice(i)};
}
// Keep expanded pages in a read-only view. Never merge them into the live head.
async function expand(d,read){
 if(!d?.trace?.previous)return d;
 const parts=[events(d)],visited=new Set();
 let page=d,partial=!!d.trace.partial;
 while(page.trace?.previous){
  const key=page.trace.previous;
  if(typeof key!=='string'||!/^[a-zA-Z0-9-]{10,80}$/.test(key)||visited.has(key))throw Error('轨迹存档指向异常');
  visited.add(key);
  page=await read(key);
  if(!page||page.id!==d.id||page.trace?.id!==d.id||!Array.isArray(page.trace.events)||events(page).length!==page.trace.events.length)throw Error('轨迹存档未核实');
  partial=partial||!!page.trace.partial;parts.push(events(page));
 }
 return {...d,trace:{id:d.id,partial,events:parts.reverse().flat()}};
}
module.exports={expand,events,state,record,hint,open:options=>require('./trace-view.cjs')(options)};

'use strict';
const C=require('../cloud/core.cjs');
const Time=require('./display-time.cjs');
const Flow=require('./count-flow.cjs');
const Labels=require('./product-labels.cjs');
const Result=require('./shared-draft.cjs').result;
const lifetime=8*3600000;
const members=['大伟','于姐','老板娘'];
const live=(m,now)=>Number.isFinite(m.at)&&now<m.at+lifetime;
function qty(n,unit){return n?C.textQuantity(n)+unit:'不订';}
function line(c,p,scope){
 const cat=Flow.catOf(p),unitOnly=!c.before&&!c.after;
 const previous=scope?.added.has(cat)?'未覆盖':unitOnly?c.beforeUnit||'未选':qty(c.before,c.beforeUnit);
 const next=scope?.out.has(cat)?'移出本单范围':unitOnly?c.unit||'未选':qty(c.after,c.unit);
 return {...c,cat,label:Flow.largeName(p),sub:Labels.small(p),previous,next,
  action:scope?.out.has(cat)?'移出':unitOnly?'改单位':!c.before?'新增':!c.after?'取消':'改量'};
}
// Only the immutable, complete confirmed chain can generate a group message.
// A reopen is a draft, never an order in its own right.
function derive(order,versions){
 if(order?.orderStage!=='finalized'||!order.mutationId||!order.id||!versions?.length||
    versions.length!==order.revision||versions[0]?.mutationId!==order.mutationId)return null;
 const catalog=JSON.parse(order.snapshot).catalog,products=new Map(catalog.map(p=>[p.id,p]));
 if(!products.size||products.size!==catalog.length)return null;
 const messages=[],used=new Set();
 let prev=null,rev=0,stage=null;
 for(const row of versions.slice().reverse()){
  if(!row||row.revision!==++rev||!row.mutationId||used.has(row.mutationId)||
     (row.id&&row.id!==order.id)||(row.date&&row.date!==order.date)||
     !['pending','finalized'].includes(row.orderStage))return null;
  used.add(row.mutationId);
  const snap=JSON.parse(row.snapshot);
  if(!snap||snap.id&&snap.id!==order.id&&'test-'+snap.id!==order.id||
      snap.date&&order.date&&snap.date!==order.date||!Array.isArray(snap.catalog)||
      snap.catalog.length!==products.size||new Set(snap.catalog.map(p=>p.id)).size!==products.size||snap.catalog.some(p=>!products.has(p.id)))return null;
  for(const p of catalog){
   const n=row.quantities?.[p.id],unit=row.units?.[p.id];
   if(!Number.isSafeInteger(n)||n<0||n>1000000000||typeof unit!=='string'||(n>0&&!Result.validUnit(p.id,unit)))return null;
   if(rev===order.revision&&(n!==order.quantities[p.id]||unit!==order.units[p.id]))return null;
  }
  const reopened=stage==='pending';stage=row.orderStage;
  if(stage==='pending')continue;
  if(!row.updatedBy)return null;
  const scope=prev&&Time.scopeChange(prev,row);
  const edits=prev?C.changes(catalog,prev.quantities,row.quantities,row.units,prev.units).map(c=>line(c,products.get(c.id),scope)):[];
  if(!prev||reopened||edits.length||scope){
   const counts=Flow.CATS.filter(([cat])=>!snap.scope||snap.scope.includes(cat)).map(([cat,short,label])=>
    ({cat,short,label,n:catalog.filter(p=>Flow.catOf(p)===cat&&row.quantities[p.id]>0).length}));
   const first=!prev;
   const parts=edits.map(c=>c.id);
   if(scope)parts.push('scope');
   if(!parts.length)parts.push('whole');
   messages.push({id:row.mutationId,revision:rev,uid:row.updatedBy,name:row.updatedByName||'店员',at:Time.millis(row.updatedAt),
    date:order.date,scope:scope?.note||'',first,reopened,counts,total:counts.reduce((sum,c)=>sum+c.n,0),edits,parts});
  }
  prev=row;
 }
 if(stage!=='finalized')return null;
 return {order,messages,products,byId:new Map(messages.map(m=>[m.id,m]))};
}
function build(order,versions){
 try{return derive(order,versions);}catch{return null;}
}
// Only unread messages may be selected. Always end the overview at the
// current confirmed revision, including a zero-quantity choice of unit.
function summaryValue(order,change,cats){
 if(!cats.has(change.cat))return '已移出本单';
 const amount=order.quantities[change.id],unit=order.units[change.id];
 return !amount&&change.action==='改单位'?unit||'未选':qty(amount,unit);
}
function summary(model,list){
 const rows=new Map(),scopes=[];
 for(const m of list){
  if(m.scope)scopes.push({m,note:m.scope});
  for(const c of m.edits){
   const item=rows.get(c.id)||{...c,steps:[]};
   item.steps.push({m,c});
   item.after=c.after;item.unit=c.unit;item.next=c.next;
   item.restored=item.previous===item.next;
   item.multiple=item.steps.length>1;
   rows.set(c.id,item);
  }
 }
 return {changes:[...rows.values()],scopes};
}
// Completed parts are indexed by mutation, never by a high-water mark.
// Reading a later message must not hide an unseen change in the middle.
function ledger({uid,id,key,storage,now,post,changed}){
 const partial=new Map(),done=new Set(),pending=new Set(),sending=new Set(),receipts=new Map();
 const storageKey=key+':thread:1:'+JSON.stringify([uid,id]);
 const persist=()=>{try{storage.setItem(storageKey,JSON.stringify([...pending]));}catch{}};
 try{const data=JSON.parse(storage.getItem(storageKey));if(Array.isArray(data))for(const k of data)if(typeof k==='string')pending.add(k);}catch{}
 const unread=m=>m.uid!==uid&&live(m,now())&&!done.has(m.id)&&!pending.has(m.id);
 function send(m){
  if(!post||sending.has(m.id)||!pending.has(m.id)||m.uid===uid)return;
  if(!live(m,now())){pending.delete(m.id);persist();return;}
  sending.add(m.id);
  Promise.resolve().then(()=>post(m.id)).then(()=>{
   done.add(m.id);pending.delete(m.id);persist();
  },()=>{}).finally(()=>sending.delete(m.id));
 }
 function see(m,part){
  if(!unread(m)||!m.parts.includes(part))return false;
  const parts=partial.get(m.id)||new Set();parts.add(part);partial.set(m.id,parts);
  if(parts.size!==m.parts.length)return false;
  pending.add(m.id);partial.delete(m.id);persist();send(m);changed();return true;
 }
 function sync(rows){
  receipts.clear();
  for(const r of rows){
   if(!r?.uid||!r.mutationId||!r.name||!Number.isFinite(r.readAt)||r.readAt<=0||
      !Number.isFinite(new Date(r.readAt).getTime()))continue;
   if(r.uid===uid){pending.delete(r.mutationId);done.add(r.mutationId);}
   if(!receipts.has(r.mutationId))receipts.set(r.mutationId,new Map());
   const group=receipts.get(r.mutationId);
   if(!group.has(r.uid)||r.readAt<group.get(r.uid).readAt)group.set(r.uid,r);
  }
  persist();changed();
 }
 function peers(m){
  if(m.uid!==uid||!members.includes(m.name))return [];
  const times=new Map();
  for(const r of receipts.get(m.id)?.values()||[]){
   if(r.uid!==uid&&r.readAt<(times.get(r.name)??Infinity))times.set(r.name,r.readAt);
  }
  return members.filter(n=>n!==m.name).map(name=>({name,readAt:times.get(name)}));
 }
 // Only reminders and new acknowledgements expire. Keep confirmed timestamps
 // in the sender's view for as long as the corresponding revision is available.
 function receipt(m){
  const rows=peers(m);
  if(!rows.length)return null;
  const missing=rows.filter(r=>r.readAt===undefined).length;
  const state=!missing?'read':live(m,now())?'unread':'incomplete';
  return {state,missing,rows};
 }
 return {unread,see,sync,peers,receipt,retry(model){for(const m of model.messages)send(m);}};
}
module.exports={build,live,lifetime,qty,line,summary,summaryValue,members,ledger};

'use strict';

const {changes,textQuantity}=require('../cloud/core.cjs');
const {catOf}=require('./count-flow.cjs');
const {events,state}=require('./trace.cjs');
const {ownerOf}=require('./trace-filter.cjs');

const name=x=>typeof x==='string'?x.trim():'';
const validAmount=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000000;

// History is queried under one order document. Older revisions don't carry
// their own document ID. Never borrow another order's item trace or scope.
function context(version,order){
 let d;
 try{d=JSON.parse(version.snapshot);}catch{return null;}
 if(!d||!Array.isArray(d.catalog))return null;
 if(d.id&&order.id&&d.id!==order.id&&'test-'+d.id!==order.id)return {foreign:true};
 if(d.date&&(version.date||order.date)&&d.date!==(version.date||order.date))return {foreign:true};
 const products=new Map(d.catalog.map(p=>[p?.id,p]));
 const latest=new Map(),list=events(d);
 // Do not fall back to an older person's matching result when an event was
 // unreadable. A missing earlier page is fine if this page has the last edit.
 if(d.id&&list.length===d.trace?.events?.length){
  for(const event of list)if(event.id)latest.set(event.id,event);
 }
 const last=list.at(-1);
 const confirmed=!!(last&&!last.id&&last.k==='确认整单'&&name(last.u)&&last.u===version.updatedBy&&
   name(last.n)&&name(last.n)===name(version.updatedByName)&&list.length===d.trace?.events?.length);
 return {d,products,latest,confirmed};
}

// Quantities are stored in thousandths on the committed revision. The
// snapshot can retain a different spelling (1.50) or predate a legacy edit.
function side(ctx,id,n,unit){
 const p=ctx?.products.get(id),d=ctx?.d;
 if(ctx&&!p)return {value:'目录未见',actor:''};
 if(Array.isArray(d?.scope)&&!d.scope.includes(catOf(p)))return {value:'未覆盖',actor:''};
 const item=d?.items?.[id];
 if(!n&&item?.decision==='pending')return {value:'未盘',actor:''};
 const value=n?textQuantity(n)+unit:'不订';
 if(!item||d.deferred?.[id])return {value,actor:''};
 const matches=n?item.decision==='order'&&item.unit===unit&&Math.round(Number(item.quantity)*1000)===n:item.decision==='skip';
 if(!matches)return {value,actor:''};
 const raw=state(d,id),event=ctx.latest.get(id);
 const owner=event&&name(event.u)&&name(event.a)&&event.a!==event.b&&ownerOf(d,id,[event],raw);
 return {value,raw,actor:owner?name(owner.n):'',event:owner};
}

function confirmedProductEdits(order,history,products){
 const edits=new Map(),head=history?.[0];
 if(order?.orderStage!=='finalized'||head?.orderStage!=='finalized'||!order.mutationId||
    head.revision!==order.revision||head.mutationId!==order.mutationId)return edits;
 const mutations=new Set();
 let previous=null,previousContext,lastRevision=0;
 for(let i=history.length-1;i>=0;i--){
  const saved=history[i];
  if(!Number.isSafeInteger(saved?.revision)||saved.revision<=lastRevision||
     (saved.id&&saved.id!==order.id)||(saved.date&&order.date&&saved.date!==order.date)||
     mutations.has(saved.mutationId))return new Map();
  if(saved.mutationId)mutations.add(saved.mutationId);
  if(saved.revision!==lastRevision+1)previous=null;
  lastRevision=saved.revision;
  // An explicit pending version marks a reopen. A broken chain is different:
  // only compare new confirmed pairs after the gap.
  if(saved.orderStage==='pending')continue;
  if(saved.orderStage!=='finalized'||!saved.quantities||!saved.units){previous=null;continue;}
  let current;
  if(previous){
   for(const c of changes(products,previous.quantities,saved.quantities,saved.units,previous.units)){
    if(!validAmount(c.before)||!validAmount(c.after)||(c.before&&!name(c.beforeUnit))||(c.after&&!name(c.unit)))continue;
    if(current===undefined)current=context(saved,order);
    if(previousContext===undefined)previousContext=context(previous,order);
    if(current?.foreign||previousContext?.foreign)return new Map();
    const from=side(previousContext,c.id,c.before,c.beforeUnit);
    const to=side(current,c.id,c.after,c.unit);
    const reopened=saved.revision!==previous.revision+1;
    // Legacy versions can retain an older snapshot. An immediate amendment
    // must have its own matching transition, not an unrelated old action.
    if(!reopened&&to.actor&&(to.event.k!=='定稿后修改'||to.event.a!==(from.raw||from.value)))to.actor='';
    const unitOnly=!c.before&&!c.after;
    if(unitOnly&&(from.value!=='不订'||to.value!=='不订'))continue;
    const before=unitOnly?(c.beforeUnit||'未选'):from.value;
    const after=unitOnly?(c.unit||'未选'):to.value;
    if(before===after)continue;
    if(!edits.has(c.id))edits.set(c.id,[]);
    edits.get(c.id).push({
     previousRevision:previous.revision,previousAt:previous.updatedAt,previousActor:name(previous.updatedByName),
     previousConfirmed:!!previousContext?.confirmed,
     revision:saved.revision,at:saved.updatedAt,actor:name(saved.updatedByName),
     reopened,unitOnly,before,after,
     // A zero-to-zero unit change does not write a per-item quantity event.
     beforeActor:unitOnly?'':from.actor,afterActor:unitOnly?'':to.actor,
     label:unitOnly?'单位 '+before+' → '+after+'（不订）':before+' → '+after
    });
   }
  }
  previous=saved;
  previousContext=current;
 }
 return edits;
}
module.exports={confirmedProductEdits};

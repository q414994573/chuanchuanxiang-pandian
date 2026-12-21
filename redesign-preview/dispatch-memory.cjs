'use strict';
// One local baseline per member, supplier category and actual handoff route.
// Nothing here marks an order sent, writes group receipts or contacts a supplier.
const Flow=require('./count-flow.cjs');
const C=require('../cloud/core.cjs');
const Time=require('./display-time.cjs');
const labels={copy:'复制',share:'分享'};
const channels=Object.keys(labels);
const keyPrefix=':supplier-slip-v1:';
const keyFor=(ctx,cat,route)=>ctx.namespace+keyPrefix+JSON.stringify([ctx.uid,cat,route]);
const same=(record,ctx)=>record?.id===ctx.id&&record.date===ctx.date&&record.uid===ctx.uid;
const positive=n=>Number.isSafeInteger(n)&&n>0;
// The shared head advances across orders. Order revisions start over at 1.
// Older slips lack the head, so compare business days, never device clocks.
function compare(a,b){
 if(same(a,b))return a.revision-b.revision;
 if(positive(a.headRevision)&&positive(b.headRevision))return a.headRevision-b.headRevision;
 if(a.date!==b.date)return a.date>b.date?1:-1;
 return Number(positive(a.headRevision))-Number(positive(b.headRevision));
}
const token=r=>r&&JSON.stringify([r.id,r.date,r.revision,r.at]);
const validRows=rows=>Array.isArray(rows)&&rows.length<=512&&rows.every(r=>
 r&&typeof r.id==='string'&&typeof r.name==='string'&&typeof r.qty==='string'&&typeof r.unit==='string'
)&&new Set(rows.map(r=>r.id)).size===rows.length;
function changes(before,now){
 const prev=new Map(before.map(r=>[r.id,r])),current=new Map(now.map(r=>[r.id,r]));
 const rows=[];
 for(const id of new Set([...prev.keys(),...current.keys()])){
  const a=prev.get(id),b=current.get(id);
  if(a&&b&&a.name===b.name&&a.qty===b.qty&&a.unit===b.unit)continue;
  const name=a&&b&&a.name!==b.name?a.name+' → '+b.name:(a||b).name;
  const alias=(b||a).alias;
  rows.push({name:name+(typeof alias==='string'&&alias?'（'+alias+'）':''),
   before:a?a.qty+a.unit:'不订',after:b?b.qty+b.unit:'不订'});
 }
 return rows;
}
function create(storage){
 // A storage quota failure must not convert a successful system handoff to
 // failure. Keep the missing receipt for the current page, labelled as such.
 const transient=new Map();
 function read(key){
  const fallback=transient.get(key);
  try{
   const raw=storage().getItem(key);
   if(!raw)return fallback;
   const r=JSON.parse(raw);
   if(!positive(r.revision)||!positive(r.at)||!validRows(r.rows)||typeof r.id!=='string'||!/^\d{4}-\d\d-\d\d$/.test(r.date))return fallback;
   if(fallback&&compare(fallback,r)>=0)return fallback;
   return r;
  }catch{return fallback;}
 }
 function begin(ctx,cat){
  // Only non-shared orders need a snapshot for ambiguous same-day handoffs.
  // Sharing can fall back to copying. Do not write either route on this path.
  if(positive(ctx.headRevision))return;
  ctx.prior=Object.fromEntries(channels.map(route=>[route,token(read(keyFor(ctx,cat,route)))]));
 }
 function remember(ctx,cat,route,rows){
  if(!Object.hasOwn(labels,route)||!Object.hasOwn(Flow.NAMES,cat)||!ctx.uid||!ctx.id||!positive(ctx.revision)||!validRows(rows))return false;
  const key=keyFor(ctx,cat,route),prior=read(key);
  // An older tab or an older completion may see a newer baseline.
  if(prior){
   const distance=compare(prior,ctx);
   if(distance>0||distance===0&&!same(prior,ctx)&&ctx.prior&&ctx.prior[route]!==token(prior))return 'superseded';
  }
  const value={uid:ctx.uid,id:ctx.id,date:ctx.date,revision:ctx.revision,at:Date.now(),cat,route,rows};
  if(positive(ctx.headRevision))value.headRevision=ctx.headRevision;
  try{
   storage().setItem(key,JSON.stringify(value));
   transient.delete(key);return true;
  }catch{transient.set(key,{...value,transient:true});return false;}
 }
 function review(ctx,catalog,confirmed,cats=Flow.CATS){
  if(!ctx?.uid||!ctx?.id||!confirmed||confirmed.id!==ctx.id||confirmed.date!==ctx.date||confirmed.revision!==ctx.revision)return [];
  const result=[];
  for(const [cat,short,title] of cats){
   const receipts=[];
   for(const route of channels){
    const r=read(keyFor(ctx,cat,route));
    if(r&&same(r,ctx)&&r.cat===cat&&r.route===route&&r.revision<=ctx.revision)receipts.push(r);
   }
   if(!receipts.length)continue;
   // Compare only the accepted order. A local amendment, search or chat
   // filter must never erase a warning or introduce a fictitious change.
   const rows=catalog.filter(p=>Flow.catOf(p)===cat&&confirmed.quantities[p.id]>0)
    .map(p=>({id:p.id,name:Flow.largeName(p),alias:Flow.smallName(p),qty:C.textQuantity(confirmed.quantities[p.id]),unit:confirmed.units[p.id]}));
   const removed=ctx.scope&&!ctx.scope.includes(cat);
   const differences=receipts.map(r=>({...r,items:changes(r.rows,rows)}));
   const stale=differences.filter(r=>removed||r.items.length);
   result.push({cat,short,title,differences,stale,removed});
  }
  return result;
 }
 return {begin,remember,review};
}
function names(records){return records.map(r=>labels[r.route]).join('、');}
function summary(reviews,current,escape){
 const changed=reviews.filter(r=>r.stale.length);
 if(!changed.length)return '';
 const first=changed.find(r=>r.cat===current)||changed[0];
 const categories=changed.map(r=>r.short).join('、');
 const routes=[...new Set(changed.flatMap(r=>r.stale.map(d=>labels[d.route])))].join('、');
 return '<button type="button" data-act="dispatch-review" data-cat="'+escape(first.cat)+'" style="width:100%;min-height:44px;padding:5px 7px;margin:2px 0;border:1px solid #edd3a3;border-radius:9px;background:#ffefd6;color:#793900;font-size:14px;line-height:1.3;font-weight:700">'+escape(categories+' · 请核对本机'+routes+'的旧单')+'　›</button>';
}
function details(review,ctx,escape){
 const {cat,title,removed,stale,differences}=review;
 const heading=removed?title+'已移出本单，请核对旧清单':stale.length?title+'与上次'+names(stale)+'不同':'本机'+names(differences)+'记录';
 // Show one set of differences when both handoffs contained the same lines.
 const groups=[];
 for(const r of differences){
  const label=(r.route==='share'?'系统分享':'复制')+' · '+Time.show(r.at,ctx.date)+' · 第 '+r.revision+' 版'+(r.transient?'（仅本页）':'');
  const existing=groups.find(g=>JSON.stringify(g.items)===JSON.stringify(r.items));
  if(existing)existing.labels.push(label);
  else groups.push({labels:[label],items:r.items});
 }
 const content=groups.map(g=>{
  const lines=g.items.map(i=>'<div>'+escape(i.name)+'　<b>'+escape(i.before)+' → '+escape(removed?'移出本单':i.after)+'</b></div>').join('');
  return '<div style="margin:0 0 7px;padding-top:5px;border-top:1px solid #0002">'+g.labels.map(label=>'<div>'+escape(label)+'</div>').join('')+(lines||(!removed?'<div>与第 '+ctx.revision+' 版的订货内容一致</div>':''))+'</div>';
 }).join('');
 const help=stale.length?'如果旧单已经发出，请先与供货商核对。':'';
 return '<details data-dispatch-detail="'+escape(cat)+'" style="margin:4px 0 8px;padding:0 10px;border-radius:10px;overflow-wrap:anywhere;font-size:14px;line-height:1.55;'+(stale.length?'background:#fff2dc;color:#773c06':'background:var(--band);color:var(--muted)')+'"><summary style="min-height:44px;padding:11px 0;font-weight:700;cursor:pointer">'+escape(heading)+'</summary>'+content+'<div style="padding-bottom:10px">网页无法确认对方是否收到。'+help+'</div></details>';
}
module.exports={create,changes,summary,details,keyPrefix};

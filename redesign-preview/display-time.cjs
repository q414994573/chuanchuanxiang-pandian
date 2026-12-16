'use strict';
// A business date is a label, never an instant. Only parse strings that carry a
// clock and an explicit offset. Cached Firestore Timestamps lose their methods.
function millis(value){
 try{
  if(typeof value==='number')return Number.isFinite(value)&&value>0?value:null;
  if(typeof value==='string'){
   if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value))return null;
   const day=value.slice(0,10);
   if(new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)return null;
   return millis(Date.parse(value));
  }
  if(!value)return null;
  const {seconds,nanoseconds=0}=value;
  if(Number.isSafeInteger(seconds)&&Number.isInteger(nanoseconds)&&nanoseconds>=0&&nanoseconds<1e9)
   return millis(seconds*1000+Math.floor(nanoseconds/1e6));
  if(typeof value.toMillis==='function')return millis(value.toMillis());
  if(typeof value.getTime==='function')return millis(value.getTime());
  if(typeof value.toDate==='function')return millis(value.toDate().getTime());
 }catch{}
 return null;
}
const unknown='时间未记录';
// Match the shop's UTC+09 calendar, independent of the phone's locale. Keep
// seconds in the original records and all deadline comparisons.
function minute(value,day){
 const ms=millis(value);
 if(ms===null)return '';
 const local=new Date(ms+9*3600000);
 if(!Number.isFinite(local.getTime()))return '';
 const iso=local.toISOString(),date=iso.slice(0,10),clock=iso.slice(11,16);
 if(day===date)return clock;
 return (day&&String(day).slice(0,4)===date.slice(0,4)?date.slice(5):date)+' '+clock;
}
function show(value,day){return minute(value,day)||unknown;}
function update(record){
 const day=record?.date||record?.draft?.date;
 const at=minute(record?.updatedAt,day);
 if(at)return at+' 更新';
 const created=minute(record?.createdAt,day);
 return created?created+' 创建':unknown;
}
function saved(draft){
 const at=minute(draft?.savedAt,draft?.date);
 return at?at+' 保存':unknown;
}
// A saved zero only means “not ordering” within the scope of that version.
// Both a reopened order and its next confirmation keep the full catalog.
const scopeCache=new WeakMap();
function savedScope(v){
 if(!v?.snapshot)return null;
 const hit=scopeCache.get(v);
 if(hit?.snapshot===v.snapshot)return hit.data;
 let d;
 try{d=JSON.parse(v.snapshot);}catch{return null;}
 const {NAMES}=require('./count-flow.cjs');
 const data=Array.isArray(d?.scope)&&d.scope.length&&d.scope.every(c=>Object.hasOwn(NAMES,c))
  &&Array.isArray(d.catalog)&&d.id&&(!v.id||v.id===d.id||v.id==='test-'+d.id)
  &&(!v.date||!d.date||v.date===d.date)?{id:d.id,scope:d.scope,catalog:d.catalog}:null;
 scopeCache.set(v,{snapshot:v.snapshot,data});
 return data;
}
function scopeChange(before,after){
 const a=savedScope(before),b=savedScope(after);
 if(!a||!b||a.id!==b.id)return null;
 const {CATS,catOf}=require('./count-flow.cjs');
 const labels=[],out=new Set(),added=new Set();
 for(const [cat,,name] of CATS){
  const had=a.scope.includes(cat),has=b.scope.includes(cat);
  if(had===has)continue;
  (had?out:added).add(cat);
  const qty=(had?before:after).quantities;
  const n=(had?a:b).catalog.filter(p=>catOf(p)===cat&&qty?.[p.id]>0).length;
  labels.push((had?'移出':'新增')+name+(had?'（原订 ':'（现订 ')+n+' 样）');
 }
 if(!labels.length)return null;
 const products=b.catalog.filter(p=>a.scope.includes(catOf(p))||b.scope.includes(catOf(p)));
 return {products,out,added,note:labels.join('、')};
}
function scopeHistory(before,after,scope){
 const C=require('../cloud/core.cjs'),{catOf}=require('./count-flow.cjs');
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const value=(n,u)=>n?C.textQuantity(n)+u:'本次不订';
 const lines=[];
 for(const p of scope.products){
  const id=p.id,cat=catOf(p),a=before.quantities?.[id],b=after.quantities?.[id];
  const u=before.units?.[id],v=after.units?.[id];
  if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<0||a&&!u||b&&!v)continue;
  if(a===b&&u===v||!a&&!b&&(scope.out.has(cat)||scope.added.has(cat)))continue;
  const from=scope.added.has(cat)?'未覆盖':value(a,u),to=scope.out.has(cat)?'移出本单范围':value(b,v);
  const text=a||b?from+' → '+to:'订货单位 '+(u||'未选')+' → '+(v||'未选')+'（本次不订）';
  lines.push('<p>'+esc(p.name)+'：'+esc(text)+'</p>');
 }
 return '<section class="trace-note"><strong>第 '+after.revision+' 版 · '+esc(scope.note)+'</strong>'+lines.join('')+'</section>';
}
// Keep the shared renderer for ordinary edits and restore controls. A scope
// boundary needs its own before/after labels instead of comparing two zeros.
function historyHtml(catalog,versions,owner){
 const rows=Array.isArray(versions)?versions.map(({updatedAt,...v})=>({
  ...v,updatedByName:(v.updatedByName||'授权用户')+' · '+show(updatedAt)
 })):versions;
 const render=part=>require('../cloud/core.cjs').historyHtml(catalog,part,owner);
 if(!rows?.length)return render(rows);
 let start=0,html='';
 for(let i=1;i<rows.length;i++){
  const next=rows[i-1],prior=rows[i];
  const adjacent=Number.isSafeInteger(next.revision)&&prior.revision===next.revision-1&&
   (!next.id||!prior.id||next.id===prior.id);
  const changed=adjacent&&scopeChange(prior,next);
  if(adjacent&&!changed)continue;
  html+=render(rows.slice(start,i))+(changed?scopeHistory(prior,next,changed):'<p class="trace-note">中间版本不完整，未比较两版差异。</p>');
  start=i;
 }
 return html+render(rows.slice(start));
}
module.exports={millis,minute,show,update,saved,historyHtml,scopeChange};

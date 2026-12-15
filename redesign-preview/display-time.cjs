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
// Present the timestamp alongside the version title. Only the view copy drops
// updatedAt, so the old renderer won't add a second clock with seconds. It
// still escapes the title, computes changes and checks restore eligibility.
function historyHtml(catalog,versions,owner){
 const rows=Array.isArray(versions)?versions.map(({updatedAt,...v})=>({
  ...v,updatedByName:(v.updatedByName||'授权用户')+' · '+show(updatedAt)
 })):versions;
 const render=part=>require('../cloud/core.cjs').historyHtml(catalog,part,owner);
 if(!rows?.length)return render(rows);
 // The shared renderer compares adjacent entries. Break at missing versions
 // so a partial result can never imply a single edit across a gap.
 let start=0,html='';
 for(let i=1;i<rows.length;i++){
  const next=rows[i-1],prior=rows[i];
  if(Number.isSafeInteger(next.revision)&&prior.revision===next.revision-1&&
     (!next.id||!prior.id||next.id===prior.id))continue;
  html+=render(rows.slice(start,i))+'<p class="trace-note">中间版本不完整，未比较两版差异。</p>';
  start=i;
 }
 return html+render(rows.slice(start));
}
module.exports={millis,minute,show,update,saved,historyHtml};

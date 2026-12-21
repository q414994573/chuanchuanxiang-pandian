(function(root){
'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
const displayName=p=>p?.id==='kr:59'?'고추장(1kg)':String(p?.name??'');
const number=v=>typeof v==='string'&&/^\d+(?:\.\d{1,3})?$/.test(v)&&Number(v)<=1000000?Number(v):null;
// Stock counting units confirmed by the owner; latest corrections 2026-10-26.
// Defaults apply to new counts only. Existing snapshots keep their recorded units.
const stockDefaults={'kr:31':'개','kr:43':'개','cn:9':'包','cn:12':'包','cn:13':'包','cn:14':'包','cn:21':'包','cn:25':'통','cn:33':'包','cn:37':'包','cn:39':'瓶','cn:42':'단','cn:44':'包','cn:45':'包','cn:46':'包','cn:47':'包'};
const special=p=>p.name==='고수'||p.name.startsWith('감자수제비');
function create(source,date,id){return {schema:'ccx-count-1',id,date,seq:0,contentVersion:0,status:'draft',savedAt:null,reviewedAt:null,sourceDate:source.date,sourceHash:source.sourceSha256||null,catalog:source.products.map(p=>({id:p.id,name:p.name,alias:p.alias||'',cat:p.cat,category:p.category,hasStock:!!p.hasStock,unit:p.unit||'',referenceStock:p.stock,referenceOrder:p.order,referenceStockUnit:typeof p.stock==='string'?'':p.unit||''})),items:Object.fromEntries(source.products.map(p=>[p.id,{stock:'',stockUnit:stockDefaults[p.id]??p.unit??'',stockStatus:'pending',quantity:'',unit:p.unit||'',decision:'pending',physical:false,acknowledged:false,processed:false}])),sent:{},log:[],lastId:source.products[0].id};}
function warnings(d,p){const r=d.items[p.id],a=[];if(number(r.stock)===0&&r.stockStatus==='counted'&&r.decision==='skip')a.push('库存为0，但本次不订，请确认。');if(r.decision==='order'&&r.stockStatus==='counted'&&r.stockUnit.trim()!==r.unit.trim())a.push('库存单位与订货单位不同，请核对换算，系统不会自动换算。');if(r.decision==='order'&&typeof p.referenceOrder==='number'&&p.referenceOrder>0&&p.unit===r.unit&&number(r.quantity)!==null&&(number(r.quantity)>=p.referenceOrder*3||number(r.quantity)<=p.referenceOrder/3))a.push(`上次订货 ${p.referenceOrder}${p.unit}，本次数量变化较大，请确认。`);return a;}
function processed(d,r){return r.processed===true||(r.processed===undefined&&(r.decision==='skip'||d.status==='reviewed'));}
function problems(d,p){const r=d.items[p.id],a=[];if(r.stock!==''&&(number(r.stock)===null||!r.stockUnit.trim()))a.push('已填库存的数量或单位有误');if(r.decision==='pending')a.push('尚未决定订货或不订');if(r.decision==='order'&&(number(r.quantity)===null||number(r.quantity)<=0||!r.unit.trim()))a.push('订货数量须大于0，并填写单位');if(r.decision!=='pending'&&!processed(d,r))a.push('请点下一项确认');return a;}
function finish(d,id,skip=false){if(d.status!=='draft')throw Error('请先解锁订单');const p=d.catalog.find(p=>p.id===id),r=d.items[id];if(!p)throw Error('未知商品');const before=clone(r);if(skip){r.decision='skip';r.quantity='';}if(r.decision==='pending')return {before,completed:false,changed:false};r.processed=true;const issues=problems(d,p);if(issues.length){d.items[id]=before;throw Error(issues.join('；'));}d.contentVersion++;d.lastId=id;return {before,completed:true,changed:true};}
const inScope=(d,p)=>!d.scope||d.scope.includes(["other:18","other:19","other:20","other:21","other:22"].includes(p.id)?"drinks":p.cat);
const complete=(d,p)=>!inScope(d,p)?d.items[p.id].decision==="pending"&&d.items[p.id].quantity==="":!d.deferred?.[p.id]&&problems(d,p).length===0;
const catalogSizes=[129,137,138,142,144,146,147,149,150,151,152];
function sourceFor(d,source){
 const count=d?.catalog?.length;
 if(!catalogSizes.includes(count)||source.products.length<count)return source;
 const excluded=new Set();
 if(count===129)for(const id of ['kr:59','kr:60','kr:61','kr:62','cn:85','cn:86','cn:87','cn:88'])excluded.add(id);
 if(count<138)excluded.add('kr:63');
 if(count<142)for(const id of ['kr:64','cn:89','cn:90','cn:91'])excluded.add(id);
 if(count<144)for(const id of ['cn:92','cn:93'])excluded.add(id);
 if(count<146)for(const id of ['cn:94','other:23'])excluded.add(id);
 if(count<147)excluded.add('other:24');
 if(count<149){excluded.add('kr:65');excluded.add('kr:66');}
 if(count<150)excluded.add('other:25');
 if(count<151)excluded.add('kr:67');
 if(count<152)excluded.add('kr:68');
 const oldPaste=d.catalog.some(p=>p.id==='kr:59'&&p.name==='고추장(2kg)');
 return {...source,products:source.products.filter(p=>!excluded.has(p.id)).map(p=>{
  if(p.id==='kr:67'&&p.unit==='박스'&&d.catalog.some(x=>x.id===p.id&&x.unit==='봉'))return {...p,unit:'봉'};
  if(p.id==='kr:59'&&oldPaste&&p.name==='고추장(1kg)')return {...p,name:'고추장(2kg)'};
  if(p.id==='cn:87'&&count<149&&p.name==='冻豆角')return {...p,name:'豆角',alias:'줄콩'};
  return p;
 })};
}

function validate(d,source){if(d&&Object.hasOwn(d,"scope")&&(!Array.isArray(d.scope)||!d.scope.length||new Set(d.scope).size!==d.scope.length||!d.scope.every(x=>["kr","cn","other","drinks"].includes(x))))return false;source=sourceFor(d,source);const count=d?.catalog?.length;if(!catalogSizes.includes(count)||count>source.products.length)return false;if(!d||d.schema!=='ccx-count-1'||!/^count-[a-zA-Z0-9-]+$/.test(d.id)||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||new Date(d.date+'T00:00:00Z').toISOString().slice(0,10)!==d.date||!Number.isSafeInteger(d.seq)||d.seq<0||!Number.isSafeInteger(d.contentVersion)||d.contentVersion<0||!['draft','reviewed'].includes(d.status)||!Array.isArray(d.catalog)||d.catalog.length!==count||!d.items||typeof d.items!=='object'||Array.isArray(d.items)||Object.keys(d.items).length!==count||!Array.isArray(d.log)||d.log.length>10000||!d.sent||typeof d.sent!=='object'||Array.isArray(d.sent))return false;const sourceMap=new Map(source.products.map(p=>[p.id,p]));if(new Set(d.catalog.map(p=>p.id)).size!==count)return false;for(let i=0;i<d.catalog.length;i++){const p=d.catalog[i],s=sourceMap.get(p.id),r=d.items[p.id];if(!s||s.id!==source.products[i].id||s.name!==p.name||s.cat!==p.cat||!!s.hasStock!==p.hasStock||typeof p.unit!=='string'||typeof p.alias!=='string'||!r||!['pending','counted','exempt'].includes(r.stockStatus)||!['pending','order','skip'].includes(r.decision)||typeof r.physical!=='boolean'||typeof r.acknowledged!=='boolean'||(r.processed!==undefined&&typeof r.processed!=='boolean'))return false;if(!inScope(d,p)&&(r.decision!=='pending'||r.quantity!==''||d.deferred?.[p.id]))return false;for(const k of ['stock','quantity','stockUnit','unit'])if(typeof r[k]!=='string'||r[k].length>40)return false;if(r.decision==='skip'&&r.quantity!=='')return false;if(r.stockStatus==='exempt'&&(p.hasStock||r.stock!==''))return false;}if(!d.log.every(l=>l&&typeof l.at==='string'&&typeof l.text==='string'&&l.text.length<=500))return false;if(!Object.entries(d.sent).every(([k,v])=>['kr','cn','other'].includes(k)&&v&&Number.isSafeInteger(v.version)&&v.version>=0&&v.version<=d.contentVersion&&typeof v.at==='string'))return false;if(d.status==='reviewed'&&!d.catalog.every(p=>complete(d,p)))return false;return true;}
function edit(d,id,field,value){if(d.status!=='draft')throw Error('已复核订单已锁定，请先选择修改');const p=d.catalog.find(p=>p.id===id),r=d.items[id];if(!p||!r||!['stock','stockUnit','quantity','unit','decision','stockStatus','physical','acknowledged'].includes(field))throw Error('未知字段');if(['physical','acknowledged'].includes(field)){if(typeof value!=='boolean')throw Error('状态无效');}else if(typeof value!=='string'||value.length>40)throw Error('内容过长');if(field==='decision'&&!['pending','order','skip'].includes(value))throw Error('订货状态无效');if(field==='stockStatus'&&(!['pending','counted','exempt'].includes(value)||(value==='exempt'&&p.hasStock)))throw Error('库存状态无效');const before=clone(r);r[field]=value;r.processed=false;if(field==='stock')r.stockStatus=value.trim()===''?'pending':'counted';if(field==='quantity')r.decision=value.trim()===''?'pending':'order';if(field==='decision'&&value!=='order')r.quantity='';if(field==='stockStatus'&&value!=='counted')r.stock='';if(!['physical','acknowledged'].includes(field))r.acknowledged=false;d.contentVersion++;d.lastId=id;return before;}
function orders(d,cat){return d.catalog.filter(p=>p.cat===cat&&d.items[p.id].decision==='order');}
function orderText(d,cat){if(d.status!=='reviewed'||!d.catalog.every(p=>complete(d,p)))throw Error('请先完成全部商品复核');const names={kr:'韩国食品',cn:'中国食品',other:'其他商品'};const a=orders(d,cat);return [`川川香｜${d.date}｜${names[cat]}订货单`,`版本 ${d.contentVersion} · ${a.length}种`,...a.map(p=>`${displayName(p)} ${number(d.items[p.id].quantity)}${d.items[p.id].unit}`),...(!a.length?['本次无订货']:[])].join('\n');}
const api={catalogSize:catalogSizes.at(-1),inScope,displayName,sourceFor,stockDefaults,clone,number,special,create,warnings,problems,complete,validate,edit,finish,orders,orderText};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CountCore=api;
})(globalThis);

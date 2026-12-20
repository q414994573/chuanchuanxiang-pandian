import {sealHistory} from './history-vault.js';
import {doc,collection,getDocFromServer,getDocsFromServer,query,orderBy,limit,startAfter,where,runTransaction,serverTimestamp,onSnapshot} from 'firebase/firestore';
import Core from './core.cjs';
import Period from '../redesign-preview/period.cjs';
// Canonical ID-sorted thousandths sequence keeps rules validation bounded for 129 products.
const encode=q=>Object.keys(q).sort().map(k=>String(q[k])).join(',');
const encodeStock=(values,ids)=>{if(!values||typeof values!=='object'||Object.keys(values).some(id=>!ids.includes(id)))throw Error('库存商品编号不正确');return ids.map(id=>{const v=values[id];if(v===undefined)return '~';if(typeof v!=='string'||v.length>40||! /^(?:\d+(?:\.\d{1,3})?)?$/.test(v))throw Error('库存须留空或填写数字');return v;}).join(',');};
const decode=d=>{const ids=Object.keys(d.units).sort(),v=d.quantities.split(',');if(v.length!==ids.length||v.some(token=>! /^(0|[1-9]\d*)$/.test(token)||Number(token)>1000000000))throw Error('云端数量记录不完整');const raw=d.stockEdits;if(raw&&typeof raw!=='string')throw Error('云端库存格式不正确');const edits=raw?raw.split(','):[];if(raw&&edits.length!==ids.length)throw Error('云端库存记录不完整');return {...d,stockEdits:Object.fromEntries(ids.flatMap((id,i)=>edits[i]===undefined||edits[i]==='~'?[]:[[id,edits[i]]])),quantities:Object.fromEntries(ids.map((id,i)=>[id,Number(v[i])]))};};
export function store(db,uid,group='orders',actorName=''){
 if(!['orders','sandboxOrders'].includes(group))throw Error('Invalid collection');
 if(typeof actorName!=='string'||!actorName.trim())throw Error('成员配置缺少显示名');
 const ref=id=>doc(db,group,id);
 const online=(readonly=false)=>{if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error(readonly?'当前断网，暂时无法读取云端订单。请联网后重试。':'当前断网，未保存到云端。请保留页面或导出备份。');};
 async function create(id,payload,mutationId){online();await runTransaction(db,async tx=>{const r=ref(id),existing=await tx.get(r);if(existing.exists()){const d=existing.data();if(d.createdBy===uid&&d.snapshot===payload.snapshot)return;throw Error('该盘货已经提交，不能以本机版本覆盖。请打开云端订单。');}const data={...payload,quantities:encode(payload.quantities),createdBy:uid,createdAt:serverTimestamp(),updatedBy:uid,updatedAt:serverTimestamp(),updatedByName:actorName,revision:1,mutationId};tx.set(r,data);tx.set(doc(r,'revisions',mutationId),data);});return read(id);}
 async function save(id,base,quantities,mutationId,patch){online();if(patch&&Object.keys(patch).some(k=>!['snapshot','units','stockEdits','stockUnits'].includes(k)))throw Error('只能修改订货数量、可选单位或库存快照');await runTransaction(db,async tx=>{const r=ref(id),s=await tx.get(r);if(!s.exists())throw Error('订单不存在');const current=decode(s.data());if(current.mutationId===mutationId&&current.updatedBy===uid)return;Core.assertRevision(current.revision,base.revision);const units=patch?.units?Core.units.checkChange(current.units,patch.units):current.units;Core.checkQuantities(quantities,units,Object.keys(current.quantities));const next={...current,units,quantities:encode(quantities),revision:current.revision+1,updatedBy:uid,updatedAt:serverTimestamp(),updatedByName:actorName,mutationId};if(patch&&typeof patch.snapshot==='string')next.snapshot=patch.snapshot;for(const key of ['stockEdits','stockUnits'])if(patch?.[key])next[key]=patch[key];next.stockEdits=encodeStock(next.stockEdits||{},Object.keys(next.units).sort());tx.update(r,next);tx.set(doc(r,'revisions',mutationId),next);});return read(id);}
 async function read(id){online(true);const s=await getDocFromServer(ref(id));if(!s.exists())throw Error('找不到这份云端订单');return {id:s.id,...decode(s.data())};}
 async function readRevision(id,mutation){
  online(true);
  const snap=await getDocFromServer(doc(ref(id),'revisions',mutation));
  if(!snap.exists())throw Error('找不到这次定稿记录。');
  return {id,...decode(snap.data())};
 }
 async function previousRevision(id,revision){
  online(true);
  const rows=await getDocsFromServer(query(collection(ref(id),'revisions'),where('revision','==',revision-1),limit(2)));
  if(rows.size!==1)throw Error('无法核对上一次保存的记录，请稍后重试。');
  return decode(rows.docs[0].data());
 }
 async function list(){online(true);return (await getDocsFromServer(query(collection(db,group),orderBy('updatedAt','desc'),limit(30)))).docs.map(s=>({id:s.id,...decode(s.data())}));}
 async function history(id,throughRevision){
  online(true);
  const revisions=collection(ref(id),'revisions'),newest=orderBy('revision','desc');
  const q=throughRevision===undefined?query(revisions,newest,limit(50)):
   query(revisions,where('revision','<=',throughRevision),newest);
  return (await getDocsFromServer(q)).docs.map(s=>decode(s.data()));
 }
 // Authenticated, one-document fetch. It stays separate from the order history.
 async function readAvatars(){
  if(group!=='orders')return null;
  online(true);
  const asset=await getDocFromServer(doc(db,'shopAssets','orderAvatars'));
  return asset.exists()?asset.data():null;
 }
 // A read is the first server-confirmed view by one member of one final
 // revision. It never mutates order data or acknowledges a supplier dispatch.
 function reads(id){
  if(group!=='orders'||typeof id!=='string'||!id||id.includes('/'))throw Error('订货群订单编号无效');
  return collection(ref(id),'messageReads');
 }
 function watchReads(id,callback,error){
  return onSnapshot(reads(id),{includeMetadataChanges:true},snapshot=>{
   if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
   const rows=[];
   for(const entry of snapshot.docs){
    const {uid,name,mutationId,readAt}=entry.data(),time=readAt?.toMillis?.();
    if(typeof uid!=='string'||!uid||typeof name!=='string'||!name||typeof mutationId!=='string'||
       entry.id!==mutationId+'_'+uid||!Number.isFinite(time))continue;
    rows.push({uid,name,mutationId,readAt:time});
   }
   callback(rows);
  },error);
 }
 async function markRead(id,mutationId){
  if(typeof mutationId!=='string'||!/^[a-zA-Z0-9-]{10,80}$/.test(mutationId))throw Error('订货群消息编号无效');
  online();
  const receipt=doc(reads(id),mutationId+'_'+uid);
  // Two phones may use the same login. Replaying an acknowledged (or
  // ambiguously acknowledged) transaction must preserve the original time.
  await runTransaction(db,async tx=>{
   if(!(await tx.get(receipt)).exists())tx.set(receipt,{uid,name:actorName,mutationId,readAt:serverTimestamp()});
  });
 }
 async function finalize(id,base,mutationId,stage='finalized'){
  if(!['pending','finalized'].includes(stage))throw Error('订单状态不正确');
  online();
  await runTransaction(db,async tx=>{
   const r=ref(id),s=await tx.get(r);if(!s.exists())throw Error('订单不存在');
   const current=s.data();
   if(current.mutationId===mutationId&&current.updatedBy===uid)return;
   Core.assertRevision(current.revision,base.revision);
   if((current.orderStage||'pending')===stage)throw Error('订单已经处于这个状态，请刷新查看');
   const next={...current,orderStage:stage,revision:current.revision+1,updatedBy:uid,updatedAt:serverTimestamp(),updatedByName:actorName,mutationId};
   tx.update(r,next);tx.set(doc(r,'revisions',mutationId),next);
  });return read(id);
 }
 // Stable submission ordering: editing yesterday's order must not make it today's latest.
 // A bounded, single-field query. Read original orders only, never their revisions or archive copies.
 async function references(day){
  if(group!=='orders'||!Period.official(day)||day===Period.start)return [];
  online(true);
  const q=query(collection(db,group),where('date','>=',Period.start),where('date','<',day),orderBy('date','desc'),limit(30));
  const s=await getDocsFromServer(q);
  return s.docs.map(x=>({id:x.id,...decode(x.data())}));
 }
 async function statistics(from,to){
  online(true);
  if(group!=='orders'||!Period.official(from)||!Period.day(to)||from>to||Date.parse(to)-Date.parse(from)>30*86400000)throw Error('统计日期无效');
  const q=query(collection(db,group),where('date','>=',from),where('date','<=',to),orderBy('date','asc'));
  const snap=await getDocsFromServer(q);
  return snap.docs.filter(x=>!x.id.startsWith('test-')&&x.data().orderStage==='finalized').map(x=>({...decode(x.data()),id:x.id}));
 }
 async function listPage(cursor=null){
  online(true);const constraints=[orderBy('createdAt','desc'),limit(30)];if(cursor)constraints.push(startAfter(cursor));
  const s=await getDocsFromServer(query(collection(db,group),...constraints));
  return {records:s.docs.map(x=>({id:x.id,...decode(x.data())})),cursor:s.docs.at(-1)||null,hasMore:s.docs.length===30};
 }
 async function onDate(date){
  online(true);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('请选择订单日期');
  const s=await getDocsFromServer(query(collection(db,group),where('date','==',date)));
  return s.docs.map(x=>({id:x.id,...decode(x.data())})).sort((a,b)=>(b.createdAt?.toMillis()||0)-(a.createdAt?.toMillis()||0)||b.id.localeCompare(a.id));
 }
 return {statistics,references,sealHistory:group==='orders'?active=>sealHistory(db,decode,active):null,create,save,read,readRevision,previousRevision,list,history,finalize,listPage,onDate,watchReads,markRead,readAvatars};
}

import {collection,doc,query,where,getDocFromServer,getDocsFromServer,runTransaction} from 'firebase/firestore';
import Period from '../redesign-preview/period.cjs';
// Copies are write-once, exact Firestore values. Do not serialize timestamps
// through JSON for the copy. Re-read the server and reconstruct the records.
function canonical(value){
 if(value?.toMillis)return [value.seconds,value.nanoseconds];
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 return value;
}
function compare(a,b){
 if(JSON.stringify(canonical(a))!==JSON.stringify(canonical(b)))throw Error('副本与原件不符，原件已保留');
}
export async function sealHistory(db,decode,active=()=>true){
 const stats={orders:0,versions:0,drafts:0,heads:0,created:0};
 const assertSession=()=>{if(!active())throw Error('账号已切换，核对已停止');};
 async function copy(source,dest,kind){
  assertSession();
  const base=source.data();
  if(!Period.legacy(base.date))throw Error('存档日期未核实，请检查旧单');
  const made=await runTransaction(db,async tx=>{
   const old=await tx.get(dest);
   assertSession();
   if(old.exists()){compare(base,old.data());return false;}
   tx.set(dest,base);return true;
  });
  assertSession();
  const saved=await getDocFromServer(dest);
  if(!saved.exists())throw Error('云端副本尚未读到，请重新核对');
  const raw=saved.data();compare(base,raw);
  if(kind==='orders'||kind==='versions'){
   const restored=decode(raw),d=JSON.parse(restored.snapshot);
   if(!d.catalog?.length||d.catalog.some(p=>!Number.isSafeInteger(restored.quantities[p.id])))throw Error('旧单回读校验失败，原件仍保留');
  }else if(JSON.parse(raw.body).id!==raw.localId)throw Error('盘货副本编号不符');
  stats[kind]++;if(made)stats.created++;
 }
 const before=async c=>(await getDocsFromServer(query(c,where('date','<',Period.start)))).docs;
 const head=doc(db,'sharedCounts','current');
 for(const o of await before(collection(db,'orders'))){
  if(o.id.startsWith('test-'))continue;
  const dest=doc(db,'preOrders',o.id);
  await copy(o,dest,'orders');
  const versions=(await getDocsFromServer(collection(o.ref,'revisions'))).docs;
  for(const v of versions)await copy(v,doc(dest,'revisions',v.id),'versions');
  compare(o.data(),(await getDocFromServer(o.ref)).data());
  const stamped=await getDocsFromServer(collection(dest,'revisions'));
  if(stamped.size!==versions.length)throw Error('历史修订数量不一致，请再核对一次');
 }
 for(const d of await before(collection(head,'archives')))await copy(d,doc(db,'preDrafts',d.id),'drafts');
 const current=await getDocFromServer(head);
 if(current.exists()&&Period.legacy(current.data().date))await copy(current,doc(db,'preHeads',current.data().mutationId),'heads');
 assertSession();return stats;
}

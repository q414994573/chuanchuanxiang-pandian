import {doc,collection,query,orderBy,limit,startAfter,getDocsFromServer,getDocFromServer,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore';
import Shared from '../redesign-preview/shared-draft.cjs';
import C from './core.cjs';
export function sharedCountStore(db,uid,name,Core,source,test=false,approve=null){
 const head=doc(db,'sharedCounts',test?'test-current':'current');
 const archiveGroup=collection(head,'archives');
 function rollover(tx,current){
  return ()=>{
   const {draft,...saved}=current;
   tx.set(doc(head,'tracePages',current.mutationId),saved);
   return current.mutationId;
  };
 }
 async function readTracePage(id){
  const snap=await getDocFromServer(doc(head,'tracePages',id));
  if(!snap.exists()||snap.data().mutationId!==id)throw Error('暂时读不到早期轨迹');
  return unpack(snap).draft;
 }
 const valid=d=>{if(!Core.validate(d,source))throw Error('共享盘货格式不正确');return d;};
 function unpack(snapshot){
  if(!snapshot.exists())return null;
  const data=snapshot.data();
  let draft;
  try{draft=valid(JSON.parse(data.body));}
  catch{throw Error('共同盘货内容无法读取。请保留本机盘货和备份，核对云端记录后再继续。');}
  // The rules compare the opaque body to the revision. Check the decoded
  // identity too, before a watch or a transaction can adopt this record.
  if(data.localId!==draft.id||data.orderId!==C.cloudOrderId(draft.id,test)||data.date!==draft.date||
     data.stage!==(draft.status==='reviewed'?'finalized':'draft'))
   throw Error('共同盘货的编号、日期或定稿状态与正文不一致。请保留本机备份，核对云端记录后再继续。');
  return {...data,draft};
 }
 const metadata=(revision,mutationId)=>({revision,mutationId,updatedBy:uid,updatedByName:name,updatedAt:serverTimestamp()});
 // Some rule-checked transactions surface a revision race as permission-denied.
 // Retry only after an authorized server read proves that this document advanced.
 async function transact(action){
  for(let attempt=0;;attempt++){
   let observed=null;
   try{return await runTransaction(db,async tx=>{const snap=await tx.get(head);observed=snap.exists()?snap.data().revision:0;const result=await action(tx,snap);
    return result;});}
   catch(e){
    if(attempt>=2||e.code!=='permission-denied'||observed===null)throw e;
    const fresh=await getDocFromServer(head),revision=fresh.exists()?fresh.data().revision:0;
    if(revision===observed)throw e;
   }
  }
 }
 async function read(){return unpack(await getDocFromServer(head));}
 function watch(next,error,onCache){
  return onSnapshot(head,{includeMetadataChanges:true},s=>{
   if(s.metadata.fromCache){onCache?.();return;}
   if(!s.metadata.hasPendingWrites)try{next(unpack(s));}catch(e){error(e);}
  },error);
 }
 async function start(candidate,expectedId=null){
  candidate=C.clone(candidate);delete candidate.trace;delete candidate.traceHints;
  valid(candidate);if(candidate.status!=='draft')throw Error('新盘货必须是草稿');
  const mutationId=crypto.randomUUID();
  return transact(async (tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(current){
    if(current.stage==='draft'||current.localId!==expectedId)return current;
   }
   const localId=candidate.id,orderId=C.cloudOrderId(localId,test);
   // Never reuse an existing history ID.
   const existing=await tx.get(doc(db,'orders',orderId)),archived=await tx.get(doc(archiveGroup,orderId));if(existing.exists()||archived.exists())throw Error('盘货编号已存在，请重新开始');
   const data={schema:'ccx-shared-1',localId,orderId,date:candidate.date,stage:'draft',body:JSON.stringify(candidate),...metadata((current?.revision||0)+1,mutationId)};
   tx.set(head,data);return {...data,draft:C.clone(candidate),updatedAt:null};
  });
 }
 async function newBlank(candidate,base,checkWindow){
  candidate=C.clone(candidate);delete candidate.trace;delete candidate.traceHints;
  valid(candidate);if(candidate.status!=='draft'||candidate.id===base.localId)throw Error('新盘货编号不正确');
  const mutationId=crypto.randomUUID();
  return transact(async (tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(current?.localId===candidate.id)return current;
   if(!current||current.localId!==base.localId||current.revision!==base.revision)throw Shared.failure('对方刚刚更新或新建了盘货，请打开当前盘货核对后再新建');
   const orderId=C.cloudOrderId(candidate.id,test),existing=await tx.get(doc(db,'orders',orderId)),archived=await tx.get(doc(archiveGroup,orderId));
   if(existing.exists()||archived.exists())throw Error('盘货编号已存在，请重新开始');
   checkWindow?.(candidate.date);
   if(current.stage==='draft')tx.set(doc(archiveGroup,current.orderId),headSnapshot.data());
   const data={schema:'ccx-shared-1',localId:candidate.id,orderId,date:candidate.date,stage:'draft',body:JSON.stringify(candidate),...metadata(current.revision+1,mutationId)};
   tx.set(head,data);return {...data,draft:C.clone(candidate),updatedAt:null};
  });
 }
 async function archives(cursor=null){
  const snap=await getDocsFromServer(query(archiveGroup,orderBy('revision','desc'),...(cursor?[startAfter(cursor)]:[]),limit(20)));
  return {records:snap.docs.map(s=>({...s.data(),id:s.id})),cursor:snap.docs.at(-1)||null,more:snap.size===20};
 }
 async function archive(id){const snap=await getDocFromServer(doc(archiveGroup,id));if(!snap.exists())throw Error('未找到保留的盘货');return unpack(snap);}
 async function save(base,local){
  valid(local);const mutationId=crypto.randomUUID();
  return transact(async (tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(!current||current.stage!=='draft'||current.localId!==base.localId)throw Shared.failure('当前盘货已定稿或已更换，本机修改已保留');
   // A scope removal can clear several choices. Never apply that approval
   // to a newer revision. Ordinary single-item saves still merge as before.
   if(JSON.stringify(local.scope)!==JSON.stringify(base.draft.scope)&&current.revision!==base.revision)
    throw Shared.failure('范围调整期间盘货已更新，请重新选择范围');
   const merged=valid(Shared.merge(base.draft,local,current.draft));
   if(Shared.signature(merged)===Shared.signature(current.draft))return current;
   Shared.trace.record(current.draft,merged,Core,uid,name,'save',local,rollover(tx,current));
   const data={body:JSON.stringify(merged),date:merged.date,...metadata(current.revision+1,mutationId)};
   tx.update(head,data);
   // runTransaction resolves only after this version is committed. A separate
   // immediate read can still expose the preceding listener snapshot. Returning
   // that snapshot would make the UI merge its own acknowledged edits away.
   // The server timestamp is resolved by watch; null uses the local ack time.
   return {...current,...data,draft:merged,updatedAt:null};
  });
 }
 async function writeConfirmed(tx,current,ref,previous,reviewed,payload,mutationId,checkWindow){
   reviewed=C.clone(reviewed);
   Shared.trace.record(current.draft,reviewed,Core,uid,name,previous?.orderStage==='finalized'?'amend':'finalize',null,rollover(tx,current));
   payload={...payload,snapshot:JSON.stringify(reviewed)};
   const data={...payload,quantities:Object.keys(payload.quantities).sort().map(k=>payload.quantities[k]).join(','),orderStage:'finalized',stockEdits:previous?.orderStage==='finalized'?(previous.stockEdits||''):'',stockUnits:previous?.orderStage==='finalized'?(previous.stockUnits||{}):{},createdBy:previous?.createdBy||uid,createdAt:previous?.createdAt||serverTimestamp(),...metadata((previous?.revision||0)+1,mutationId)};
   const change={stage:'finalized',body:JSON.stringify(reviewed),...metadata(current.revision+1,mutationId)};
   if(approve&&!test)await approve({stage:change.stage,body:change.body,localId:current.localId,revision:change.revision,mutationId,date:data.date,snapshot:data.snapshot,units:data.units,quantities:data.quantities});
   checkWindow?.(current.date);
   tx.set(ref,data);tx.set(doc(ref,'revisions',mutationId),data);
   tx.update(head,change);return {...current,...change,draft:C.clone(reviewed),updatedAt:null};
 }
 // Merge only touched order quantities and units against the latest confirmed
 // snapshot. The shared head, the order and its immutable revision commit together.
 async function amend(orderId,changes,mutationId,checkWindow){
  if(!changes.length)throw Error('没有待保存的修改');
  return transact(async(tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(!current||current.orderId!==orderId||current.stage!=='finalized')throw Shared.failure('当前盘货已更换或重新打开，本机修改已保留');
   const ref=doc(db,'orders',orderId),snap=await tx.get(ref),previous=snap.data();
   if(!previous||previous.orderStage!=='finalized'||previous.snapshot!==headSnapshot.data().body||previous.mutationId!==current.mutationId)throw Shared.failure('订单版本不一致，请重新读取');
   // The head may have advanced again while the committing phone was offline.
   // A revision with this request ID is immutable and was written with the order.
   if(current.mutationId===mutationId)return current;
   const receipt=await tx.get(doc(ref,'revisions',mutationId));
   if(receipt.exists()){
    if(receipt.data().updatedBy!==uid)throw Shared.failure('保存编号不属于当前账号，请重新核对');
    return current;
   }
   const reviewed=C.clone(current.draft);reviewed.status='draft';
   let changed=false;
   for(const {id,base,quantity,unit} of changes){
    const row=reviewed.items[id];
    if(!row||!base||reviewed.scope&&!Core.inScope(reviewed,reviewed.catalog.find(p=>p.id===id)))throw Error('商品不属于当前订单');
    const amount=C.quantity(quantity),original=C.quantity(row.quantity);
    if(amount===original&&unit===row.unit)continue;
    if(original!==base.amount||row.unit!==base.unit)throw Shared.failure('商品数量已变，请重新核对');
    if(unit!==row.unit&&(!C.units.choices[id]||!C.units.valid(id,unit)))throw Error('订货单位无效');
    Core.edit(reviewed,id,'unit',unit);
    Core.edit(reviewed,id,'quantity',quantity);
    Core.finish(reviewed,id,amount===0);
    changed=true;
   }
   if(!changed)return current;
   reviewed.status='reviewed';
   return writeConfirmed(tx,current,ref,previous,reviewed,C.submission(reviewed,Core,source),mutationId,checkWindow);
  });
 }
 async function finalize(base,reviewed,checkWindow){
  valid(reviewed);const payload=C.submission(reviewed,Core,source),mutationId=crypto.randomUUID();
  return transact(async (tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(current?.mutationId===mutationId)return current;
   if(!current||current.stage!=='draft'||current.localId!==base.localId||current.revision!==base.revision)throw Shared.failure('对方已更新盘货，请核对最新内容后重新定稿');
   const ref=doc(db,'orders',current.orderId),snap=await tx.get(ref),previous=snap.exists()?snap.data():null;
   return writeConfirmed(tx,current,ref,previous,reviewed,payload,mutationId,checkWindow);
  });
 }
 async function reopen(base,checkWindow){
  const mutationId=crypto.randomUUID();
  return transact(async (tx,headSnapshot)=>{
   const current=unpack(headSnapshot);
   if(!current||current.localId!==base.localId||current.revision!==base.revision||current.stage!=='finalized')throw Shared.failure('盘货状态已变化，请核对后重试');
   const ref=doc(db,'orders',current.orderId),snap=await tx.get(ref);if(!snap.exists())throw Error('定稿订单不存在');
   checkWindow?.(current.date);
   const draft=C.clone(current.draft);draft.status='draft';draft.reviewedAt=null;
   const data={...snap.data(),orderStage:'pending',...metadata(snap.data().revision+1,mutationId)};
   tx.update(ref,data);tx.set(doc(ref,'revisions',mutationId),data);
   Shared.trace.record(current.draft,draft,Core,uid,name,'reopen',null,rollover(tx,current));
   const change={stage:'draft',body:JSON.stringify(draft),...metadata(current.revision+1,mutationId)};
   tx.update(head,change);return {...current,...change,draft,updatedAt:null};
  });
 }
 return {readTracePage,read,watch,start,newBlank,archives,archive,save,finalize,amend,reopen};
}

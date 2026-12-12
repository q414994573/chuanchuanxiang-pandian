const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore,Timestamp}=require('firebase-admin/firestore');
const {check}=require('./check.cjs');
initializeApp();
exports.validateCount=onCall({region:'asia-northeast3',maxInstances:3,timeoutSeconds:20},async req=>{
 const uid=req.auth?.uid;
 if(!uid)throw new HttpsError('unauthenticated','请登录后再试');
 const db=getFirestore();
 await db.runTransaction(async tx=>{
  const member=(await tx.get(db.doc('members/'+uid))).data();
  if(!member?.active||!['owner','editor'].includes(member.role))throw new HttpsError('permission-denied','请核对账号');
  let proof;
  try{proof=check(req.data);}catch{throw new HttpsError('invalid-argument','盘货正文校验失败，请保留本机备份');}
  const prior=(await tx.get(db.doc('sharedCounts/current'))).data();
  if(proof.revision!==(prior?.revision||0)+1)throw new HttpsError('aborted','共同盘货已更新，请重新核对');
  if(prior){
   try{check(prior);}catch{throw new HttpsError('failed-precondition','旧数据异常，请保留本机草稿并核对恢复记录');}
   tx.set(db.doc('validatedBackups/'+(prior.revision%3)),prior);
  }
  // Bounded storage. Short-lived proof is useless after the next accepted revision.
  tx.set(db.doc('countChecks/'+uid),{...proof,expires:Timestamp.fromMillis(Date.now()+90000)});
 });
 return {ok:true};
});

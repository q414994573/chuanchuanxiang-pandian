import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {doc,setDoc,getDocFromServer} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../cloud/shared-count.js';
import Core from '../count-core.js';
const source=JSON.parse(readFileSync('current-order.json'));
const env=await initializeTestEnvironment({projectId:'demo-ccx-transitions',firestore:{rules:readFileSync('firestore.rules','utf8'),...emulatorAddress}});
try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'members','a'),{role:'owner',name:'大伟',active:true}));
 const api=sharedCountStore(env.authenticatedContext('a').firestore(),'a','大伟',Core,source);
 let watchError=null;const stop=api.watch(()=>{},e=>{watchError=e;});
 try{
  let head=await api.start(Core.create(source,'2026-10-23','count-transition-0'));
  assert.equal(head?.localId,'count-transition-0');
  for(let round=0;round<5;round++){
   const reviewed=structuredClone(head.draft);reviewed.seen={};
   for(const p of reviewed.catalog){reviewed.seen[p.id]=true;if(p.id==='cn:45')Core.edit(reviewed,p.id,'unit','봉');if(p.id==='other:11')Core.edit(reviewed,p.id,'unit','세트');Core.finish(reviewed,p.id,true);}
   head=await api.save(head,reviewed);
   reviewed.status='reviewed';reviewed.reviewedAt=new Date().toISOString();
   const final=await api.finalize(head,reviewed);
   assert.equal(final.stage,'finalized','finalize must acknowledge finalized state');assert.equal(final.revision,head.revision+1);
   const reopened=await api.reopen(final);
   assert.equal(reopened.stage,'draft','reopen must acknowledge editable state');assert.equal(reopened.revision,final.revision+1);
   const candidate=Core.create(source,'2026-10-23','count-transition-'+(round+1));
   head=await api.newBlank(candidate,reopened);
   assert.equal(head.localId,candidate.id,'newBlank must acknowledge new draft');assert.equal(head.revision,reopened.revision+1);
   assert.equal((await api.archive(reopened.orderId)).localId,reopened.localId);
  }
  const scoped=Core.create(source,'2026-12-07','count-scope-transitions');scoped.scope=['kr'];head=await api.newBlank(scoped,head);
  const saved=structuredClone(head.draft);const kr=saved.catalog.filter(p=>Core.inScope(saved,p));assert.equal(kr.length,55);
  for(const p of kr){
   if(p===kr[0])Core.edit(saved,p.id,'quantity','1.05');
   if(p.id==='kr:68')Core.edit(saved,p.id,'quantity','2');
   Core.finish(saved,p.id,p!==kr[0]&&p.id!=='kr:68');
  }
  head=await api.save(head,saved);saved.status='reviewed';saved.reviewedAt=new Date().toISOString();
  const scopedFinal=await api.finalize(head,saved);assert.deepEqual(scopedFinal.draft.scope,['kr']);
  assert.equal(scopedFinal.draft.items[kr[0].id].quantity,'1.05');assert.equal(scopedFinal.draft.items['cn:3'].decision,'pending');
  const again=await api.reopen(scopedFinal);assert.deepEqual(again.draft.scope,['kr']);assert.equal(again.draft.items['cn:3'].decision,'pending');
  assert.equal(again.draft.items['kr:68'].quantity,'2');assert.equal(again.draft.items['kr:68'].unit,'박스');
  const privateDraft=Core.create(JSON.parse(readFileSync('catalog-legacy.json')),'2026-10-21','count-private-old');
  const bytes=JSON.stringify({draft:privateDraft});
  await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'liveCountDrafts','a'),{body:bytes});await setDoc(doc(db,'members','b'),{role:'editor',name:'同事',active:true});});
  const ownerDb=env.authenticatedContext('a').firestore(),editorDb=env.authenticatedContext('b').firestore();
  assert.equal((await getDocFromServer(doc(ownerDb,'liveCountDrafts','a'))).data().body,bytes);
  await assert.rejects(getDocFromServer(doc(editorDb,'liveCountDrafts','a')),e=>e.code==='permission-denied');
  for(const [db,id,name] of [[ownerDb,'a','大伟'],[editorDb,'b','同事']]){const current=await sharedCountStore(db,id,name,Core,source).read();assert.equal(current.date,'2026-12-07');assert.equal(current.revision,again.revision);assert.deepEqual(current.draft.scope,['kr']);}
  // Equal store roles must still preserve private-draft ownership by UID.
  const peers=[['a','大伟'],['b','老板娘'],['c','于姐']];
  await env.withSecurityRulesDisabled(async context=>{
   for(const [uid,name] of peers){
    await setDoc(doc(context.firestore(),'members',uid),{role:'owner',name,active:true});
    await setDoc(doc(context.firestore(),'liveCountDrafts',uid),{body:uid});
   }
  });
  let current=again;
  for(const [uid,name] of peers){
   const db=env.authenticatedContext(uid).firestore();
   for(const [other] of peers){
    const read=getDocFromServer(doc(db,'liveCountDrafts',other));
    if(other===uid)assert.equal((await read).data().body,uid);
    else await assert.rejects(read,e=>e.code==='permission-denied');
   }
   const peer=sharedCountStore(db,uid,name,Core,source);
   const reviewed=structuredClone(current.draft);
   reviewed.status='reviewed';reviewed.reviewedAt=new Date().toISOString();
   const final=await peer.finalize(current,reviewed);
   const stored=(await getDocFromServer(doc(db,'orders',final.orderId))).data();
   assert.equal(stored.updatedBy,uid);assert.equal(stored.updatedByName,name);
   assert.equal(stored.units['kr:68'],'박스');assert.equal(JSON.parse(stored.snapshot).items['kr:68'].quantity,'2');
   current=await peer.reopen(final);
  }
  console.log('PASS three equal accounts finalize under their own UID and name, reopen, read own private draft and cannot read either colleague’s draft');
  assert.equal(watchError,null);console.log('PASS 5 live-watch finalize/reopen/new-blank cycles with immediate result assertions and archives');
 }finally{stop();}
}finally{await env.cleanup();}

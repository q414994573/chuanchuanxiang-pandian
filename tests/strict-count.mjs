import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,updateDoc,serverTimestamp,getDoc} from 'firebase/firestore';
import assert from 'node:assert/strict';
import strict from '../scripts/strict-rules.cjs';
import {createRequire} from 'node:module';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):[0-9]+$/);
process.env.GCLOUD_PROJECT='demo-strict-ccx';
const requireValidator=createRequire(new URL('../validator/index.cjs',import.meta.url));
const {validateCount}=requireValidator('./dist/index.cjs');
const adminStore=requireValidator('firebase-admin/firestore').getFirestore();

import {sharedCountStore} from '../cloud/shared-count.js';
import Core from '../count-core.js';
import {readFileSync} from 'node:fs';
const source=JSON.parse(readFileSync('current-order.json'));
const env=await initializeTestEnvironment({projectId:'demo-strict-ccx',firestore:{rules:strict(),...emulatorAddress}});
try{
 for(const role of ['owner','editor']){
  await env.clearFirestore();
  const admin=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
  await admin('members/'+role,{name:role,active:true,role});
  const db=env.authenticatedContext(role).firestore();
  const approve=data=>validateCount.run({auth:{uid:role},data});
  await assert.rejects(validateCount.run({data:{}}),{code:'unauthenticated'});
  await assert.rejects(validateCount.run({auth:{uid:'outsider'},data:{}}),{code:'permission-denied'});
  let approvals=0;
  const client=sharedCountStore(db,role,role,Core,source,false,data=>{approvals++;return approve(data);});
  const d=Core.create(source,'2026-12-12','count-proof');d.seen={};d.ackWrong={};

  const initial=await client.start(d);
  const bad={stage:'finalized',body:'this is not valid JSON at all',updatedAt:serverTimestamp(),revision:2,mutationId:'bad-invalid-999'};
  await assertFails(updateDoc(doc(db,'sharedCounts/current'),bad));
  await assertFails(setDoc(doc(db,'countChecks/'+role),bad));
  for(const p of d.catalog){
   d.seen[p.id]=true;
   if(p.hasStock)Core.edit(d,p.id,'stock','0');
   if(p.id==='cn:45')Core.edit(d,p.id,'unit','봉');
   if(p.id==='other:11')Core.edit(d,p.id,'unit','세트');
   Core.finish(d,p.id,true);
  }
  const base=await client.save(initial,d);d.status='reviewed';assert.equal(approvals,0);
  await assert.rejects(sharedCountStore(db,role,role,Core,source).finalize(base,d));d.reviewedAt=new Date().toISOString();
  // Simulate an inconsistent proof before the client transaction commits.
  for(const key of ['body','units','quantities','expires']){
   const inconsistent=sharedCountStore(db,role,role,Core,source,false,async data=>{
    await approve(data);
    const wrong={body:'{}',units:{},quantities:'0',expires:new Date(0)};
    await adminStore.doc('countChecks/'+role).update({[key]:wrong[key]});
   });
   await assert.rejects(inconsistent.finalize(base,d),{code:'permission-denied'});
   assert.equal((await client.read()).revision,base.revision);
   assert.equal((await adminStore.doc('orders/'+d.id).get()).exists,false);
  }
  await assertFails(getDoc(doc(db,'validatedBackups/1')));
  const final=await client.finalize(base,d);assert.equal(final.stage,'finalized');
  const row=d.items['kr:4'];const next=await client.amend(final.orderId,[{id:'kr:4',quantity:'2',unit:row.unit,base:{amount:0,unit:row.unit}}],crypto.randomUUID());
  assert.equal(next.draft.items['kr:4'].quantity,'2');
  assert.equal((await client.reopen(next)).stage,'draft');
  assert.equal(approvals,2);
  console.log('PASS strict shared draft, finalize, amendment and reopen',role);
 }
}finally{await env.cleanup();await adminStore.terminate();}

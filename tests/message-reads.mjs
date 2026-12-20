// Run only on the local Firestore emulator. Test order-scoped read receipts
// and a single read-only avatar document using synthetic records.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {collection,deleteDoc,doc,getDocFromServer,getDocsFromServer,serverTimestamp,setDoc,updateDoc,Timestamp} from 'firebase/firestore';
import {emulatorAddress} from './emulator-address.mjs';
import {store} from '../cloud/store.js';
import Core from '../count-core.js';
import Cloud from '../cloud/core.cjs';
import Chat from '../scripts/chat-rules.cjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):[0-9]+$/);
const rules=readFileSync('firestore.chat.rules','utf8');
assert.equal(rules,Chat.generate());
assert.equal(rules.replace(Chat.addition,''),readFileSync('firestore.release.rules','utf8'));
const env=await initializeTestEnvironment({projectId:'demo-ccx-message-reads',firestore:{rules,...emulatorAddress}});
const subscriptions=[];
try{
 const profiles=[['a','owner','甲'],['b','editor','乙'],['c','editor','丙'],['d','editor','丁',false],['e','viewer','戊']];
 const avatars=db=>doc(db,'shopAssets','orderAvatars');
 const sample={dawei:'demo-a',yu:'demo-b',boss:'demo-c'};
 await env.withSecurityRulesDisabled(async ctx=>{
  const admin=ctx.firestore();
  for(const [id,role,name,active=true] of profiles)await setDoc(doc(admin,'members',id),{role,name,active});
  await setDoc(avatars(admin),sample);
  await setDoc(doc(admin,'shopAssets','other'),{value:'private'});
 });
 const connect=id=>env.authenticatedContext(id).firestore();
 const a=connect('a'),b=connect('b'),c=connect('c'),secondB=connect('b');
 const owner=store(a,'a','orders','甲'),peer=store(b,'b','orders','乙'),other=store(c,'c','orders','丙');
 const source=JSON.parse(readFileSync('current-order.json','utf8'));
 const order='count-message-reads',draft='draft-message-1',first='final-message-1',next='final-message-2';
 const d=Core.create(source,'2026-12-20',order);
 for(const p of d.catalog){
  if(p.id==='cn:45')Core.edit(d,p.id,'unit','봉');
  if(p.id==='other:11')Core.edit(d,p.id,'unit','세트');
  Core.finish(d,p.id,true);
 }
 d.status='reviewed';
 const created=await owner.create(order,Cloud.submission(d,Core,source),draft);
 const finalized=await owner.finalize(order,created,first);
 const target=(db,key=first+'_b',id=order)=>doc(db,'orders',id,'messageReads',key);
 const receipt=(fields={})=>({uid:'b',name:'乙',mutationId:first,readAt:serverTimestamp(),...fields});
 const denied=async promise=>assert.rejects(promise,e=>e.code==='permission-denied');
 // No one can read or write on another member's behalf, even an owner.
 await denied(owner.markRead(order,first));
 await denied(peer.markRead(order,draft));
 await denied(peer.markRead(order,'nonexistent-mutation'));
 await denied(peer.markRead(order+'-other',first));
 await denied(store(b,'b','orders','假名').markRead(order,first));
 await assert.rejects(peer.markRead(order,first+'/fake'),/消息编号/);
 await assert.rejects(peer.markRead(order+'/bad/child',first),/订单编号/);
 await assert.rejects(store(b,'b','sandboxOrders','乙').markRead(order,first),/订单编号/);
 await assertFails(setDoc(target(a),receipt()));
 await assertFails(setDoc(target(b,first+'_c'),receipt()));
 for(const forge of [{uid:'c'},{name:'丙'},{mutationId:draft},{extra:true},{readAt:Timestamp.fromMillis(1)}]){
  await assertFails(setDoc(target(b),receipt(forge)));
 }
 const outsider=[connect('d'),connect('e'),connect('unregistered'),env.unauthenticatedContext().firestore()];
 for(const client of [owner,peer,other])assert.deepEqual(await client.readAvatars(),sample);
 assert.equal(await store(a,'a','sandboxOrders','甲').readAvatars(),null);
 await denied(store(outsider[0],'d','orders','丁').readAvatars());
 for(const db of [a,b,c])assert.deepEqual((await getDocFromServer(avatars(db))).data(),sample);
 for(const db of outsider)await denied(getDocFromServer(avatars(db)));
 for(const db of [a,b,...outsider]){
  await denied(getDocsFromServer(collection(db,'shopAssets')));
  await denied(getDocFromServer(doc(db,'shopAssets','other')));
  await denied(getDocFromServer(doc(avatars(db),'private','details')));
  await denied(updateDoc(avatars(db),{yu:'changed'}));
  await denied(deleteDoc(avatars(db)));
 }
 await env.withSecurityRulesDisabled(ctx=>deleteDoc(avatars(ctx.firestore())));
 for(const db of [a,b,...outsider])await denied(setDoc(avatars(db),sample));
 console.log('PASS only active owners and editors can get the exact avatar document, with no list or client write access');
 for(const [i,db] of outsider.entries()){
  const uid=['d','e','unregistered','anonymous'][i],name=['丁','戊','己','庚'][i];
  await assertFails(setDoc(target(db,first+'_'+uid),receipt({uid,name})));
  await assertFails(getDocsFromServer(collection(db,'orders',order,'messageReads')));
 }
 assert.equal((await getDocsFromServer(collection(a,'orders',order,'messageReads'))).size,0);
 console.log('PASS only recipients can write their own server-timed views of an existing finalized revision');
 const updates=[],errors=[];
 subscriptions.push(owner.watchReads(order,rows=>updates.push(rows),err=>errors.push(err)));
 async function waitFor(count){
  const end=Date.now()+12000;
  while(Date.now()<end){
   if(errors.length)throw errors[0];
   if(updates.at(-1)?.length===count)return updates.at(-1);
   await delay(25);
  }
  throw Error('Timed out waiting for '+count+' confirmed receipts');
 }
 await waitFor(0);
 await Promise.all([peer.markRead(order,first),store(secondB,'b','orders','乙').markRead(order,first)]);
 const initial=await waitFor(1);
 assert.equal(initial[0].uid,'b');
 assert.equal(initial[0].name,'乙');
 assert.equal(initial[0].mutationId,first);
 assert(Number.isFinite(initial[0].readAt)&&initial[0].readAt>0);
 const saved=(await getDocFromServer(target(c))).data();
 assert.equal(initial[0].readAt,saved.readAt.toMillis());
 await peer.markRead(order,first);
 assert.deepEqual((await getDocFromServer(target(c))).data(),saved);
 await assertFails(setDoc(target(b),receipt()));
 await assertFails(updateDoc(target(b),{readAt:serverTimestamp()}));
 await assertFails(deleteDoc(target(b)));
 await assertFails(deleteDoc(target(a)));
 for(const db of outsider)await assertFails(getDocFromServer(target(db)));
 await other.markRead(order,first);
 assert.deepEqual((await waitFor(2)).map(r=>r.uid).sort(),['b','c']);
 assert.deepEqual(await owner.read(order),finalized);
 assert.equal((await owner.history(order)).length,2);
 console.log('PASS concurrent devices, first-view retention, two independent readers, immutable receipts, unchanged order and history');
 const pending=await owner.finalize(order,finalized,'reopened-message','pending');
 await denied(other.markRead(order,pending.mutationId));
 await peer.finalize(order,pending,next);
 await denied(peer.markRead(order,next));
 await owner.markRead(order,next);
 const latest=await waitFor(3);
 assert.deepEqual(latest.filter(x=>x.mutationId===next).map(x=>x.uid),['a']);
 assert.equal(latest.filter(x=>x.mutationId===first).length,2);
 assert.equal((await getDocsFromServer(collection(b,'orders',order+'-other','messageReads'))).size,0);
 assert.deepEqual(errors,[]);
 console.log('PASS reopening, new sender, previous message retained, other orders isolated');
}finally{
 for(const stop of subscriptions)stop();
 await env.cleanup();
}

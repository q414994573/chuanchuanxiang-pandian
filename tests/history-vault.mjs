// Local only. Exercise the existing and release rule profiles on realistic data.
import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {doc,setDoc,getDoc,deleteDoc,updateDoc} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../cloud/shared-count.js';
import {store} from '../cloud/store.js';
import Core from '../count-core.js';
import T from '../redesign-preview/trace.cjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):[0-9]+$/);
const source=JSON.parse(readFileSync('current-order.json'));
const env=await initializeTestEnvironment({projectId:'demo-ccx-history',firestore:{rules:readFileSync(process.env.CCX_RULES||'firestore.rules','utf8'),...emulatorAddress}});
try{
 const profiles=[['a','owner','甲'],['b','editor','乙']];
 await env.withSecurityRulesDisabled(async ctx=>{for(const [uid,role,name] of profiles)await setDoc(doc(ctx.firestore(),'members',uid),{role,name,active:true});});
 const db=env.authenticatedContext('a').firestore(),second=env.authenticatedContext('b').firestore();
 const api=store(db,'a','orders','甲');
 const a=sharedCountStore(db,'a','甲',Core,source),b=sharedCountStore(second,'b','乙',Core,source);
 function blank(id,date='2026-12-12'){
  const d=Core.create(source,date,'count-'+id);d.scope=['kr'];d.seen={};d.ackWrong={};return d;
 }
 const empty=await a.start(blank('old-blank'));
 const base=await b.newBlank(blank('yesterday'),empty);
 const local=Core.clone(base.draft);
 for(const p of local.catalog)if(Core.inScope(local,p)){Core.edit(local,p.id,'decision','skip');local.seen[p.id]=true;}
 const saved=await b.save(base,local);
 const closed=Core.clone(saved.draft);
 for(const p of closed.catalog)if(Core.inScope(closed,p))Core.finish(closed,p.id,true);
 closed.status='reviewed';closed.reviewedAt=new Date().toISOString();
 const done=await a.finalize(saved,closed);
 const original=await api.read(done.orderId);
 const frozen=process.env.CCX_RULES==='firestore.release.rules';
 if(frozen)await assert.rejects(a.reopen(done),e=>e.code==='permission-denied');
 assert.deepEqual(await api.sealHistory(),{orders:1,versions:1,drafts:1,heads:1,created:4});
 assert.equal((await api.sealHistory()).created,0);
 assert.deepEqual(await api.read(done.orderId),original);
 const backup=doc(db,'preOrders',done.orderId);
 const raw=(await getDoc(backup)).data();
 assert.deepEqual(raw,(await getDoc(doc(db,'orders',done.orderId))).data());
 await assertFails(updateDoc(backup,{revision:999}));await assertFails(deleteDoc(backup));
 await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'preOrders',done.orderId)));
 await assertFails(setDoc(doc(db,'preOrders','count-forged'),raw));
 await assertFails(setDoc(doc(db,'preOrders',done.orderId,'revisions','fake'),raw));
 let head=await a.newBlank(blank('long','2026-12-13'),done);
 await assertFails(setDoc(doc(db,'preHeads',head.mutationId),(await getDoc(doc(db,'sharedCounts/current'))).data()));
 if(frozen){
  await assert.rejects(api.finalize(done.orderId,original,'count-immutable-test','pending'),e=>e.code==='permission-denied');
  assert.deepEqual(await api.read(done.orderId),original);
 }
 const active=await a.read();
 const forged=doc(db,'sharedCounts/current/tracePages',active.mutationId);
 await assertFails(setDoc(forged,(await getDoc(doc(db,'sharedCounts/current'))).data()));
 console.log('PASS read-back of the exact old order, revisions, draft and head. Protected originals and new business date.');
 const expected=[];
 for(let i=1;i<=33;i++){
  const next=Core.clone(head.draft),peer=i%2?a:b;
  for(const p of next.catalog)if(Core.inScope(next,p)){Core.edit(next,p.id,'quantity',String(i));next.seen[p.id]=true;expected.push([p.id,i]);}
  head=await peer.save(head,next);
 }
 const full=await T.expand((await b.read()).draft,b.readTracePage);
 assert.deepEqual(T.events(full).filter(x=>x.id).map(e=>[e.id,parseInt(e.b)]),expected);
 assert.equal(T.events(full).filter(x=>x.left).length,32);assert(!full.trace.partial);
 assert(head.draft.trace.previous);
 const key=head.draft.trace.previous,page=doc(db,'sharedCounts/current/tracePages',key);
 assert((await getDoc(page)).exists());
 await assertFails(updateDoc(page,{date:'2024-01-02'}));await assertFails(deleteDoc(page));
 await assertFails(getDoc(doc(env.authenticatedContext('outsider').firestore(),'sharedCounts/current/tracePages',key)));
 const final=Core.clone(head.draft);
 for(const p of final.catalog)if(Core.inScope(final,p))Core.finish(final,p.id,false);
 final.status='reviewed';final.reviewedAt=new Date().toISOString();
 const sealed=await b.finalize(head,final);
 const prior=await api.references('2026-12-14');
 assert.deepEqual(prior.map(r=>r.id),[sealed.orderId]);
 assert.deepEqual(await api.references('2026-12-13'),[]);
 const history=await api.history(sealed.orderId);
 const view=await T.expand(JSON.parse(history[0].snapshot),a.readTracePage);
 assert.equal(T.events(view).length,expected.length+33);
 assert.equal((await api.sealHistory()).created,0);
 assert.equal((await getDoc(doc(db,'preOrders',sealed.orderId))).exists(),false);
 if(frozen)assert.equal((await a.reopen(sealed)).stage,'draft');
 console.log('PASS '+expected.length+' item changes, 32 handoffs, finalization across pages, no lost or duplicated events.');
}finally{await env.cleanup();}

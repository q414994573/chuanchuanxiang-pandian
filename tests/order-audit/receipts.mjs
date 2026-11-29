import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {setDoc,doc} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../../cloud/shared-count.js';
import {store} from '../../cloud/store.js';
import fixture from './fixture.cjs';
const {client,Core,source}=fixture;
const projectId='demo-ccx-order-receipts';
if(process.env.GCLOUD_PROJECT!==projectId||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Run this suite with the local demo emulator');
const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
const env=await initializeTestEnvironment({projectId,firestore:{rules:readFileSync('firestore.rules','utf8'),host,port:Number(port)}});
const result=[];
try{
 await env.withSecurityRulesDisabled(async c=>{for(const role of ['owner','editor'])await setDoc(doc(c.firestore(),'members',role),{role,name:role,active:true});});
 const clients={};for(const role of ['owner','editor']){
  const db=env.authenticatedContext(role).firestore();
  clients[role]={shared:sharedCountStore(db,role,role,Core,source),orders:store(db,role,'orders',role)};
 }
 let prior=null;
 for(const role of ['owner','editor'])for(const scenario of ['lost-before-commit','no-peer','other-product','same-to-original','same-to-third-value','same-to-original-reload','same-to-third-with-watch','failed-before-peer-change']){
  const peer=clients[role==='owner'?'editor':'owner'],mine=clients[role];
  const id='count-receipt-'+role+'-'+scenario;
  const initial=Core.create(source,'2026-11-30',id);initial.seen={};
  for(const p of initial.catalog){
   if(p.id==='cn:45')Core.edit(initial,p.id,'unit','봉');
   if(p.id==='other:11')Core.edit(initial,p.id,'unit','세트');
   if(p.id==='cn:9')Core.edit(initial,p.id,'quantity','2');
   Core.finish(initial,p.id,p.id!=='cn:9');initial.seen[p.id]=true;
  }
  const head=await mine.shared.start(initial,prior);prior=id;
  const reviewed=structuredClone(head.draft);reviewed.status='reviewed';reviewed.reviewedAt=new Date().toISOString();
  const confirmed=await mine.shared.finalize(head,reviewed);
  const {h}=client(role);h.ctx.record=confirmed;h.ctx.loaded=await mine.orders.read(id);
  h.ctx.orders=mine.orders;
  let first=true;
  h.ctx.amendStore={...mine.shared,amend:async(...args)=>{
   if(first){first=false;if(!['lost-before-commit','failed-before-peer-change'].includes(scenario))await mine.shared.amend(...args);throw Error('simulated interrupted response');}
   return mine.shared.amend(...args);
  }};
  h.run(`peerApi=amendStore;api=orders;draft=C.clone(record.draft);peerBase=peerLatest=record;acceptOrder(loaded);
   setAmendment('cn:9','4','箱')`);
  await h.run('saveAmendments()');
  assert.equal(h.run('amendLocked()'),true,'pending until outcome is known');
  const afterFirst=await peer.orders.read(id);
  assert.equal(afterFirst.quantities['cn:9'],['lost-before-commit','failed-before-peer-change'].includes(scenario)?2000:4000);
  const other=scenario==='other-product',same=scenario.startsWith('same-')||scenario==='failed-before-peer-change';
  if(other||same){
   const key=other?'cn:94':'cn:9',value=scenario.startsWith('same-to-original')?'2':other?'7':'6';
   await peer.shared.amend(id,[{id:key,base:{amount:afterFirst.quantities[key],unit:afterFirst.units[key]},quantity:value,unit:afterFirst.units[key]}],crypto.randomUUID());
  }
  const beforeRetry=await peer.orders.read(id);
  if(scenario.endsWith('reload')||scenario.endsWith('with-watch')){
   h.ctx.remote=await mine.shared.read();h.ctx.refreshed=beforeRetry;
   if(scenario.endsWith('reload'))h.run('amendment=null');
   h.run('peerLatest=peerBase=remote;draft=C.clone(remote.draft);acceptOrder(refreshed)');
  }
  // The app can regain connectivity before a newer watch event arrives.
  try{await h.run('saveAmendments()');}catch(e){if(!/核对/.test(e.message))throw e;}
  const newest=await peer.orders.read(id),current=await mine.shared.read();
  assert.equal(newest.mutationId,current.mutationId);
  const expectedQuantity=scenario.startsWith('same-to-original')?2000:scenario.startsWith('same-to-third')||scenario==='failed-before-peer-change'?6000:4000;
  const expectedRevision=beforeRetry.revision+(scenario==='lost-before-commit'?1:0);
  const pending=h.run('amendLocked()');
  const {h:observer,copies:out}=client(role);observer.ctx.latest=newest;observer.ctx.current=current;
  observer.run('draft=C.clone(current.draft);peerLatest=peerBase=current;acceptOrder(latest)');
  await observer.run("supplierExport('cn')");
  const line=out.at(-1).split('\n').find(x=>x.startsWith('鸡精 '));
  if(other)assert.ok(out.at(-1).split('\n').some(x=>x.includes('馄饨 7箱')));
  const ok=newest.quantities['cn:9']===expectedQuantity&&newest.revision===expectedRevision&&pending===(scenario==='failed-before-peer-change')&&line==='鸡精 '+(expectedQuantity/1000)+'箱';
  result.push({role,scenario,expectedQuantity,actualQuantity:newest.quantities['cn:9'],expectedRevision,actualRevision:newest.revision,pending,line,ok});
  console.log(JSON.stringify(result.at(-1)));
 }
}finally{await env.cleanup();}
if(result.some(r=>!r.ok))process.exitCode=1;

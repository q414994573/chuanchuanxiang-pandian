import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {doc,setDoc,disableNetwork,enableNetwork} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../cloud/shared-count.js';
import Core from '../count-core.js';
const require=createRequire(import.meta.url),source=JSON.parse(readFileSync('current-order.json'));
const existing=readFileSync('tests/redesign-interactions.test.cjs','utf8');
const harnessSource=existing.slice(existing.indexOf('function harness('),existing.indexOf("test('production mode"));
const harness=Function('require','Core','source',`const fs=require('node:fs'),vm=require('node:vm');${harnessSource};return harness;`)(require,Core,source);
for(const role of ['owner','editor']){
const env=await initializeTestEnvironment({projectId:'demo-ccx-live-view-'+role,firestore:{rules:readFileSync('firestore.rules','utf8'),...emulatorAddress}});
try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'members','a'),{role,name:'大伟',active:true}));
 const db=env.authenticatedContext('a').firestore();
 const api=sharedCountStore(db,'a','大伟',Core,source);
 const head=await api.start(Core.create(source,'2026-10-23','count-live-view'));
 const h=harness(true);h.ctx.head=head;
 h.ctx.testApi=api;
 h.run(`peerEnabled=true;member={role:'${role}'};peerApi=testApi;screen='count';peerReceive(head,true);globalThis.expectations={};globalThis.failures=[];globalThis.frames=0;
 render=paintRows=()=>{frames++;for(const [id,qty] of Object.entries(expectations)){if(draft.items[id].quantity!==qty||!seen(id))failures.push({id,qty:draft.items[id].quantity,seen:seen(id),revision:peerBase?.revision,conflict:peerConflict,stack:new Error().stack});}};`);
 const stop=api.watch(record=>{h.ctx.incoming=record;h.run('peerReceive(incoming)');},e=>{throw e;});
 try{
  for(let round=0;round<source.products.length;round++){
   h.run(`viewCat=Flow.catOf(draft.catalog[${round}]);openCount(${round},'qty');typeKey('1');expectations[draft.catalog[pos].id]='1';nextCell();`);
   if(round%2===0)await new Promise(r=>setTimeout(r,25));
  }
  for(let round=0;round<8&&h.run('peerDirty()||!!peerFlight');round++)await h.run('peerSave()');
  await new Promise(r=>setTimeout(r,100));
  assert.equal(h.run('cloudConflict'),false,h.run('peerConflict'));
  assert.equal(h.run('failures.length'),0,h.run('JSON.stringify(failures.slice(0,8))'));
  const saved=await api.read();for(const p of source.products){assert.equal(saved.draft.items[p.id].quantity,'1');assert.equal(saved.draft.seen[p.id],true);}
  console.log('PASS '+role+' all '+source.products.length+' products: rapid entry, next cell, live watch, save returns and persisted count progress');
 }finally{stop();}
 // Prove this against Firestore metadata as well as the page fixture: Wi-Fi
 // may remain connected even when the client has only its cached snapshot.
 let resolveEvent;const nextEvent=()=>new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('metadata transition timed out')),9000);
  resolveEvent=v=>{clearTimeout(t);resolve(v);};
 });
 let target='server', observed=nextEvent();
 const emit=v=>{if(v===target)resolveEvent(v);};
 const end=api.watch(()=>emit('server'),e=>{throw e;},()=>emit('cache'));
 try{
  assert.equal(await observed,'server');
  target='cache';observed=nextEvent();await disableNetwork(db);assert.equal(await observed,'cache');
  target='server';observed=nextEvent();await enableNetwork(db);assert.equal(await observed,'server');
  console.log('PASS '+role+' listener distinguishes server, cache-only and server recovery');
 }finally{end();}
}finally{await env.cleanup();}
}

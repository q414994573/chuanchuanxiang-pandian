'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {generate,addition}=require('../scripts/chat-rules.cjs');
const {expected}=require('../scripts/check-live-rules.cjs');
test('only the exact read-only shop avatar document was added to the deployed chat policy',()=>{
 const block=`  match /shopAssets/orderAvatars {
   allow get: if member();
   allow list,write: if false;
  }
`;
 const actual=expected('chat-151');
 assert(actual.includes(block));
 assert.equal(require('node:crypto').createHash('sha256').update(actual.replace(block,'')).digest('hex'),
  '1c059ae56f1bf29a7932258e4386b26cf5e9961ba56aded84fb1eaca82749999');
});
test('the chat rule candidate is purely additive and its isolated emulator test is mandatory',()=>{
 const actual=fs.readFileSync('firestore.chat.rules','utf8');
 assert.equal(actual,generate());
 assert.equal(actual,expected('chat-152'));
 assert.equal(actual.replace(addition,''),expected(152));
 assert.equal(expected('chat-151').replace(addition,''),expected(151));
 const release=fs.readFileSync('scripts/release-check.cjs','utf8');
 assert(release.includes("emulate('ccx-message-reads','tests/message-reads.mjs')"));
 assert(release.includes("check('node',['scripts/chat-rules.cjs'])"));
});
test('the message listener ignores cached and pending reads, forwards errors and returns an unsubscribe function',()=>{
 // Isolate snapshot metadata combinations which are timing-dependent on real networks.
 let listener,fail,stopped=false;
 const context={
  doc:(...parts)=>parts.join('/'),collection:(...parts)=>parts.join('/'),
  onSnapshot(path,options,next,error){
   assert.equal(path,'db/orders/count-demo/messageReads');
   assert.equal(options.includeMetadataChanges,true);
   listener=next;fail=error;
   return ()=>{stopped=true};
  },
 };
 const source=fs.readFileSync('cloud/store.js','utf8').replace(/^import .*;$/gm,'').replace('export function store','function store');
 const api=vm.runInNewContext(source+"\nstore('db','a','orders','甲')",context);
 const received=[],errors=[];
 const stop=api.watchReads('count-demo',rows=>received.push(JSON.parse(JSON.stringify(rows))),e=>errors.push(e));
 assert.throws(()=>api.watchReads('bad/path',()=>{},()=>{}),/订单编号/);
 const row={uid:'b',name:'乙',mutationId:'final-message-1',readAt:1234567};
 const entry={id:'final-message-1_b',data:()=>({...row,readAt:{toMillis:()=>row.readAt}})};
 for(const fromCache of [true,false])for(const hasPendingWrites of [true,false]){
  if(fromCache||hasPendingWrites)listener({metadata:{fromCache,hasPendingWrites},docs:[entry]});
 }
 assert.deepEqual(received,[]);
 const metadata={fromCache:false,hasPendingWrites:false};
 listener({metadata,docs:[]});
 listener({metadata,docs:[entry,{...entry,id:'another'},{...entry,data:()=>({...row,readAt:null})}]});
 assert.deepEqual(received,[[],[row]]);
 fail('unavailable');assert.deepEqual(errors,['unavailable']);
 stop();assert.equal(stopped,true);
});
test('a future migration must keep the reviewed receipt and avatar policy together',()=>{
 const check=require('../scripts/check-chat-profile.cjs');
 const live=fs.readFileSync('firestore.chat.rules','utf8');
 check(live);
 const avatar=addition.indexOf('  match /shopAssets/');
 assert(avatar>0);
 for(const fragment of [addition.slice(0,avatar),addition.slice(avatar),addition]){
  assert.throws(()=>check(live.replace(fragment,'')),/Missing or changed/);
 }
 const candidate=fs.readFileSync('firestore.phase3.rules','utf8');
 if(candidate.includes(addition))check(candidate);
 else {
  assert.throws(()=>check(candidate),/Missing or changed/);
  const config=JSON.parse(fs.readFileSync('firebase.json','utf8')).firestore;
  assert.notEqual(config.rules,'firestore.phase3.rules');
  assert(config.predeploy.includes('node scripts/block-default-firestore-deploy.cjs'));
 }
});

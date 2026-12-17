'use strict';
// Run the shipped service worker against isolated CacheStorage, IndexedDB
// and public release bytes only. No Firebase, real push or network traffic.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const worker=fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8');
const manifest=JSON.parse(worker.match(/^const shellManifest=(.*);$/m)[1]);
const scope='https://fixture.invalid/shop/ordering/',shell='ccx-ordering-opening-'+manifest.version;
const assets=new Map(Object.keys(manifest.digests).map(ref=>[
 new URL(ref,scope).href,fs.readFileSync(path.join(__dirname,'../ordering',ref.split('?')[0]))
]));
const script=[...assets.keys()].find(url=>url.includes('preview.bundle.js?'));
const index=scope+'index.html';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(){
 const handlers={},cache=new Map(assets),db=new Map(),requests=[],writes=[];
 const f={cache,db,requests,writes,network:async url=>new Response(assets.get(url))};
 const self={registration:{scope},addEventListener:(k,fn)=>handlers[k]=fn};
 const caches={open:async name=>{
  assert.equal(name,shell);
  return {
   match:async key=>cache.has(key)?new Response(cache.get(key)):undefined,
   put:async(key,res)=>{
    if(f.denyCache)throw Error('cache quota');
    if(f.delay)await f.delay;
    writes.push(key);cache.set(key,Buffer.from(await res.arrayBuffer()));
   }
  };
 }};
 const indexedDB={open(name){
  assert.equal(name,shell);
  if(f.denyDB)throw Error('storage denied');
  const r={result:{close(){},transaction(){
   const tx={objectStore:()=>({
    get(key){const op={result:db.get(key)};queueMicrotask(()=>op.onsuccess());return op;},
    put(row,key){writes.push(key);db.set(key,row);queueMicrotask(()=>tx.oncomplete());}
   })};return tx;
  }}};
  queueMicrotask(()=>r.onsuccess());return r;
 }};
 vm.runInNewContext(worker,{URL,Response,AbortSignal,crypto,self,caches,indexedDB,
  fetch:(url,options)=>{requests.push({url,options});return f.network(url);}});
 f.status=async()=>{
  let task,reply;
  handlers.message({data:'ccx-shell-status',waitUntil:p=>task=p,ports:[{postMessage:r=>reply=r}]});
  await task;assert.equal(reply.version,manifest.version);return reply.ok;
 };
 f.start=(url=script,mode='no-cors')=>{
  const jobs=[];let result;
  handlers.fetch({request:{url,method:'GET',mode},respondWith:p=>result=p,waitUntil:p=>jobs.push(p)});
  return {result,done:Promise.all(jobs)};
 };
 f.read=async(...args)=>{
  const {result,done}=f.start(...args);
  const [r]=await Promise.all([result,done]);
  return Buffer.from(await r.arrayBuffer());
 };
 return f;
}
test('offline diagnosis checks actual public bytes, stays local and does not repair silently',async()=>{
 const f=fixture();
 assert.equal(await f.status(),true);
 for(const [url,bytes] of assets){
  const bad=Buffer.from(bytes);bad[0]^=1;f.cache.set(url,bad);
  assert.equal(await f.status(),false,url);
  f.cache.set(url,bytes);
 }
 f.cache.delete(script);assert.equal(await f.status(),false);
 assert.deepEqual(f.requests,[]);assert.deepEqual(f.writes,[]);
});
test('repair of a damaged bundle survives returning offline without another download',async()=>{
 const f=fixture();f.cache.set(script,Buffer.from('broken'));
 assert.equal(await f.status(),false);
 assert.deepEqual(await f.read(),assets.get(script));
 assert.deepEqual(f.writes,[script]);
 f.network=async()=>{throw Error('offline');};
 assert.equal(await f.status(),true);assert.deepEqual(await f.read(),assets.get(script));
 assert.equal(f.requests.length,1);
});
test('a bad shell page can be replaced from the verified mirror without storing the incoming notice',async()=>{
 const f=fixture();f.cache.set(index,Buffer.alloc(0));
 f.network=async url=>new Response(url===index?'incorrect':assets.get(index));
 assert.deepEqual(await f.read(scope+'?notice=fixture','navigate'),assets.get(index));
 assert.deepEqual(f.writes,[index]);assert.equal(await f.status(),true);
 assert.equal(f.requests.length,2);assert.equal(f.requests[0].url,index);
 const mirror=new URL(f.requests[1].url);
 assert.equal(mirror.pathname,'/recovery/'+sha(assets.get(index))+'.bin');assert.equal(mirror.search,'');
 for(const {options} of f.requests){
  assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
 }
});
test('wrong bytes from both origins never reach the app or the repaired cache',async()=>{
 const f=fixture();f.cache.set(script,Buffer.from('broken'));
 f.network=async()=>new Response('wrong release');
 await assert.rejects(f.read(),/Wrong public resource/);
 assert.equal(f.requests.length,2);assert.deepEqual(f.writes,[]);assert.equal(await f.status(),false);
});
test('a corrupted cache cannot hide verified database fallback after CacheStorage rejects writes',async()=>{
 const f=fixture();f.denyCache=true;f.cache.set(script,Buffer.from('bad'));
 assert.deepEqual(await f.read(),assets.get(script));assert.equal(f.db.has(script),true);
 f.network=async()=>{throw Error('offline');};
 assert.equal(await f.status(),true);assert.deepEqual(await f.read(),assets.get(script));
 f.db.get(script).bytes=new ArrayBuffer(1);assert.equal(await f.status(),false);
 assert.equal(f.requests.length,1);
});
test('unavailable storage never suppresses a verified online response or claims offline readiness',async()=>{
 const f=fixture();f.denyCache=f.denyDB=true;f.cache.set(script,Buffer.from('broken'));
 assert.deepEqual(await f.read(),assets.get(script));
 assert.deepEqual(f.writes,[]);assert.equal(await f.status(),false);
});
test('delivery does not await a slow repair, but the event keeps the write alive',async()=>{
 const f=fixture();f.cache.set(script,Buffer.from('broken'));
 let unblock;f.delay=new Promise(resolve=>unblock=resolve);
 const {result,done}=f.start();
 try{assert.deepEqual(Buffer.from(await (await result).arrayBuffer()),assets.get(script));
  assert.equal(f.writes.length,0);
 }finally{unblock();}
 await done;assert.deepEqual(f.writes,[script]);assert.equal(await f.status(),true);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const worker=fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8');
const url='https://fixture.invalid/restaurant/ordering/',movie=url+'intro/e.mp4';
const bytes=fs.readFileSync(require.resolve('../ordering/intro/e.mp4'));
const video=()=>new Response(bytes,{headers:{'content-type':'video/mp4'}});
function browser({serve=video,quota=false}={}){
 const handlers={},cache=new Map(),requests=[];
 const self={registration:{scope:url},addEventListener:(kind,fn)=>handlers[kind]=fn};
 vm.runInNewContext(worker,{
  self,URL,crypto,Response,AbortSignal,fetch:async (path,opts)=>{
   requests.push({path,...opts});
   return serve();
  },
  caches:{open:async key=>{
   assert.equal(key,'ccx-intro-media-v1');
   return {
    match:async p=>cache.get(p)?.clone(),
    put:async(p,r)=>{if(quota)throw Error('quota');cache.set(p,r);}
   };
  }}
 });
 function get(range,opts={}){
  const headers=new Headers(range?{range}:{}),jobs=[];
  let reply;
  handlers.fetch({request:{destination:'video',url:movie,method:'GET',mode:'no-cors',headers,...opts},
   waitUntil:job=>jobs.push(job),respondWith:r=>reply=r});
  return reply&&Promise.all([reply,...jobs]).then(([r])=>r);
 }
 return {cache,requests,get};
}
test('two decoder probes and offline seeks use one verified file and never read the ordering cache',async()=>{
 const {cache,requests,get}=browser();
 assert.equal(requests.length,0);
 const [probe,full]=await Promise.all([get('bytes=0-1'),get('bytes=0-')]);
 assert.equal(probe.headers.get('content-range'),'bytes 0-1/'+bytes.length);
 assert.deepEqual(Buffer.from(await probe.arrayBuffer()),bytes.subarray(0,2));
 assert.equal(full.status,206);assert.deepEqual(Buffer.from(await full.arrayBuffer()),bytes);
 assert.equal(cache.size,1);assert.equal(cache.get(movie).status,200);
 for(const [range,start,end] of [['bytes=37-48',37,49],['bytes=-9',bytes.length-9,bytes.length],['bytes=13-9999999',13,bytes.length]]){
  const response=await get(range);
  assert.equal(response.status,206);
  assert.equal(response.headers.get('content-range'),'bytes '+start+'-'+(end-1)+'/'+bytes.length);
  assert.equal(+response.headers.get('content-length'),end-start);
  assert.equal(response.headers.get('content-type'),'video/mp4');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(start,end));
 }
 for(const bad of ['bytes=-0','bytes=300-299','bytes='+bytes.length+'-']){
  const response=await get(bad);
  assert.equal(response.status,416);
  assert.equal(response.headers.get('content-range'),'bytes */'+bytes.length);
 }
 const response=await get();assert.equal(response.status,200);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 assert.equal(requests.length,1);
 const r=requests[0];
 assert.equal(r.path,movie);assert.equal(r.credentials,'omit');assert.equal(r.redirect,'error');assert.equal(r.referrerPolicy,'no-referrer');
});
test('only exact public movie URLs are handled, never APIs, navigation or conditional ranges',()=>{
 const {requests,get}=browser();
 for(const path of [movie+'?notice=fixture',movie.replace('e.mp4','f.mp4'),movie.replace('/restaurant/','/other/'),
  movie.replace('fixture.invalid','another.invalid'),url+'phone-test/receipt',url+'private.json']){
  assert.equal(get(null,{url:path}),undefined);
 }
 for(const opts of [{destination:'script'},{mode:'navigate'},{method:'POST'},{headers:new Headers({'if-range':'v1'})}]){
  assert.equal(get(null,opts),undefined);
 }
 assert.equal(get('bytes=0-1,10-20'),undefined);
 assert.deepEqual(requests,[]);
});
test('damaged cache is rechecked, offline misses do not start shell recovery, quota failure still plays',async()=>{
 const bad=()=>new Response('invalid',{headers:{'content-type':'video/mp4'}});
 const h=browser();h.cache.set(movie,bad());
 assert.deepEqual(Buffer.from(await (await h.get()).arrayBuffer()),bytes);
 assert.equal(h.requests.length,1);
 for(const serve of [bad,()=>new Response(bytes),()=>new Response(null,{status:206}),()=>{throw Error('offline');}]){
  const miss=browser({serve});
  assert.equal((await miss.get()).status,503);assert.equal(miss.cache.size,0);
  assert.equal(miss.requests.length,1);assert.equal(miss.requests[0].path,movie);
 }
 const full=browser({quota:true});assert.equal((await full.get()).status,200);assert.equal(full.cache.size,0);
});

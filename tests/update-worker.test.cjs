'use strict';
// Two isolated versions of the real phone worker. No push, server or shop data.
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),{createHash}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8');
const scope='https://shop.invalid/ordering/',prefix='ccx-ordering-opening-';
const old='1111111111111111',next='3333333333333333',obsolete='0000000000000000';
const activate={type:'ccx-activate',version:next};
function fixture(build){
 const page={type:'window',url:scope,id:'owner',visibilityState:'visible',frameType:'top-level'};
 const f={page,open:[page],controlled:[page],calls:0,deleted:[],reads:[],bytes:'verified'};
 const reg={scope,active:{state:'activated'},waiting:{state:'installed'}};
 f.reg=reg;
 const names=[prefix+obsolete,prefix+old,prefix+next,'ccx-intro-media-v1','ccx-notification-receipts-v1'];
 const caches={keys:async()=>names,delete:async n=>f.deleted.push(n),open:async n=>({
  match:async()=>{f.reads.push(n);return new Response(f.bytes);}
 })};
 const indexedDB={databases:async()=>names.map(name=>({name})),deleteDatabase:n=>f.deleted.push('db:'+n)};
 const digest=createHash('sha256').update(f.bytes).digest('hex');
 function versionWorker(worker,version){
  const handlers={},manifest={version,build,digests:{'index.html':digest,'./app.js':digest}};
  const self={serviceWorker:worker,registration:reg,addEventListener:(k,fn)=>handlers[k]=fn,
   skipWaiting:async()=>{f.calls++;if(f.fail)throw Error('blocked');}};
  const clients={matchAll:async opts=>{
   if(f.deny)throw Error('no window list');
   return opts?.includeUncontrolled?f.open:f.controlled;
  }};
  vm.runInNewContext(source.replace(/^const shellManifest=.*;$/m,'const shellManifest='+JSON.stringify(manifest)+';'),
   {URL,Response,AbortSignal,crypto,self,clients,caches,indexedDB,MessageChannel,
    setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,100)),clearTimeout});
  return handlers;
 }
 const active=versionWorker(reg.active,old),waiting=versionWorker(reg.waiting,next);
 reg.active.postMessage=(data,ports)=>{
  if(!f.unresponsive)active.message({source:reg.waiting,data,ports,waitUntil(){}});
 };
 f.run=async(handler,event={})=>{
  const tasks=[];handler({...event,waitUntil:p=>tasks.push(p)});
  await Promise.all(tasks);
 };
 f.activate=()=>f.run(waiting.activate);
 f.send=async(data=activate,confirm=()=>true,from=f.page)=>{
  const {port1,port2}=new MessageChannel();
  let answer;const messages=[];
  port1.onmessage=({data:msg})=>{
   if(msg.type==='ccx-confirm'){
    messages.push(msg);
    const ok=confirm();
    if(ok!==undefined)port1.postMessage({...msg,ok});
   }else answer=msg;
  };
  try{
   await f.run(waiting.message,{data,source:from,ports:[port2],origin:new URL(scope).origin});
   for(let i=0;!answer&&i<10;i++)await new Promise(setImmediate);
   return {answer,messages};
  }finally{port1.close();port2.close();}
 };
 return f;
}
test('cheap version check reads no files, existing integrity diagnosis still checks all files',async()=>{
 const f=fixture();
 assert.deepEqual((await f.send('ccx-shell-version')).answer,{version:next});
 assert.equal(f.reads.length,0);
 assert.deepEqual((await f.send('ccx-shell-status')).answer,{version:next,ok:true});
 assert.equal(f.reads.length,2);
 assert.equal(f.calls,0);
});
test('version and diagnostic replies include the release id and entry digest for a tagged build',async()=>{
 const build='2026-12-19.a',f=fixture(build);
 const metadata={version:next,build,entry:createHash('sha256').update('verified').digest('hex')};
 assert.deepEqual((await f.send('ccx-shell-version')).answer,metadata);
 assert.equal(f.reads.length,0);
 assert.deepEqual((await f.send('ccx-shell-status')).answer,{...metadata,ok:true});
 f.bytes='unverified';
 assert.deepEqual((await f.send('ccx-shell-status')).answer,{...metadata,ok:false});
 assert.equal(f.calls,0);
});
test('one visible controlled page confirms the matching verified waiting build over its private port',async()=>{
 const f=fixture();const {messages,answer}=await f.send();
 assert.deepEqual(messages,[{type:'ccx-confirm',version:next}]);
 assert.deepEqual(answer,{type:'ccx-result',version:next,ok:true,reason:''});
 assert.equal(f.reads.length,2);assert.equal(f.calls,1);
 await f.activate();
 assert.deepEqual(f.deleted.sort(),[prefix+obsolete,'db:'+prefix+obsolete].sort());
});
for(const [name,mutate] of Object.entries({
 'new target waiting':f=>f.reg.waiting={state:'installed'},
 'different build installing':f=>f.reg.installing={state:'installing'},
 'no controller':f=>f.controlled=[],
 'unresponsive controller':f=>f.unresponsive=true,
 'wrong entry':f=>f.page.url=scope+'rescue.html',
 'cross-origin entry':f=>f.page.url='https://other.invalid/ordering/',
 'hidden window':f=>f.page.visibilityState='hidden',
 'framed window':f=>f.page.frameType='nested',
 'missing client':f=>f.open=[],
 'second background tab':f=>f.open.push({...f.page,id:'two',visibilityState:'hidden'}),
 'clients API rejected':f=>f.deny=true,
 'corrupt resource':f=>f.bytes='corrupt'
}))test('reject activation before confirmation: '+name,async()=>{
 const f=fixture();mutate(f);const {answer,messages}=await f.send();
 assert.equal(answer.ok,false);assert.equal(messages.length,0);assert.equal(f.calls,0);
});
test('a pending version for a different release cannot activate this release',async()=>{
 const f=fixture();assert.equal((await f.send({...activate,version:old})).answer.reason,'changed');
 assert.equal(f.calls,0);
});
for(const [name,respond] of Object.entries({
 'edit started':()=>false,
 'answer never arrived':()=>undefined,
 'a second tab appeared':f=>{f.open.push({...f.page,id:'other'});return true;},
 'caller disappeared':f=>{f.open=[];return true;},
 'page became hidden':f=>{f.page.visibilityState='hidden';return true;},
 'release changed':f=>{f.reg.waiting={state:'installed'};return true;}
}))test('cancel while rechecking: '+name,async()=>{
 const f=fixture();const {answer,messages}=await f.send(activate,()=>respond(f));
 assert.equal(messages.length,1);assert.equal(answer.ok,false);assert.equal(f.calls,0);
});
test('a second activation request cannot race a confirmation',async()=>{
 const f=fixture();const a=f.send(),b=f.send();
 const results=await Promise.all([a,b]);
 assert.equal(results.filter(r=>r.answer.ok).length,1);
 assert.equal(results.filter(r=>r.answer.reason==='busy').length,1);assert.equal(f.calls,1);
});
test('a failed activation leaves the existing build usable',async()=>{
 const f=fixture();f.fail=true;assert.equal((await f.send()).answer.ok,false);
 assert.deepEqual(f.deleted,[]);
});
test('unconfirmed activation never prunes a shell while a page could still be using it',async()=>{
 const f=fixture();await f.activate();assert.deepEqual(f.deleted,[]);
});
test('natural activation with no pages keeps current shell, movies and receipts',async()=>{
 const f=fixture();f.open=[];await f.activate();
 assert.deepEqual(f.deleted.sort(),[prefix+obsolete,prefix+old,'db:'+prefix+obsolete,'db:'+prefix+old].sort());
});

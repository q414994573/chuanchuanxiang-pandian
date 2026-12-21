'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const Core=require('../count-core.js'),source=require('../current-order.json');
// Reuse the app harness without registering the interaction suite twice.
const interactions=fs.readFileSync(require.resolve('./redesign-interactions.test.cjs'),'utf8');
const fixture=interactions.slice(interactions.indexOf('function harness('),interactions.indexOf("test('production mode"));
const harness=Function('require','Core','source',"const fs=require('node:fs'),vm=require('node:vm');"+fixture+';return harness;')(require,Core,source);

function app(role='editor'){
 const h=harness(true);
 h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restored-local'};
 h.run(`releaseLocked=false;peerEnabled=true;screen='count';member={active:true,role:'${role}'};user={uid:'test-${role}'};
  peerBase=peerLatest={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};
  cloudReady=true;cloudPending=false;cloudPhase='saved';saveLocalEnvelope();
  globalThis.writes=[];peerApi={save:async(base,sent)=>{
   writes.push(JSON.parse(localStorage.getItem(KEY)).draft.items['kr:7'].quantity);
   return {...base,revision:base.revision+1,draft:C.clone(sent)};
  }};`);
 h.key=h.run('KEY');
 h.read=()=>JSON.parse(h.saved.get(h.key));
 h.retry=()=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act:'backup-retry'}}:null}});
 h.type=()=>h.run("Core().edit(draft,'kr:7','quantity','7');persistLocal()");
 const put=h.ctx.localStorage.setItem;
 h.block=match=>{h.ctx.localStorage.setItem=(k,v)=>{if(match(k))throw Error('quota');put(k,v);};};
 h.unblock=()=>{h.ctx.localStorage.setItem=put;};
 h.fail=()=>{h.block(k=>k===h.key);assert.throws(h.type,/本机保存失败/);h.unblock();};
 return h;
}

for(const role of ['owner','editor'])test('retry writes the retained input locally before any shared request for '+role,async()=>{
 const h=app(role);h.fail();
 assert.equal(h.read().draft.items['kr:7'].quantity,'');
 assert.match(h.run('backupStatusHtml()'),/backup-retry/);
 assert.equal(h.run('writes.length'),0);
 await h.retry();
 assert.deepEqual([...h.run('writes')],['7']);
 assert.equal(h.read().draft.items['kr:7'].quantity,'7');
 assert.equal(h.read().peerBase.revision,2);
 assert.equal(h.run('localSaveFailed||cloudPending'),false);
 assert.match(h.run('backupMessage()'),/云端已备份/);
});
test('persistent quota failure retains input and repeated retry remains available',async()=>{
 const h=app();h.fail();h.block(k=>k===h.key);await h.retry();
 assert.equal(h.run('writes.length'),0);assert.equal(h.run("draft.items['kr:7'].quantity"),'7');
 assert.match(h.run('backupStatusHtml()'),/本机保存失败.*backup-retry/);
 h.unblock();await h.retry();assert.deepEqual([...h.run('writes')],['7']);
});
for(const guard of ['localConflict=true','localBlocked=true','cloudConflict=true','member.active=false','member=null','user=null']){
 test('retry respects '+guard,async()=>{
  const h=app();h.fail();const before=h.saved.get(h.key);h.run(guard);
  await h.retry();assert.equal(h.saved.get(h.key),before);assert.equal(h.run('writes.length'),0);
  assert.equal(h.run("draft.items['kr:7'].quantity"),'7');
  if(guard==='cloudConflict=true')assert.equal(h.run('cloudConflict'),true);
 });
}
test('a tab change not yet delivered as a storage event stops retry',async()=>{
 const h=app();h.fail();h.saved.set(h.key,'another page');await h.retry();
 assert.equal(h.saved.get(h.key),'another page');assert.equal(h.run('writes.length'),0);
 assert.equal(h.run('localConflict'),true);assert.match(h.run('backupMessage()'),/另一页面/);
});
test('retry can still secure the local input when disconnected from the shared client',async()=>{
 const h=app();h.fail();h.run('peerApi=null');await h.retry();
 assert.equal(h.read().draft.items['kr:7'].quantity,'7');assert.doesNotMatch(h.run('backupMessage()'),/云端已备份/);
});
test('quota failure while applying a watch update is retriable without discarding unrelated local input',async()=>{
 const h=app();h.type();h.block(k=>k===h.key);
 h.run(`globalThis.other=C.clone(peerBase);other.revision=2;Core().edit(other.draft,'kr:8','quantity','9');peerReceive(other)`);
 assert.equal(h.run('cloudConflict'),false);assert.equal(h.run('localSaveFailed'),true);
 h.unblock();await h.retry();
 assert.equal(h.read().draft.items['kr:8'].quantity,'9');assert.deepEqual([...h.run('writes')],['7']);
});

function restoreApp(){
 const h=app();h.ctx.file={size:100,text:async()=>h.run('importText')};
 h.run(`globalThis.importText=JSON.stringify({draft});draft.status='reviewed';
  order={id:draft.id,orderStage:'finalized'};peerBase=peerLatest={...peerBase,stage:'finalized',draft:C.clone(draft)};
  saveLocalEnvelope();globalThis.original={draft,order,peerBase,lastLocalRaw};
  globalThis.started=0;peerApi.start=async next=>{started++;throw Error('mock offline')};`);
 h.restore=()=>h.run('restoreBackupFile(file)');
 return h;
}
for(const part of [':recovery:',':restored:','main'])test('a failed '+part+' write leaves the original order and envelope active',async()=>{
 const h=restoreApp();h.block(k=>part==='main'?k===h.key:k.includes(part));
 await assert.rejects(h.restore(),/quota|本机保存失败/);
 assert.equal(h.run('started'),0);
 assert.equal(h.run('draft===original.draft&&order===original.order&&peerBase===original.peerBase'),true);
 assert.equal(h.saved.get(h.key),h.run('original.lastLocalRaw'));
 assert.equal(h.run('cloudConflict||localSaveFailed'),false);
});
test('a silent failed copy must be detected before replacing the live record',async()=>{
 const h=restoreApp(),put=h.ctx.localStorage.setItem;
 h.ctx.localStorage.setItem=(k,v)=>{if(!k.includes(':restored:'))put(k,v);};
 await assert.rejects(h.restore(),/副本保存失败/);
 assert.equal(h.run('started'),0);assert.equal(h.saved.get(h.key),h.run('original.lastLocalRaw'));
});
test('restoration cannot inherit a previous cloud receipt while pending or after failure',async()=>{
 const h=restoreApp();
 h.run("peerApi.start=()=>new Promise((resolve,reject)=>{globalThis.failRestore=reject})");
 const pending=h.restore();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.read().draft.id,'count-restored-local');assert.equal(h.read().peerBase,null);
 assert.doesNotMatch(h.run('backupMessage()'),/云端已备份/);
 h.run("failRestore(Error('mock offline'))");await assert.rejects(pending,/mock offline/);
 assert.equal(h.run('cloudConflict'),true);assert.doesNotMatch(h.run('backupMessage()'),/云端已备份/);
 await h.retry();assert.equal(h.run('cloudConflict'),true);assert.equal(h.run('writes.length'),0);
});
test('a failed local receipt after a successful restore retries without creating a second draft',async()=>{
 const h=restoreApp();let attempts=0;h.block(k=>k===h.key&&++attempts===2);
 h.run(`peerApi.start=async next=>{started++;return {localId:next.id,revision:2,stage:'draft',draft:C.clone(next)}}`);
 await assert.rejects(h.restore(),/本机保存失败/);
 assert.equal(h.run('cloudConflict'),false);assert.match(h.run('backupStatusHtml()'),/backup-retry/);
 assert.equal(h.read().peerBase,null);
 h.unblock();await h.retry();
 assert.equal(h.read().peerBase.localId,'count-restored-local');
 assert.equal(h.run('started'),1);assert.equal(h.run('writes.length'),0);
 assert.match(h.run('backupMessage()'),/云端已备份/);
});
test('a local receipt failure after a normal successful save does not resubmit the quantity',async()=>{
 const h=app();h.type();h.block(k=>k===h.key);await h.run('flushCloud()');
 assert.equal(h.run('localSaveFailed'),true);assert.equal(h.read().peerBase.revision,1);
 h.unblock();await h.retry();
 assert.equal(h.read().peerBase.revision,2);assert.deepEqual([...h.run('writes')],['7']);
 assert.match(h.run('backupMessage()'),/云端已备份/);
});
test('a saved badge must refer to this draft and confirmed revision',()=>{
 const h=app();assert.match(h.run('backupMessage()'),/云端已备份/);
 h.run("peerLatest={...peerBase,revision:2}");assert.doesNotMatch(h.run('backupMessage()'),/云端已备份/);
 h.run("peerLatest=peerBase;draft.id='count-other'");assert.doesNotMatch(h.run('backupMessage()'),/云端已备份/);
});

function timers(h){
 const tasks=new Map();let id=0;
 h.ctx.setTimeout=(fn,delay)=>{tasks.set(++id,{fn,delay});return id;};
 h.ctx.clearTimeout=k=>tasks.delete(k);
 return async delay=>{
  assert.equal(tasks.size,1);
  const [key,job]=[...tasks][0];assert.equal(job.delay,delay);
  tasks.delete(key);await job.fn();
 };
}
test('failed saves retain bounded backoff and the next success resets the delay',async()=>{
 const h=app(),fire=timers(h);
 h.run("globalThis.accept=peerApi.save;peerApi.save=async()=>{throw Error('offline')}");
 h.type();await fire(1500);
 for(const delay of [5000,10000,20000,40000,60000]){
  await fire(delay);assert.equal(h.run('cloudPhase'),'failed');
 }
 h.run('peerApi.save=accept');await fire(60000);
 assert.equal(h.run('retryDelay'),5000);assert.equal(h.run('cloudPending'),false);
 assert.deepEqual([...h.run('writes')],['7']);
});
test('later edits are still queued at the normal delay after a successful save',async()=>{
 const h=app(),fire=timers(h);
 h.run(`globalThis.accept=peerApi.save;peerApi.save=async(base,sent)=>{
  Core().edit(draft,'kr:8','quantity','6');persistLocal();peerApi.save=accept;
  return accept(base,sent);
 }`);
 h.type();await fire(1500);assert.equal(h.run('cloudPending'),true);
 await fire(1500);assert.equal(h.run('cloudPending'),false);
 assert.equal(h.read().peerBase.draft.items['kr:8'].quantity,'6');
});

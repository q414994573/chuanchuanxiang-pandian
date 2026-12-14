const test=require('node:test'),assert=require('node:assert/strict');
const {gate}=require('../ops/publish/gate.cjs'),{target}=require('../ops/publish/pages.cjs');
test('no release when main is empty, broken or has no usable login',async()=>{
 let calls=0;
 for(const rows of [[],[{}]])await assert.rejects(gate(rows,()=>calls++,async()=>['empty 200']));
 assert.equal(calls,0);
 await assert.rejects(gate([{}],async()=>{throw Error('red screen')},async()=>[]));
 await gate([{}],()=>calls++,async()=>[]);
 assert.equal(calls,1);
});
test('only recover own failed production deployment, never another release',()=>{
 const old=crypto.randomUUID(),id=crypto.randomUUID(),sha='a'.repeat(40);
 const info={name:'ccx-standby-414994573',production_branch:'main',canonical_deployment:{id,environment:'production',deployment_trigger:{metadata:{commit_hash:sha}}}};
 assert.equal(target(info,sha,old),id);
 assert.throws(()=>target(info,sha,id));
 assert.throws(()=>target(info,'b'.repeat(40),old));
 assert.throws(()=>target(info,sha,'bad'));
 assert.throws(()=>target({...info,name:'different'}));
 info.canonical_deployment.environment='preview';
 assert.throws(()=>target(info));
});
test('each site has its own retry and outcome even when the other one fails',async()=>{
 const {probeBoth}=require('../ops/publish/public-smoke.cjs');
 const {primary,standby}=require('../ops/publish/gate.cjs');
 let tries=0;
 const results=await probeBoth(async url=>{
  if(url===primary||!tries++)throw Error('offline');
 },async()=>{});
 assert.deepEqual(results,[{url:primary,attempt:2,ok:false,error:'offline'},{url:standby,attempt:2,ok:true}]);
});

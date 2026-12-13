'use strict';
// Full draft confirmation, with a fake server and no live order or device.
const {test}=require('node:test');
const {client}=require('./order-audit/fixture.cjs');
const assert=require('node:assert/strict');
for(const role of ['owner','editor'])for(const [scenario,q,base,out,prompt] of [
  ['increase','6',2000,1,1],['less','2',6000,1,1],['ordinary','2',3000,1,0],['no-data','6',null,1,0],
  ['deny','6',2000,0,1],['new-head','6',2000,0,1],['new-user','6',2000,0,1],['old','6',2000,1,0],
  ['different-unit','6',2000,1,0],['failure','6',2000,0,1],['manual','6',2000,1,1],['no-time','6',2000,0,1]])
 test('draft quantity review '+role+' '+scenario,async()=>{
 const {h}=client(role);Object.assign(h.ctx,{scenario,q,base});
 h.run(`order=null;amendment=null;draft=Core().create(source,'2026-12-14','count-test-1');draft.scope=['kr'];draft.seen={};draft.ackWrong={};
 for(const p of draft.catalog)if(Core().inScope(draft,p)){Core().edit(draft,p.id,'decision','skip');draft.seen[p.id]=true;}
 Core().edit(draft,'kr:7','quantity',q);draft.items['kr:7'].decision='order';screen='order';shopEpoch=sessionEpoch;
 clockAnchor={ms:Date.parse('2026-12-14T03:04Z'),slack:0,source:'server',tick:clockTick(),epoch:sessionEpoch};
 peerBase=peerLatest={revision:1,stage:'draft',localId:draft.id,orderId:draft.id,draft:C.clone(draft)};
 peerReceive=()=>{};
 globalThis.writes=0;globalThis.prompts=[];globalThis.reads=0;
 peerApi={amend(){},finalize:async(prev,d)=>{writes++;if(d.items['kr:7'].quantity!==q)throw Error('unexpected mutation');return {}}};
 const previousDate=scenario==='old'?'2026-12-12':'2026-12-13';
 api.references=async day=>{reads++;
  if(['failure','manual'].includes(scenario))throw Error('unavailable');
  return base===null?[]:[{id:'realistic-sample',date:previousDate,orderStage:'finalized',snapshot:JSON.stringify({...draft,date:previousDate}),quantities:{'kr:7':base},units:{'kr:7':scenario==='different-unit'?'个':draft.items['kr:7'].unit}}]};
 sheetRequest=async spec=>{prompts.push(spec.title);
  if(scenario==='new-head')peerLatest.revision++;
  if(scenario==='new-user')sessionEpoch++;
  if(scenario==='no-time')clockAnchor=null;
  return !['deny','failure'].includes(scenario)};
 `);
 assert.equal(h.run('shopLive()'),true);
 try{await h.run('peerFinalize()');}catch(e){if(scenario!=='no-time'||!e.message.includes('韩国日期'))throw e;}
 assert.equal(h.run('reads'),1,scenario+' reads');assert.equal(h.run('writes'),out,scenario+' writes');assert.equal(h.run('prompts.length'),prompt,scenario+' prompts');
 if(prompt)assert.equal(h.run('prompts[0]'),['failure','manual'].includes(scenario)?'历史参考暂不可用':'请核对数量');
});

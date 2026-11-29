'use strict';
const {readFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const requireFromTests=createRequire(require.resolve('../redesign-interactions.test.cjs'));
const Core=require('../../count-core.js'),source=require('../../current-order.json');
const existing=readFileSync(require.resolve('../redesign-interactions.test.cjs'),'utf8');
const start=existing.indexOf('function harness('),end=existing.indexOf("test('production mode");
if(start<0||end<start)throw Error('Application fixture unavailable');
const makeHarness=Function('require','Core','source',"const fs=require('node:fs'),vm=require('node:vm');"+existing.slice(start,end)+";return harness;")(requireFromTests,Core,source);
function client(role='owner'){
 const h=makeHarness(true),journal=new Map(),copies=[];
 h.ctx.sessionStorage={
  getItem:key=>journal.get(key)??null,
  setItem:(key,value)=>journal.set(key,value),
  removeItem:key=>journal.delete(key)
 };
 h.ctx.crypto=require('node:crypto').webcrypto;
 h.ctx.navigator={onLine:true,clipboard:{writeText:async text=>{copies.push(text);}}};
 h.ctx.role=role;
 h.run(`buildSample('boss');sample=false;user={uid:role};member={role,name:role};
  order.orderStage='finalized';order.id='count-sequence-audit';order.mutationId='initial-order';
  order.quantities['cn:9']=2000;orderBase=C.clone(order);baseQty={...order.quantities};
  peerEnabled=true;peerViewing=true;peerApi={amend(){throw Error('No test backend attached')}};
  peerLatest=peerBase={stage:'finalized',orderId:order.id,localId:draft.id,revision:1,mutationId:order.mutationId,draft:C.clone(draft)};
  api={history:async()=>[]};loadAmendment(order);`);
 return {h,journal,copies};
}
module.exports={client,Core,source};

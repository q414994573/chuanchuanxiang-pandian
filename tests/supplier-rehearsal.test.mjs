import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../cloud/shared-count.js';
import {store} from '../cloud/store.js';
import Core from '../count-core.js';
// Use the store's agreed supplier grouping as an independent export oracle.
const drinks=new Set(['other:18','other:19','other:20','other:21','other:22']);
const supplierOf=p=>drinks.has(p.id)?'drinks':p.cat;
const supplierCounts={kr:55,cn:76,other:16,drinks:5};
const require=createRequire(import.meta.url),source=JSON.parse(readFileSync('current-order.json'));
const existing=readFileSync('tests/redesign-interactions.test.cjs','utf8');
const body=existing.slice(existing.indexOf('function harness('),existing.indexOf("test('production mode"));
const harness=Function('require','Core','source',`const fs=require('node:fs'),vm=require('node:vm');${body};return harness;`)(require,Core,source);
const env=await initializeTestEnvironment({projectId:'demo-ccx-supplier-rehearsal',firestore:{rules:readFileSync('firestore.rules','utf8'),...emulatorAddress}});
const reviewed=d=>{const r=structuredClone(d);r.status='reviewed';r.reviewedAt=new Date().toISOString();return r;};
try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{for(const [uid,role] of [['a','owner'],['b','editor']])await setDoc(doc(c.firestore(),'members',uid),{role,name:uid,active:true});});
 const dbA=env.authenticatedContext('a').firestore(),dbB=env.authenticatedContext('b').firestore();
 const a=sharedCountStore(dbA,'a','a',Core,source),b=sharedCountStore(dbB,'b','b',Core,source),orders=store(dbB,'b','orders','b');
 const initial=Core.create(source,'2026-10-25','count-sunday-rehearsal');initial.seen={};
 for(const p of initial.catalog){if(p.id==='cn:45')Core.edit(initial,p.id,'unit','봉');if(p.id==='other:11')Core.edit(initial,p.id,'unit','세트');Core.finish(initial,p.id,true);initial.seen[p.id]=true;}
 let head=await a.start(initial);const left=structuredClone(head.draft),right=structuredClone(head.draft),expected=new Map();
 for(const [i,p] of source.products.entries()){
  const d=i%2?right:left,q=(i+1)+'.125';Core.edit(d,p.id,'quantity',q);if(p.hasStock)Core.edit(d,p.id,'stock',i%3?'2.5':'0');Core.finish(d,p.id);expected.set(p.id,{qty:q,unit:p.id==='cn:45'?'봉':p.id==='other:11'?'세트':p.unit});
 }
 await Promise.all([a.save(head,left),b.save(head,right)]);head=await a.read();
 for(const [id,v] of expected)assert.equal(head.draft.items[id].quantity,v.qty,'concurrent input '+id);
 head=await b.finalize(head,reviewed(head.draft));
 const h=harness(true),copied=[];h.ctx.navigator={clipboard:{writeText:async text=>copied.push(text)}};h.ctx.orderApi=orders;
 async function checkExport(){
  h.ctx.loaded=await orders.read(head.orderId);h.ctx.confirmedHead=head;h.run(`peerLatest=confirmedHead;peerEnabled=true;member={role:'editor'};sample=false;acceptOrder(loaded);api=orderApi;query='不匹配任何商品';yellowOnly=true;`);
  assert.equal(Object.keys(h.ctx.loaded.quantities).length,152);
  for(const [cat,total] of Object.entries(supplierCounts)){
   const group=source.products.filter(p=>supplierOf(p)===cat);
   assert.equal(group.length,total);
   const lines=group.filter(p=>expected.has(p.id)).map(p=>{const v=expected.get(p.id);return p.name+' '+v.qty+v.unit;});
   await h.run(`supplierExport('${cat}')`);
   assert.equal(copied.at(-1),'10/25 천천향 주문\n'+(lines.length?lines.join('\n'):'这次不订'));
   assert.equal(copied.at(-1).includes('김치 '),cat==='kr'&&expected.has('kr:68'));
  }
 }
 await checkExport();
 for(const [id,unit] of [['kr:31','개'],['cn:21','包']])assert.equal(JSON.parse(h.ctx.loaded.snapshot).items[id].stockUnit,unit);
 console.log('PASS both accounts jointly fill all 152; server-confirmed order copies four separate supplier texts on first tap, including five drinks; new stock units survive persistence');
 // A preview must not survive once the new cloud state is loaded after a reopen.
 h.run(`supplierPreview('kr')`);const copiesBefore=copied.length;head=await a.reopen(head);
 h.ctx.reopened=await orders.read(head.orderId);h.run('acceptOrder(reopened)');
 await assert.rejects(h.run('deliverPrepared(false)'),/切换/);assert.equal(copied.length,copiesBefore);
 const changed=structuredClone(head.draft);
 for(const [i,p] of source.products.entries()){
  // Keep the add, cancel and quantity-change examples below independent of row positions.
  if(p.id==='cn:94'||(!['kr:7','cn:9'].includes(p.id)&&i%3===0)){Core.finish(changed,p.id,true);expected.delete(p.id);}
  else{const q=i%2?'0.001':'12.5';Core.edit(changed,p.id,'quantity',q);if(p.id==='cn:45')Core.edit(changed,p.id,'unit','박스');if(p.id==='other:11')Core.edit(changed,p.id,'unit','몸통만');Core.finish(changed,p.id);expected.set(p.id,{qty:q,unit:p.id==='cn:45'?'박스':p.id==='other:11'?'몸통만':p.unit});}
 }
 head=await a.save(head,changed);head=await a.finalize(head,reviewed(head.draft));await checkExport();
 for(const p of source.products)assert.equal(h.ctx.loaded.quantities[p.id],expected.has(p.id)?Math.round(Number(expected.get(p.id).qty)*1000):0);
 const currentEdit=(record,id,quantity,unit=record.draft.items[id].unit)=>{
  const item=record.draft.items[id];
  return {id,base:{amount:item.decision==='order'?Math.round(Number(item.quantity)*1000):0,unit:item.unit},quantity,unit};
 };
 const original=head;
 const add=currentEdit(original,'cn:94','7.125'),cancel=currentEdit(original,'kr:7',''),chicken=currentEdit(original,'cn:9','4.5');
 const fingerprint=JSON.stringify(original.draft.catalog);
 const mutation=crypto.randomUUID();
 head=await b.amend(original.orderId,[add,cancel,chicken],mutation);
 assert.equal(head.stage,'finalized');assert.equal(head.revision,original.revision+1);
 assert.equal((await b.amend(original.orderId,[add,cancel,chicken],mutation)).revision,head.revision);
 const confirmed=await orders.read(head.orderId);
 assert.equal(confirmed.mutationId,head.mutationId);assert.equal(confirmed.quantities['cn:94'],7125);
 assert.equal(confirmed.quantities['cn:9'],4500);assert.equal(confirmed.quantities['kr:7'],0);
 assert.equal(JSON.stringify(head.draft.catalog),fingerprint);
 for(const item of head.draft.catalog){assert.equal(head.draft.items[item.id].stock,original.draft.items[item.id].stock);}
 const concurrent=head;
 await Promise.all([a.amend(head.orderId,[currentEdit(concurrent,'cn:9','1')],crypto.randomUUID()),
  b.amend(head.orderId,[currentEdit(concurrent,'other:18','2')],crypto.randomUUID())]);
 head=await a.read();
 assert.equal(head.draft.items['cn:9'].quantity,'1');assert.equal(head.draft.items['other:18'].quantity,'2');
 await assert.rejects(b.amend(head.orderId,[currentEdit(concurrent,'cn:94','8'),currentEdit(concurrent,'cn:9','11')],crypto.randomUUID()),/核对/);
 assert.equal((await a.read()).draft.items['cn:94'].quantity,'7.125','all-or-nothing on a conflicting batch');
 await assert.rejects(a.amend(head.orderId,[currentEdit(head,'cn:9','1','错误单位')],crypto.randomUUID()),/单位/);
 head=await a.amend(head.orderId,[currentEdit(head,'cn:45','0.001','봉')],crypto.randomUUID());
 assert.equal((await orders.read(head.orderId)).units['cn:45'],'봉');
 console.log('PASS both roles amend finalized quantities in one audited revision, retry safely, preserve stock, merge disjoint edits and reject conflicting batches');
 const oldId=head.orderId;head=await b.newBlank(Core.create(source,'2026-10-26','count-next-rehearsal'),head);
 assert.ok(Object.values(head.draft.items).every(r=>r.quantity===''));assert.equal((await orders.read(oldId)).orderStage,'finalized');
 console.log('PASS refreshed remote reopen invalidates preview; cancellations, smallest decimals and alternate units survive re-finalize/export; new blank preserves finalized history');
}finally{await env.cleanup();}

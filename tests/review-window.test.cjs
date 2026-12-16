'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {client,Core,source}=require('./order-audit/fixture.cjs');
const C=require('../cloud/core.cjs'),Shared=require('../redesign-preview/shared-draft.cjs');
const ID='kr:4',active=()=>true;
function fixture(){
 const draft=Core.create(source,'2026-12-17','count-review-only');
 draft.scope=['kr'];draft.seen={};
 for(const p of draft.catalog)if(Core.inScope(draft,p)){Core.finish(draft,p.id,true);draft.seen[p.id]=true;}
 const head='sharedCounts/current';
 let raw={schema:'ccx-shared-1',orderId:draft.id,localId:draft.id,stage:'draft',revision:1,mutationId:'first-draft',date:draft.date,body:JSON.stringify(draft)};
 let tick=0,wall=1800000000000,reads=0,writes=0;
 const docs=new Map(),session=new Map();
 const snap=ref=>{reads++;const data=ref===head?raw:docs.get(ref);return {exists:()=>!!data,data:()=>structuredClone(data)};};
 const ctx=vm.createContext({C,Shared,source,Core,sessionStorage:{getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},crypto:require('node:crypto').webcrypto,performance:{now:()=>tick},
  doc:(...p)=>p.filter(x=>typeof x==='string').join('/'),collection:()=>'',serverTimestamp:()=>wall,
  getDocFromServer:async ref=>snap(ref),
  runTransaction:async(db,fn)=>fn({get:async ref=>snap(ref),update(ref,data){assert.equal(ref,head);writes++;raw={...raw,...data};},set(ref,data){if(ref===head){raw=data;writes++;}else docs.set(ref,data);}})});
 vm.runInContext(fs.readFileSync(require.resolve('../cloud/shared-count.js'),'utf8').replace(/^import .*;\n/gm,'').replace('export function sharedCountStore','function sharedCountStore'),ctx);
 const phone=(name,clock=()=>wall)=>ctx.sharedCountStore({},name,name,Core,source,false,null,clock);
 const user=phone('大伟'),yu=phone('于姐'),boss=phone('老板娘');
 const base={...raw,draft};
 const edit=(d,n,id=ID)=>{let x=structuredClone(d);Core.edit(x,id,'quantity',n);return x;};
 const confirm=d=>{const x=structuredClone(d);for(const p of d.catalog)if(Core.inScope(d,p))Core.finish(x,p.id,x.items[p.id].decision==='skip');x.status='reviewed';return x;};
 const conflict=async()=>{await yu.save(base,edit(draft,'2'));return user.notifyReview(base,edit(draft,'1'),active);};
 return {user,yu,boss,base,edit,confirm,conflict,docs,phone,raw:()=>raw,totals:()=>[reads,writes],move:(ms,change=ms)=>{tick+=ms;wall+=change;}};
}
test('draft review never changes the other phone’s quantity, trace or audit history and blocks finalization inside its transaction',async()=>{
 const f=fixture(),receipt=await f.conflict(),head=await f.yu.read();
 assert.equal(receipt.revision,3);assert.equal(head.draft.items[ID].quantity,'2');
 assert.equal(Shared.trace.events(head.draft).length,1);
 assert.equal(Shared.trace.events(head.draft)[0].n,'于姐');
 assert.equal(Object.hasOwn(head.draft,'pendingReviews'),false);
 assert.deepEqual(Object.keys(JSON.parse(head.body).pendingReviews[0]),['key','at']);
 assert.equal(f.yu.pendingReview(head),90000);
 await assert.rejects(f.yu.finalize(head,f.confirm(head.draft)),/核对订货冲突/);
 assert.equal(f.docs.size,0);
 const before=f.totals();
 for(let n=0;n<10;n++)await f.user.notifyReview(f.base,f.edit(f.base.draft,'1'),active);
 assert.deepEqual(f.totals(),before);
 const edit=await f.boss.save(head,f.edit(head.draft,'8','kr:7'));
 assert.equal(f.boss.pendingReview(edit),90000);
 await f.user.clearReview(head.localId,active);
 const cleared=await f.yu.read();
 assert.equal(f.yu.pendingReview(cleared),0);
 assert.equal(cleared.draft.items['kr:7'].quantity,'8');
 assert.equal(cleared.draft.items[ID].quantity,'2');
 assert.equal(Shared.trace.events(cleared.draft).length,3);
 const result=await f.yu.finalize(cleared,f.confirm(cleared.draft));
 assert.equal(result.stage,'finalized');assert.equal(f.docs.size,2);
 assert.doesNotMatch(JSON.stringify([...f.docs]),/pendingReviews/);
});
for(const time of ['normal','stale phone','future phone'])test('abandoned review expires without any write or new read '+time,async()=>{
 const f=fixture();await f.conflict();const head=await f.yu.read(),before=f.totals();
 assert.equal(f.yu.pendingReview(head),90000);
 f.move(90001,time==='normal'?90001:time==='stale phone'?0:-200000);
 assert.equal(f.yu.pendingReview(head),0);assert.deepEqual(f.totals(),before);
 const final=await f.yu.finalize(head,f.confirm(head.draft));
 assert.equal(final.stage,'finalized');assert.doesNotMatch(final.body,/pendingReviews/);
 assert.doesNotMatch(JSON.stringify([...f.docs]),/pendingReviews/);
 const writes=f.totals()[1];await f.user.clearReview(head.localId,active);assert.equal(f.totals()[1],writes);
});
test('two simultaneous advisories clear independently and a real third-party edit survives',async()=>{
 const f=fixture();await f.conflict();f.move(10000);
 await f.boss.notifyReview(f.base,f.edit(f.base.draft,'3'),active);
 await f.user.clearReview(f.base.localId,active);
 assert.equal(f.user.pendingReview(await f.user.read()),90000);
 await f.boss.clearReview(f.base.localId,active);
 assert.equal(f.user.pendingReview(await f.user.read()),0);
});
for(const condition of ['inactive user','equal','untouched','unrelated','finalized','new draft'])test('skip marker when '+condition,async()=>{
 const f=fixture(),{base,edit,yu,user}=f;
 const head=await yu.save(base,edit(base.draft,'2'));
 if(condition==='finalized')await yu.finalize(head,f.confirm(head.draft));
 if(condition==='new draft')await yu.newBlank(Core.create(source,base.date,'count-after-review'),head);
 const before=f.totals()[1],local=condition==='untouched'?base.draft:edit(base.draft,condition==='equal'?'2':'1',condition==='unrelated'?'kr:7':ID);
 await user.notifyReview(base,local,()=>condition!=='inactive user');
 assert.equal(f.totals()[1],before);
});
for(const pick of ['1','2'])test('real review flow publishes once and releases on choice '+pick,async()=>{
 const f=fixture(),{h}=client();
 h.ctx.base=f.base;h.ctx.store=f.user;h.ctx.chosen=pick;
 h.run(`
  shopEpoch=sessionEpoch;peerApi=store;order=null;draft=C.clone(base.draft);peerBase=peerLatest=base;
  releaseLocked=false;cloudReady=true;cloudPhase='saved';screen='count';member.name='大伟';
  clockAnchor={ms:Date.parse('2026-12-17T07:00:00Z'),source:'phone',epoch:sessionEpoch,tick:clockTick(),wall:Date.now(),slack:0};
  sheetRequest=()=>chosen;
  Core().edit(draft,'kr:4','quantity','1');saveLocalEnvelope();
 `);
 h.ctx.head=await f.yu.save(f.base,f.edit(f.base.draft,'2'));
 h.run('peerReceive(head)');
 assert.equal(h.run('reviewPosting'),null,'never publish a review using an unchecked phone clock');
 assert.equal(f.raw().revision,2);
 await h.run("clockAnchor.source='server';announceChoiceReview();reviewPosting.task");
 assert.equal(f.raw().revision,3);
 const held=await f.yu.read();
 assert.equal(f.yu.pendingReview(held),90000);
 assert.match(h.run('keypadReview()'),/于姐 2/);
 await h.run('resolveCells()');
 await new Promise(resolve=>setImmediate(resolve));
 const end=await f.yu.read();
 assert.equal(f.yu.pendingReview(end),0);assert.equal(end.draft.items[ID].quantity,pick);
 assert.equal(h.run('cloudConflict'),false);
});

test('same-tab reload reclaims and releases the first marker without renewing it',async()=>{
 const f=fixture();await f.conflict();f.move(4000);
 const again=f.phone('大伟');
 await again.notifyReview(f.base,f.edit(f.base.draft,'1'),active);
 assert.equal(f.raw().revision,3);assert.equal(f.yu.pendingReview(await f.yu.read()),86000);
 await again.clearReview(f.base.localId,active);
 assert.equal(f.yu.pendingReview(await f.yu.read()),0);assert.equal(f.raw().revision,4);
});

for(const skew of [0,-300000,300000])test('a receiving phone protects the shared review before network time arrives, skew '+skew,async()=>{
 const f=fixture(),{h}=client();await f.conflict();
 h.ctx.anchor=1800000000000+skew;
 h.run(`shopEpoch=sessionEpoch;clockAnchor={ms:anchor-phoneClockMargin,source:'phone',epoch:sessionEpoch,tick:clockTick(),wall:Date.now(),slack:phoneClockMargin*2};`);
 const receiver=f.phone('收单人',h.run('reviewNow'));
 const head=await receiver.read();
 assert.equal(receiver.pendingReview(head),90000);
 await assert.rejects(receiver.finalize(head,f.confirm(head.draft)),/核对订货冲突/);
 f.move(8000);
 const changed=await receiver.save(head,f.edit(head.draft,'3','kr:7'));
 assert.equal(receiver.pendingReview(changed),82000);
 assert.equal(f.yu.pendingReview(await f.yu.read()),82000);
 h.run(`clockAnchor={ms:1800000091000,source:'server',epoch:sessionEpoch,tick:clockTick(),wall:Date.now(),slack:0};`);
 assert.equal(receiver.pendingReview(changed),0,'network clock supersedes the conservative server timestamp');
});

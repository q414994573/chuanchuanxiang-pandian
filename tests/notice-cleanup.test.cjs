'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),fs=require('node:fs'),vm=require('node:vm');
const {create,sweep,covered}=require('../redesign-preview/notice-cleanup.cjs');
const next=()=>new Promise(resolve=>setImmediate(resolve));
const day='2026-12-15',scope='https://shop.invalid/ordering/';
const now=Date.parse(day+'T21:30:00+09:00');
function sample(){
 const id='count-'+randomUUID(),uid='boss',closed=[],queries=[];
 const row=(revision,actor='a',orderStage='finalized')=>({
  id,mutationId:randomUUID(),date:day,revision,updatedBy:actor,updatedAt:now-540000+revision*5000,orderStage
 });
 const first=row(1),second=row(2,'b'),third=row(3);
 const old={...row(1),id:'count-1700000000000',updatedAt:now-570000};
 const head={orderId:id,stage:'finalized',revision:89,date:day,mutationId:second.mutationId,updatedAt:second.updatedAt};
 const tag=(o,amend=false)=>o.id+'/'+(amend?'amend-':'')+o.mutationId;
 const card=t=>({tag:t,data:{orderReceipt:{id:randomUUID(),order:true}},close(){closed.push(t);}});
 const [a,b,c,d]=[tag(first),tag(second,true),tag(third,true),tag(old)];
 const list=[a,b,c,d,'ccx-phone-test-'+randomUUID(),'ccx-local-display-test-1'].map(card);
 const registration={scope,getNotifications:async()=>list.slice()};
 const api={readRevision:async(i,m)=>{
  queries.push([i,m]);const r=[first,second,third,old].find(v=>v.id===i&&v.mutationId===m);
  if(!r)throw Error('missing');return {...r};
 }};
 const peer={read:async()=>({...head})};
 const state={uid,epoch:7,day,cutoff:day,until:now,since:0,generation:1,registration,scope,
  api,peer,head,order:second,versions:[second,first].map(({id,...r})=>r),shown:'v2'};
 const read=()=>state;
 return {a,b,c,d,card,list,first,second,third,old,closed,queries,state,read,registration,peer,api,head,tag};
}
test('two taps in one minute use exact saved versions, never the next or test cards',async()=>{
 const s=sample();await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.a,s.b,s.d]);
 assert.deepEqual(s.queries,[[s.old.id,s.old.mutationId]]);
});
test('reconfirmation without an amendment uses the normal tag even at revision 3',async()=>{
 const s=sample();s.state.versions[0].orderStage='pending';
 const order=s.state.order=s.third;s.state.versions.unshift(order);
 s.head.mutationId=order.mutationId;s.head.updatedAt=order.updatedAt;
 const label=s.tag(order);s.list.push(s.card(label));await sweep(s.read,'v2');
 assert.deepEqual(s.closed,[s.a,s.d,label]);
});
for(const stage of ['draft','finalized'])test('new '+stage+' supersedes the old order even on the same date',async()=>{
 const s=sample();s.head.stage=stage;
 await sweep(s.read,'');assert.deepEqual(s.closed,[s.d]);
});
test('no mistaken expiry at midnight, or one second before 03:00 KST; cutoff still works when viewing another page',async()=>{
 for(const before of [true,false]){
  const s=sample();s.state.day='2026-12-16';s.state.cutoff=before?day:s.state.day;
  s.state.until=Date.parse('2026-12-16T03:00:00+09:00')-(before?1000:0);
  await sweep(s.read,'');assert.deepEqual(s.closed,before?[s.d]:[s.a,s.b,s.d]);
 }
});
test('an expired reopened order is removed only with real revision evidence',async()=>{
 const s=sample();s.head.stage='draft';s.state.cutoff=s.state.day='2026-12-16';
 s.state.until=now+86400000;s.head.updatedAt=now-520000;
 s.api.readRevision=async(i,m)=>m===s.first.mutationId?s.first:null;
 await sweep(s.read,'');assert.deepEqual(s.closed,[s.a]);
});
for(const issue of ['gap','pending','different mutation','foreign id','bad date','duplicate','missing history','unknown revision','order stage','wrong head']){
 test('history is not proof / '+issue,async()=>{
  const s=sample(),p=s.state,[b,a]=p.versions;
  if(issue==='gap')p.versions.pop();
  if(issue==='pending')b.orderStage='pending';
  if(issue==='different mutation')b.mutationId=randomUUID();
  if(issue==='foreign id')a.id=s.old.id;
  if(issue==='bad date')a.date='2026-12-14';
  if(issue==='duplicate')a.mutationId=b.mutationId;
  if(issue==='missing history')p.versions=null;
  if(issue==='unknown revision')b.revision=15;
  if(issue==='order stage')p.order.orderStage='pending';
  if(issue==='wrong head')p.head.stage='draft';
  assert.equal(covered(p.order,p.versions,p.head),null);
  await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.d]);
 });
}
for(const prop of ['epoch','generation','uid','registration','peer','scope','head','shown','versions','order','since','cutoff','unloaded']){
 test('ignore late list / '+prop,async()=>{
  const s=sample(),p=s.state,wait=Promise.withResolvers();s.list.length=2;
  s.registration.getNotifications=()=>wait.promise;
  let active=true;const work=sweep(()=>active?p:null,'v2');
  if(prop==='unloaded')active=false;
  else if(prop==='scope')p.registration.scope='https://other.invalid/';
  else if(prop==='head')p.head={...p.head,revision:90};
  else if(prop==='versions')p.versions=p.versions.slice();
  else if(prop==='order')p.order={...p.order};
  else if(prop==='registration'||prop==='peer')p[prop]={...p[prop]};
  else p[prop]='changed';
  wait.resolve(s.list);await work;assert.deepEqual(s.closed,[]);
 });
}
test('new order alert arrives during cloud verification, neither old nor new active version is silently consumed',async()=>{
 const s=sample();s.peer.read=async()=>({...s.head,orderId:s.old.id,revision:90});
 await sweep(s.read,'v2');assert.deepEqual(s.closed,[]);
});
test('a late changing tag, changed receipt and a replaced list cannot close a new notification',async()=>{
 const s=sample();s.peer.read=async()=>{
  s.list[0].tag=s.c;s.list[1].data.orderReceipt.id=randomUUID();
  s.list.push(s.card(s.a));return s.head;
 };
 await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.d]);
});
test('order revision read pending across sign-out is discarded',async()=>{
 const s=sample();s.api.readRevision=async()=>{s.state.epoch++;return s.old;};
 await sweep(s.read,'');assert.deepEqual(s.closed,[]);
});
test('no order cards means zero extra reads, foreign scopes and test receipts never qualify',async()=>{
 const s=sample();let reads=0;s.peer.read=async()=>{reads++;return s.head;};
 s.list.splice(0,4,{tag:s.a,close(){throw Error('no receipt');}},
  {...s.card(s.b),data:{ccxTest:{id:randomUUID()}}},s.card('test-'+s.a),s.card(s.a+'/'),s.card('count-garbage/'+randomUUID()));
 await sweep(s.read,'v2');s.list.push(s.card(s.a));s.registration.scope+='nested/';
 await sweep(s.read,'v2');assert.equal(reads,0);assert.deepEqual(s.closed,[]);
});
test('after re-enrollment only revisions strictly after the new ownership boundary are eligible',async()=>{
 const s=sample();s.state.since=s.first.updatedAt;await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.b]);
});
test('an event sent by this account and a later-dated record are not its alerts',async()=>{
 const s=sample();s.state.versions[0].updatedBy=s.state.uid;s.old.date='2026-12-17';
 await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.a]);
});
test('failed closes, including rejected promises, are isolated',async()=>{
 const s=sample();s.list[0].close=()=>{throw Error('refused');};
 s.list[1].close=async()=>{throw Error('expired');};
 await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.d]);
});
function schedule(s){
 const timers=new Map();let id=0;
 const ctl=create({identity:()=>s.state.shown,state:s.read,delay(fn,ms){timers.set(++id,{fn,ms});return id;},cancel:i=>timers.delete(i)});
 async function fire(ms){
  const job=[...timers].find(([,j])=>j.ms===ms);
  assert.ok(job,'missing timer '+ms);timers.delete(job[0]);job[1].fn();await next();
 }
 return {ctl,fire,timers};
}
function oldTray(){
 const s=sample(),before=now-8*3600000;
 s.first.updatedAt=s.state.versions[1].updatedAt=before+2000;
 s.second.updatedAt=s.state.versions[0].updatedAt=s.head.updatedAt=before+9200;
 s.state.sinceNow=now;s.state.until=now+2400;
 // OS delivery timestamps are intentionally unrelated to the saved time.
 s.list[0].timestamp=now;s.list[1].timestamp=now-86400000;
 s.registration.getNotifications=async()=>s.list.filter(c=>!s.closed.includes(c.tag));
 return s;
}
test('foreground cleanup schedules separate deadlines without navigating to the order',async()=>{
 const s=oldTray(),{ctl,fire,timers}=schedule(s);s.list.splice(3,1);
 let reads=0;s.peer.read=async()=>{reads++;return s.head;};
 ctl.signal('sync');await fire(200);
 assert.equal(reads,0);assert.deepEqual(s.closed,[]);
 assert.equal([...timers.values()].filter(t=>t.ms===2000).length,1);
 // The clock is uncertain by 2.4 seconds. The safe lower bound must pass.
 s.state.sinceNow=now+1999;await fire(2000);await fire(0);
 assert.deepEqual(s.closed,[]);assert.equal(reads,0);
 s.state.sinceNow=now+2000;await fire(1);await fire(0);
 assert.deepEqual(s.closed,[s.a]);assert.equal(reads,1);
 s.state.sinceNow=s.state.until=now+9200;await fire(7200);await fire(0);
 assert.deepEqual(s.closed,[s.a,s.b]);assert.equal(reads,2);
});
test('a suspended tab cancels its deadline and cleans only due notifications when resumed',async()=>{
 const s=oldTray(),{ctl,fire,timers}=schedule(s);s.list.splice(3,1);
 ctl.signal('sync');await fire(200);ctl.signal('stop');
 assert.equal(timers.size,0);assert.deepEqual(s.closed,[]);
 s.state.sinceNow=s.state.until=now+6000;
 ctl.signal('clock');await fire(200);assert.deepEqual(s.closed,[s.a]);
});
test('older cards without stored expiry or loaded order history use the authenticated revision',async()=>{
 const s=oldTray();s.list.length=2;s.state.versions=[];s.state.sinceNow=now+2000;
 await sweep(s.read,'');assert.deepEqual(s.closed,[s.a]);
 assert.deepEqual(s.queries,[[s.first.id,s.first.mutationId],[s.second.id,s.second.mutationId]]);
});
for(const issue of ['author','re-enrolled','untrusted clock','replaced registration','changed view','newer head','different recipient']){
 test('message deadline protects other accounts and active revisions / '+issue,async()=>{
  const s=oldTray();s.list.length=1;s.state.sinceNow=now+2000;
  if(issue==='author')s.state.versions[1].updatedBy=s.state.uid;
  if(issue==='re-enrolled')s.state.since=s.first.updatedAt;
  if(issue==='untrusted clock')s.state.until=now+1999;
  s.peer.read=async()=>{
   if(issue==='replaced registration')s.state.registration={...s.registration};
   if(issue==='changed view')s.state.versions=s.state.versions.slice();
   if(issue==='newer head')return {...s.head,revision:90};
   if(issue==='different recipient')s.state.uid='another';
   return s.head;
  };
  await sweep(s.read,'');assert.deepEqual(s.closed,[]);
 });
}
test('WebKit can ignore the first close, one delayed rescan is bounded and excludes a later change',async()=>{
 const s=sample(),{ctl,fire,timers}=schedule(s);let calls=0;
 s.list.length=2;s.list[0].close=()=>{if(++calls===2)s.closed.push(s.a);};
 s.registration.getNotifications=async()=>s.list.filter(c=>!s.closed.includes(c.tag));
 ctl.signal('enter');await fire(200);await fire(750);assert.deepEqual(s.closed,[s.b]);
 s.list.push(s.card(s.c));await fire(36000);await fire(0);await fire(750);
 assert.deepEqual(s.closed,[s.b,s.a]);assert.equal(timers.size,0);
});
test('closing the page during presentation cancels both reads and delayed cleanup',async()=>{
 const s=sample(),{ctl,fire,timers}=schedule(s);ctl.signal('enter');await fire(200);
 ctl.signal('stop');await fire(750);assert.deepEqual(s.closed,[]);assert.equal(timers.size,0);
});
for(const mode of ['unsupported','enumeration error','network error','empty list','not visible']){
 test('best effort cleanup / '+mode,async()=>{
  const s=sample();
  if(mode==='unsupported')delete s.registration.getNotifications;
  if(mode==='enumeration error')s.registration.getNotifications=async()=>{throw Error('browser');};
  if(mode==='network error')s.peer.read=async()=>{throw Error('offline');};
  if(mode==='empty list')s.registration.getNotifications=async()=>[];
  if(mode==='not visible')s.read=()=>null;
  const {ctl,fire,timers}=schedule(s);ctl.signal('enter');await fire(200);
  if(timers.size>1)await fire(750);
  assert.deepEqual(s.closed,[]);
 });
}
test('real worker still displays, reports and deduplicates before and after a page removes a card',async()=>{
 const s=sample(),handlers={},cache=new Map(),events=[],notices=[],stages=[];
 const registration={scope,showNotification:async(title,opts)=>{
  events.push(opts.tag);notices.push({...opts,close(){s.closed.push(opts.tag);}});
 },getNotifications:async({tag}={})=>notices.filter(n=>!s.closed.includes(n.tag)&&(!tag||tag===n.tag))};
 const self={registration,addEventListener:(type,cb)=>handlers[type]=cb};
 vm.runInNewContext(fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8'),{
  self,URL,AbortSignal,Response,caches:{open:async()=>({match:async key=>cache.get(key)?.clone(),put:async(k,v)=>cache.set(k,v)})},
  fetch:async(_url,opts)=>{stages.push(JSON.parse(opts.body).stage);return new Response(null,{status:204});}
 });
 function push(tag){
  let work;
  handlers.push({data:{json:()=>({title:'模拟订单',tag,orderReceipt:{id:randomUUID(),token:randomUUID()}})},waitUntil:p=>work=p});
  return work;
 }
 await Promise.all([push(s.a),push(s.b)]);s.state.registration=registration;
 await sweep(s.read,'v2');assert.deepEqual(s.closed,[s.a,s.b]);
 await Promise.all([push(s.a),push(s.b),push(s.c)]);
 assert.deepEqual(events,[s.a,s.b,s.c]);assert.deepEqual((await registration.getNotifications()).map(n=>n.tag),[s.c]);
 assert.equal(stages.filter(k=>k==='displayed').length,3);
 assert.equal(stages.filter(k=>k==='duplicate').length,2);
 assert.equal(stages.filter(k=>k==='received').length,5);
 assert.equal(stages.includes('seen'),false);
});

test('a late delivery during the delayed scan still gets a single bounded retry',async()=>{
 const s=sample(),{ctl,fire,timers}=schedule(s);s.list.length=0;
 ctl.signal('enter');await fire(200);await fire(750);
 let calls=0;s.list.push({...s.card(s.a),close(){if(++calls===2)s.closed.push(s.a);}});
 await fire(36000);await fire(0);await fire(750);
 assert.equal(calls,1);assert.deepEqual(s.closed,[]);
 await fire(36000);await fire(0);await fire(750);
 assert.deepEqual(s.closed,[s.a]);assert.equal(timers.size,0);
});
test('a changed day, registration or in-place head update stops pending cleanup',async()=>{
 for(const change of [p=>p.head.revision++,p=>p.day='2026-12-16',p=>p.api={...p.api}]){
  const s=sample();s.registration.getNotifications=async()=>{change(s.state);return s.list;};
  await sweep(s.read,'v2');assert.deepEqual(s.closed,[]);
 }
});
test('a long order check decodes the snapshot once and still catches every dirty field',()=>{
 const src=fs.readFileSync(require.resolve('../redesign-preview/preview.js'),'utf8');
 const rows=Array.from({length:149},(_,n)=>({id:'p'+n})),items={};
 for(const {id} of rows)items[id]={stockUnit:'kg'};
 const order={quantities:{},units:{},stockUnits:{},snapshot:JSON.stringify({items})};let n=0;
 const ctx={order,catalog:()=>rows,sample:false,baseQty:{},baseUnits:{},stockBase:{},stocks:{},
  stockBaseUnits:{p9:'kg'},JSON:{parse(t){n++;return JSON.parse(t);}}};
 const dirty=vm.runInNewContext(src.slice(src.indexOf('function dirtyCount(){'),src.indexOf('let phonePushUrl='))+';dirtyCount',ctx);
 assert.equal(dirty(),0);assert.equal(n,1);
 order.stockUnits.p9='g';order.quantities.p8=1;ctx.baseUnits.p7='kg';ctx.stocks.p6=5;
 assert.equal(dirty(),4);assert.equal(n,2);
});

test('one short rescan after an ignored close, separate WebKit grace period, no new version swallowed',async()=>{
 const s=sample(),{ctl,fire,timers}=schedule(s);let calls=0;
 s.list.length=1;s.list[0].close=()=>{if(++calls===2)s.closed.push(s.a);};
 s.registration.getNotifications=async()=>s.list.filter(c=>!s.closed.includes(c.tag));
 ctl.signal('enter');await fire(200);await fire(750);assert.deepEqual(s.closed,[]);
 s.list.push(s.card(s.c));await fire(4000);await fire(0);await fire(750);
 assert.deepEqual(s.closed,[s.a]);await fire(36000);await fire(0);await fire(750);
 assert.equal(calls,2);assert.equal(timers.size,0);
});
test('short rescan cannot consume a foreground listener update, even during enumeration',async()=>{
 const s=sample(),{ctl,fire}=schedule(s);s.list.length=1;
 s.registration.getNotifications=async()=>[];
 ctl.signal('enter');await fire(200);await fire(750);
 s.registration.getNotifications=async()=>{ctl.signal('stop');return s.list;};
 await fire(4000);await fire(0);await fire(750);assert.deepEqual(s.closed,[]);
});

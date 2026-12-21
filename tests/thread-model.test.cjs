'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const Thread=require('../redesign-preview/thread-model.cjs');
const Core=require('../count-core.js');
const Cloud=require('../cloud/core.cjs');
const source=require('../current-order.json');
const base=Date.parse('2026-12-20T20:37:00+09:00'),hour=3600000;
const people={wei:'大伟',yu:'于姐',boss:'老板娘'};
const orderId='count-thread-store-demo',date='2026-12-20';
const wet='kr:67',pumpkin='cn:73',enoki='kr:49',cheese='cn:71',soda='other:18';
// Use the same reviewed catalogue, thousandths and snapshot as the cloud client.
// History rows carry no order id; only the top-level order has the document id.
function revision(number,amounts,who='wei',options={}){
 const catalog=options.catalog||source;
 const d=Core.create(catalog,date,orderId);
 d.scope=options.scope||['kr','cn','other','drinks'];
 for(const p of d.catalog){
  if(!Core.inScope(d,p))continue;
  if(p.id==='cn:45')Core.edit(d,p.id,'unit',options.unit||'봉');
  if(p.id==='other:11')Core.edit(d,p.id,'unit','세트');
  const n=amounts[p.id];
  if(n)Core.edit(d,p.id,'quantity',String(n));
  Core.finish(d,p.id,!n);
 }
 d.status='reviewed';
 return {...Cloud.submission(d,Core,source),orderStage:options.stage||'finalized',revision:number,
  updatedBy:who,updatedByName:people[who],updatedAt:{seconds:(base+(number-1)*60000)/1000,nanoseconds:0},
  mutationId:'thread-change-'+number};
}
function build(history){
 const versions=history.slice().reverse();
 return Thread.build({...versions[0],id:orderId},versions);
}
// Match the notification worker's Firestore field mask. The scanner does
// not load a full snapshot and therefore cannot infer a scope-only change.
function wireRows(history){
 return history.map(({date,revision,orderStage,updatedBy,updatedByName,updatedAt,mutationId,quantities,units})=>({
  date,revision:String(revision),orderStage,updatedBy,updatedByName,mutationId,units,
  quantities:Object.keys(units).sort().map(id=>quantities[id]).join(','),
  updatedAt:new Date(updatedAt.seconds*1000).toISOString()
 }));
}
function steps(){
 const one={[wet]:1,[cheese]:8,[soda]:2},two={...one,[pumpkin]:2},three={...two,[wet]:0},four={...three,[enoki]:1,[cheese]:5};
 return [revision(1,one),revision(2,two),revision(3,three),revision(4,four),
  revision(5,{...four,[cheese]:3},'yu'),revision(6,{...four,[cheese]:6},'boss')];
}
const rows=steps(),model=build(rows);
const [first,add,cancel,pair,byYu,byBoss]=model.messages;
function storage(){
 const data=new Map();
 return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
}
function client(opts={}){
 const sent=[],state={now:base+hour,updates:0};
 const ledger=Thread.ledger({uid:'yu',id:orderId,key:'test',storage:storage(),now:()=>state.now,
  post:async id=>sent.push(id),changed:()=>state.updates++,...opts});
 return {sent,state,...ledger};
}
const read=(msg,uid,ms=base+hour)=>({uid,name:people[uid],readAt:ms,mutationId:msg.id});
test('thread uses the three shop names and order-side revisions, counts drinks separately, and preserves old quantities',()=>{
 assert.deepEqual(new Set(Thread.members),new Set(Object.values(people)));
 assert.deepEqual(model.messages.map(m=>m.revision),[1,2,3,4,5,6]);
 assert.deepEqual(model.messages.map(m=>m.name),['大伟','大伟','大伟','大伟','于姐','老板娘']);
 assert.deepEqual(first.counts.map(c=>[c.cat,c.n]),[['kr',1],['cn',1],['other',0],['drinks',1]]);
 assert.equal(first.total,3);
 assert(first.first);assert.deepEqual(first.parts,['whole']);
 assert.equal(model.byId.get(add.id),add);
 assert.equal(cancel.at,base+120000);
 assert.deepEqual([add.edits[0].id,add.edits[0].previous,add.edits[0].next],[pumpkin,'不订','2봉']);
 assert.deepEqual([cancel.edits[0].sub,cancel.edits[0].previous,cancel.edits[0].next],['湿巾','1박스','不订']);
 assert.deepEqual(pair.parts,[enoki,cheese]);
 assert.deepEqual(pair.edits.map(c=>[c.cat,c.previous,c.next]),[['kr','不订','1박스'],['cn','8봉','5봉']]);
 assert.equal(model.order.quantities[cheese],6000);
 assert.equal(Thread.qty(1,'박스'),'0.001박스');
});
test('push scanner and chat agree on immutable IDs and senders across edits, no-op, reopening and refinalization',async()=>{
 const {messages}=await import('../notifications/scanner.mjs');
 const history=[...rows,
  {...rows.at(-1),revision:7,mutationId:'quiet-no-op'},
  revision(8,{[pumpkin]:2,[enoki]:1,[cheese]:6,[soda]:2},'yu',{stage:'pending'}),
  revision(9,{[pumpkin]:2,[enoki]:1,[cheese]:6,[soda]:2},'yu'),
  revision(10,{[pumpkin]:2,[enoki]:1,[cheese]:6,[soda]:2},'wei',{stage:'pending'}),
  revision(11,{[pumpkin]:2,[enoki]:1,[cheese]:5.125,[soda]:2},'wei')];
 const views=build(history).messages;
 const wire=wireRows(history);
 const events=messages(orderId,[...wire].reverse(),()=>assert.fail('unexpected invalid event'));
 assert.deepEqual(views.map(m=>m.revision),[1,2,3,4,5,6,9,11]);
 assert.deepEqual(events.map(e=>[e.id,e.actor,Date.parse(e.time)]),views.map(m=>[orderId+'/'+m.id,m.uid,m.at]));
 assert.equal(!!events[0].amended,false);
 assert(events[3].amended);
 assert(views[6].reopened);assert.deepEqual(views[6].parts,['whole']);
 assert(views[7].reopened);assert.equal(views[7].edits[0].next,'5.125봉');
});
test('a new confirmation describes product changes without crediting draft edits or denying a scope change',async()=>{
 const {messages}=await import('../notifications/scanner.mjs');
 const narrow=['kr','cn','other'],wide=[...narrow,'drinks'];
 for(const [before,after,amounts,unit,expected] of [
  [wide,wide,{},'박스',/莲藕粉耗子 单位 봉→박스（未订）/],
  [narrow,wide,{},'봉',/请查看最新订单/],
  [wide,narrow,{},'봉',/请查看最新订单/],
  [narrow,wide,{[soda]:2},'봉',/新增.+2/],
  [wide,wide,{[wet]:1},'박스',/2 项商品变化/]
 ]){
  const history=[revision(1,{},'wei',{scope:before}),revision(2,{},'boss',{scope:before,stage:'pending'}),
   revision(3,amounts,'yu',{scope:after,unit})];
  const views=build(history).messages;
  const events=messages(orderId,wireRows(history).reverse(),()=>assert.fail('valid reopen was deferred'));
  assert.deepEqual(events.map(e=>e.revision),[1,3]);
  assert.equal(!!views[1].scope,before!==after);
  assert.equal(events[1].actor,views[1].uid);assert(!events[1].amended);
  assert.match(events[1].title,/已重新定稿$/);
  assert.match(events[1].body,/^于姐重新定稿，/);
  assert.match(events[1].body,expected);
  assert.doesNotMatch(events[1].body,/改了|未变/);
 }
});
test('missing, damaged or duplicate revisions defer one scan without guessing a difference across the gap',async()=>{
 const {messages}=await import('../notifications/scanner.mjs');
 const [one,two,three,four]=wireRows(rows);
 const valid=messages(orderId,[one,two,three,four],()=>assert.fail('repaired history still deferred'));
 assert.deepEqual(valid.map(e=>e.revision),[1,2,3,4]);
 for(const broken of [
  [],[{...two,quantities:'bad'}],[{...two,units:{}}],[{...two,units:undefined,quantities:undefined}],
  [{...two,orderStage:'bad'}],[{...two,updatedAt:''}],[{...two,revision:'NaN'}],
  [two,{...two,mutationId:'duplicate',quantities:three.quantities}]
 ]){
  let deferred=0;
  const events=messages(orderId,[four,...broken,one,three],()=>deferred++);
  assert.equal(deferred,1);
  assert.deepEqual(events,[valid[0],valid[3]],'only the initial and independent consecutive edit can be trusted');
 }
 let deferred=0;
 const pending={...three,orderStage:'pending'};
 const next=messages(orderId,[one,pending,four],()=>deferred++);
 assert.equal(deferred,1);assert.deepEqual(next.map(e=>e.revision),[1,4]);
 assert.equal(next[1].body,'大伟重新定稿，请查看最新订单。');
});
test('legacy wet-wipe unit, unselected zero-quantity unit change and reopened scope stay distinguishable',()=>{
 const catalog=require('../catalog-v151-bag.json');
 const bag=build([revision(1,{[wet]:2},'wei',{catalog}),revision(2,{},'wei',{catalog})]);
 assert.equal(bag.messages[1].edits[0].previous,'2봉');
 const unit=build([revision(1,{}),revision(2,{},'wei',{unit:'박스'})]).messages[1];
 assert.deepEqual([unit.edits[0].action,unit.edits[0].previous,unit.edits[0].next],['改单位','봉','박스']);
 const expanded=build([revision(1,{[wet]:2},'wei',{scope:['kr']}),
  revision(2,{[wet]:2},'wei',{scope:['kr'],stage:'pending'}),
  revision(3,{[pumpkin]:2},'wei',{scope:['cn']})]);
 const m=expanded.messages[1];
 assert(m.reopened);assert.match(m.scope,/韩国食品/);assert.match(m.scope,/中国食品/);
 assert(m.parts.includes('scope'));
 assert.equal(m.edits.find(c=>c.id===wet).next,'移出本单范围');
 assert.equal(m.edits.find(c=>c.id===pumpkin).previous,'未覆盖');
 const v=client();for(const c of m.edits)assert.equal(v.see(m,c.id),false);
 assert(v.unread(m));assert(v.see(m,'scope'));
});
test('incomplete, mismatched or corrupt history fails closed instead of inventing a change',()=>{
 const latest={...rows.at(-1),id:orderId},versions=rows.slice().reverse();
 assert.equal(Thread.build(latest,versions.slice(0,-1)),null);
 assert.equal(Thread.build(latest,rows),null);
 assert.equal(Thread.build({...latest,orderStage:'pending'},versions),null);
 assert.equal(Thread.build({...latest,mutationId:'other-mutation'},versions),null);
 assert.equal(Thread.build({...latest,quantities:{...latest.quantities,[wet]:1000}},versions),null);
 for(const patch of [{mutationId:rows[0].mutationId},{id:'wrong-order'},{revision:4},{date:'2026-12-21'},
  {orderStage:'bogus'},{snapshot:'{'},{updatedBy:''},{quantities:{}},{quantities:{...rows[1].quantities,[wet]:-1}},
  {units:{...rows[1].units,[pumpkin]:''}}]){
  const bad=rows.map((r,i)=>i===1?{...r,...patch}:r);
  assert.equal(build(bad),null,'bad '+Object.keys(patch)[0]);
 }
});
test('cumulative display retains cancellation, restoration and all intermediate values',()=>{
 const sum=Thread.summary(model,model.messages.slice(1));
 assert.equal(sum.changes.length,4);
 const x=sum.changes.find(x=>x.id===cheese);
 assert.deepEqual(x.steps.map(s=>[s.m.revision,s.c.next]),[[4,'5봉'],[5,'3봉'],[6,'6봉']]);
 assert(x.multiple);assert(!x.restored);
 assert.equal(sum.changes.find(x=>x.id===wet).next,'不订');
 const restored=build([revision(1,{}),revision(2,{[pumpkin]:2}),revision(3,{})]);
 const item=Thread.summary(restored,restored.messages.slice(1)).changes[0];
 assert(item.restored);assert.equal(item.steps.length,2);
});
test('partial cross-category reads are per message, allow out-of-order views and require every distinct part',async()=>{
 const c=client();
 assert(!c.see(pair,'unknown'));
 assert(!c.see(pair,cheese));assert(!c.see(pair,cheese));assert(c.unread(pair));
 assert(!c.see(byYu,cheese));assert(!c.unread(byYu));
 assert(c.see(byBoss,cheese));assert(c.unread(pair));
 assert(c.see(add,pumpkin));assert(c.unread(cancel));
 assert(c.see(pair,enoki));assert(!c.unread(pair));assert(!c.see(pair,enoki));
 assert(c.unread(first));assert(c.see(first,'whole'));
 await turn();
 assert.deepEqual(c.sent,[byBoss.id,add.id,pair.id,first.id]);
 assert.deepEqual(model.messages.filter(c.unread),[cancel]);
});
test('each revision expires exactly eight hours from its own timestamp, including across midnight',async()=>{
 assert.equal(Thread.lifetime,8*hour);
 const reader=client(),sender=client({uid:'wei'});
 for(const m of [first,add,cancel,pair]){
  reader.state.now=sender.state.now=m.at+8*hour-1;
  assert(reader.unread(m));assert.equal(sender.peers(m).length,2);
  reader.state.now=sender.state.now=m.at+8*hour;
  assert(!reader.unread(m));assert(!reader.see(m,m.parts[0]));
  assert.equal(sender.peers(m).length,2,'only the reminder expires, not the sender’s history');
  assert.equal(sender.receipt(m).state,'incomplete');
  assert(reader.unread(model.messages.find(n=>n.at>m.at&&n.uid!=='yu')));
 }
 assert(!Thread.live({...first,at:null},base));assert(!Thread.live({...first,at:NaN},base));
 assert.equal(model.byId.get(first.id),first,'expiry keeps history');
 await turn();assert.deepEqual(reader.sent,[]);
});
test('receipt counts turn into a permanent read dot, isolated by revision and sender',()=>{
 const s=client({uid:'wei'}),yu=read(first,'yu'),boss=read(first,'boss',base+4*hour);
 assert.equal(s.receipt(first).missing,2);
 s.sync([yu,read(add,'boss')]);
 assert.deepEqual([s.receipt(first).state,s.receipt(first).missing],['unread',1]);
 s.sync([yu,read(add,'boss'),boss]);
 assert.deepEqual([s.receipt(first).state,s.receipt(first).missing],['read',0]);
 assert.equal(s.receipt(byYu),null);
 assert.equal(s.receipt({...first,name:'未登记'}),null);
 assert.equal(client().receipt(first),null);
 s.state.now=first.at+8*hour;
 assert.equal(s.receipt(first).state,'read');
 assert.equal(s.receipt(add).state,'unread');
 s.state.now+=24*hour;
 assert.equal(s.receipt(add).state,'incomplete');
 const reopened=client({uid:'wei',now:()=>s.state.now});
 reopened.sync([yu,boss,read(add,'boss')]);
 assert.deepEqual(reopened.receipt(first),s.receipt(first));
 assert.deepEqual(reopened.receipt(first).rows.map(p=>p.readAt),[yu.readAt,boss.readAt]);
 assert.deepEqual(reopened.sent,[]);
});
test('a missing receipt stops counting at exactly eight hours even if the panel is open',()=>{
 const s=client({uid:'wei'}),yu=read(first,'yu'),boss=read(first,'boss',base+7*hour);
 s.sync([yu]);
 s.state.now=first.at+8*hour-1;
 assert.equal(s.receipt(first).state,'unread');
 s.state.now++;
 assert.deepEqual(s.receipt(first),{state:'incomplete',missing:1,rows:[
  {name:'于姐',readAt:yu.readAt},{name:'老板娘',readAt:undefined}
 ]});
 s.sync([yu,boss]); // A server snapshot may arrive after the reminder expired.
 assert.equal(s.receipt(first).state,'read');
 assert.equal(s.receipt(add).missing,2);
 assert.deepEqual(s.sent,[]);
});
test('invalid timestamps, other authors and duplicate rows cannot complete a receipt',()=>{
 const s=client({uid:'wei'}),yu=read(first,'yu');
 for(const invalid of [null,0,-1,NaN,Infinity,1e20,'123']){
  s.sync([yu,yu,read(first,'boss',invalid),{...read(first,'wei'),name:'老板娘'},read(add,'boss')]);
  assert.equal(s.receipt(first).missing,1);
 }
 s.sync([read(first,'yu',base+2*hour),yu,{...yu,uid:'another',readAt:base+3*hour},read(first,'boss')]);
 assert.equal(s.receipt(first).rows[0].readAt,yu.readAt);
 s.sync([yu,read(first,'yu',base+2*hour)]);
 assert.equal(s.receipt(first).rows[0].readAt,yu.readAt);
});
test('only the sender can inspect peer counts, based on distinct member receipts for this exact mutation',()=>{
 const sender=client({uid:'wei'}),reader=client();
 const received=read(pair,'yu');
 sender.sync([received,received,read(add,'boss'),read(pair,'wei'),{...read(pair,'boss'),readAt:NaN},
  {...read(pair,'wei'),name:'老板娘'},{...read(pair,'outsider'),name:'其他人'}]);
 assert.deepEqual(sender.peers(pair).filter(p=>!p.readAt).map(p=>p.name),['老板娘']);
 assert.equal(sender.peers(pair).find(p=>p.name==='于姐').readAt,received.readAt);
 assert.deepEqual(reader.peers(pair),[]);
 assert.deepEqual(sender.peers({...pair,name:'未登记'}),[]);
 assert.deepEqual(sender.peers(byYu),[]);
 sender.sync([received,read(pair,'boss')]);assert(sender.peers(pair).every(p=>p.readAt));
 reader.sync([received,read(add,'boss')]);assert(!reader.unread(pair));assert(reader.unread(add));
});
test('network interruption persists only complete reads, retries once per flight, and restores only the same order and viewer',async()=>{
 const disk=storage(),calls=[];
 let reject;
 const c=client({storage:disk,post:id=>{calls.push(id);return new Promise((_,fail)=>{reject=fail;});}});
 assert(!c.see(pair,cheese));assert(c.see(cancel,wet));c.retry(model);c.retry(model);await turn();
 assert.deepEqual(calls,[cancel.id]);reject(Error('offline'));await turn();
 assert(!c.unread(cancel));
 for(const opts of [{uid:'boss'},{id:'other-order'},{key:'another-site'}]){
  const other=client({storage:disk,...opts});other.retry(model);await turn();
  assert.deepEqual(other.sent,[]);assert(other.unread(cancel));
 }
 const restored=client({storage:disk});
 assert(!restored.unread(cancel));assert(restored.unread(pair));
 restored.retry(model);restored.retry(model);await turn();assert.deepEqual(restored.sent,[cancel.id]);
 restored.retry(model);await turn();assert.deepEqual(restored.sent,[cancel.id]);
 const fresh=client({storage:disk});fresh.retry(model);await turn();
 assert.deepEqual(fresh.sent,[]);fresh.sync([read(cancel,'yu')]);assert(!fresh.unread(cancel));
});
test('a receipt from another phone stops retries, and an expired offline read never posts after reconnect',async()=>{
 const disk=storage(),c=client({storage:disk,post:async()=>{throw Error('offline');}});
 assert(c.see(add,pumpkin));assert(c.see(cancel,wet));await turn();
 const retry=client({storage:disk});
 retry.sync([read(cancel,'yu')]);retry.state.now=add.at+8*hour;retry.retry(model);await turn();
 assert.deepEqual(retry.sent,[]);
 const restored=client({storage:disk});restored.retry(model);await turn();assert.deepEqual(restored.sent,[]);
});
test('unavailable local storage does not block a valid read or produce a duplicate write',async()=>{
 const deny=()=>{throw Error('quota');};
 const c=client({storage:{getItem:deny,setItem:deny}});
 assert(c.see(first,'whole'));await turn();assert(!c.unread(first));assert(!c.see(first,'whole'));
 c.retry(model);await turn();assert.deepEqual(c.sent,[first.id]);
});
test('unit-only edits at zero show the actual current unit in summary and detail',()=>{
 const id='cn:45',cats=new Set(['cn']);
 const changed=revision(2,{},'yu',{unit:'박스'});
 const pair=build([revision(1,{}),changed]);
 const item=Thread.summary(pair,pair.messages.slice(1)).changes[0];
 assert.equal(item.previous,'봉');assert.equal(item.next,'박스');
 assert.equal(Thread.summaryValue(pair.order,item,cats),item.next);
 assert.equal(Thread.summaryValue(pair.order,item,new Set()),'已移出本单');
 for(const [amount,unit,expected] of [[0,'봉','봉'],[3,'박스','3박스']]){
  const latest=build([revision(1,{}),changed,revision(3,{[id]:amount},'boss',{unit})]);
  for(const selected of [latest.messages.slice(1,2),latest.messages.slice(1)]){
   const change=Thread.summary(latest,selected).changes[0];
   assert.equal(Thread.summaryValue(latest.order,change,cats),expected);
  }
 }
 const cancelled=build([revision(1,{[id]:1}),changed]);
 const cancellation=Thread.summary(cancelled,cancelled.messages.slice(1)).changes[0];
 assert.equal(Thread.summaryValue(cancelled.order,cancellation,cats),'不订');
});

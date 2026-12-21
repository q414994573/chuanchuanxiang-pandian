'use strict';
// Phone APIs, pages and transport are in-memory fixtures. Run the actual opt-in,
// push receiver and notice navigation together; no requests leave this process.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const {profiles}=require('./store-devices.cjs');
const script=name=>new vm.Script(readFileSync(require.resolve('../ordering/'+name+'.js'),'utf8'),{filename:name+'.js'});
const settings=script('phone-push'),receiver=script('phone-service'),navigation=script('notice-navigation');
const scope='https://shop.invalid/ordering/',service='https://push.invalid';
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function device(profile){
 const android=profile.id==='boss',uid=profile.id;
 const provider=android?'https://fcm.googleapis.com/fcm/send/':'https://web.push.apple.com/';
 const cards=[],listed=[],receipts=[],calls=[],storage=new Map(),cache=new Map();
 const state={sub:null,permission:'default',grants:0,subscriptions:0,settingsOnline:true,ordersOnline:true};
 const Notification={
  get permission(){return state.permission;},
  async requestPermission(){state.grants++;return state.permission='granted';}
 };
 const registration={
  scope,
  pushManager:{
   async getSubscription(){return state.sub;},
   async subscribe(options){
    const endpoint=provider+uid+'-'+(++state.subscriptions);
    return state.sub={endpoint,options,
     toJSON:()=>({endpoint,keys:{auth:'test',p256dh:'test'}}),
     async unsubscribe(){state.sub=null;return true;}};
   }
  },
  async showNotification(title,options){
   if(state.permission!=='granted')throw Error('display blocked');
   const card={title,...structuredClone(options),close(){this.closed=true;}};
   cards.push(card);
  },
  async getNotifications({tag}={}){
   listed.push(tag);
   return cards.filter(n=>!n.closed&&(!tag||n.tag===tag));
  }
 };
 function loadSettings(){
  let Panel;
  const window={Notification,PushManager:class{}};
  class Element{
   setAttribute(){}
   replaceChildren(){this.children=[];}
   append(...nodes){(this.children??=[]).push(...nodes);}
  }
  const navigator={userAgent:profile.userAgent,standalone:!android,serviceWorker:{
   register:async()=>registration,ready:Promise.resolve(registration),getRegistration:async()=>registration
  }};
  settings.runInNewContext({window,navigator,Notification,HTMLElement:Element,Uint8Array,atob,btoa,setTimeout,clearTimeout,
   customElements:{define:(_,cls)=>Panel=cls},
   localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   document:{querySelectorAll:()=>[],createElement:()=>new Element()},
   fetch:async(url,init)=>{
    if(url===service+'/order-notice/version')return Response.json({version:'order10'});
    calls.push({path:new URL(url).pathname,auth:init.headers.Authorization,body:JSON.parse(init.body)});
    if(!state.settingsOnline)throw Error('offline');
    if(url===service+'/key')return Response.json({key:'YQ'});
    return new Response(null,{status:url===service+'/subscribe'||url===service+'/unsubscribe'?204:404});
   }
  });
  const api=window.ccxPhone;
  const panel=()=>{const el=new Panel();el.connectedCallback();return el.children[0].children;};
  return {api,panel,open:()=>api.session(service,{uid,getIdToken:async()=>uid})};
 }
 function page(url=scope){
  const location=new URL(url),hooks={},window={},checks=[],reads=[];
  const element=()=>({dataset:{},addEventListener(){}});
  const view=element(),hint={...element(),querySelector:element,querySelectorAll:()=>[view,element()]};
  const dialog={...element(),querySelector:element,showModal(){this.open=true;},close(){this.open=false;}};
  const tab={url,frameType:'top-level',visibilityState:'hidden',focused:false,checks,reads,hint,view,
   async focus(){this.focused=true;this.visibilityState='visible';},
   postMessage(data){hooks.message({data,origin:location.origin});}};
  navigation.runInNewContext({window,location,URL,history:{replaceState:(_,__,next)=>tab.url=next.href},
   document:{getElementById:id=>id==='notice-hint'?hint:dialog},
   navigator:{userAgent:profile.userAgent,serviceWorker:{addEventListener:(name,fn)=>hooks[name]=fn}}});
  tab.nav=window.ccxNoticeNavigation;
  tab.nav.ready({latest:async tag=>{checks.push(tag);if(!state.ordersOnline)throw Error('offline');return state.latest?.(tag)??'amendment';},
   thread:state.thread,
   read:async tag=>{reads.push(tag);return tag;},editing:()=>false});
  return tab;
 }
 function wake(){
  const hooks={};
  receiver.runInNewContext({self:{registration,addEventListener:(name,fn)=>hooks[name]=fn},
   Date:class extends Date{static now(){return state.now??Date.now();}},
   URL,AbortSignal,Response,clients:{matchAll:async()=>state.tab?[state.tab]:[],
    openWindow:async url=>{state.cold=url;state.tab=page(url);}},
   caches:{open:async()=>({match:async key=>cache.get(key)?.clone(),put:async(key,value)=>cache.set(key,value.clone())})},
   fetch:async(url,init)=>{receipts.push({path:new URL(url).pathname,...JSON.parse(init.body)});return new Response(null,{status:204});}
  });
  function fire(type,event){
   let pending;
   hooks[type]({...event,waitUntil:task=>pending=task});
   assert.ok(pending);return pending;
  }
  return {push:message=>fire('push',{data:{json:()=>message}}),click:notification=>fire('notificationclick',{notification})};
 }
 return {state,cards,listed,receipts,calls,loadSettings,wake,page};
}

for(const profile of profiles){
 const name=profile.model+(profile.id==='boss'?' / Android Chrome':' / Safari');
 test(name+' | opt-in, revoked permission, offline reopen and recovery without repeat prompts',async()=>{
  const d=device(profile),{state,calls}=d;
  const session=d.loadSettings();await session.open();
  assert.equal(state.grants,0);assert.equal(session.panel()[3].disabled,true);
  await session.panel()[1].onclick();
  assert.equal(state.grants,1);assert.equal(state.sub.options.userVisibleOnly,true);
  assert.deepEqual([...state.sub.options.applicationServerKey],[97]);
  const endpoint=state.sub.endpoint;
  assert.equal(new URL(endpoint).hostname,profile.id==='boss'?'fcm.googleapis.com':'web.push.apple.com');
  const enrolled=()=>calls.filter(c=>c.path==='/subscribe');
  assert.deepEqual(enrolled().map(c=>[c.auth,c.body.endpoint]),[['Bearer '+profile.id,endpoint]]);
  await session.panel()[3].onclick();
  assert.match(d.cards[0].tag,/^ccx-local-display-test-/);
  assert.deepEqual(d.listed,[d.cards[0].tag]); // Samsung Internet uses an unfiltered lookup.
  assert.equal(session.api.noticeAccess(profile.id,100).since,100);
  state.permission='denied';
  assert.equal(session.api.noticeAccess(profile.id,200),null);
  const restored=d.loadSettings();await restored.open();
  assert.match(restored.panel()[2].textContent,/手机通知设置/);
  assert.doesNotMatch(restored.panel()[2].textContent,/三星浏览器/);
  assert.equal(enrolled().length,1);
  state.permission='granted';state.settingsOnline=false;await restored.open();
  assert.equal(restored.api.noticeAccess(profile.id,300),null);
  assert.equal(restored.panel()[1].disabled,true);
  state.settingsOnline=true;await restored.open();
  assert.equal(restored.api.noticeAccess(profile.id,400).since,100);
  assert.equal(restored.panel()[1].textContent,'关闭本机通知');
  assert.deepEqual(enrolled().map(c=>c.body.endpoint),[endpoint,endpoint]);
  assert.equal(state.grants,1);assert.equal(state.subscriptions,1);
  // A browser may remove the subscription completely. Do not opt the
  // handset back in silently or reuse its old notice cleanup boundary.
  state.sub=null;await restored.open();
  assert.equal(restored.panel()[1].textContent,'开启本机通知');
  assert.equal(restored.api.noticeAccess(profile.id,500),null);
  assert.equal(enrolled().length,2);
  await restored.panel()[1].onclick();
  assert.equal(state.grants,1);assert.equal(state.subscriptions,2);
  assert.notEqual(state.sub.endpoint,endpoint);
  assert.equal(enrolled().at(-1).body.endpoint,state.sub.endpoint);
  assert.equal(restored.api.noticeAccess(profile.id,600).since,600);
 });
 test(name+' | background delivery, worker restart, duplicate, warm click, reconnect and cold click',async()=>{
  const {state,cards,receipts,wake,page}=device(profile);
  state.permission='granted';state.tab=page();
  const msg=n=>({title:'Test',body:'Fixture',tag:'count-demo/amend-change-'+n,
   orderReceipt:{id:randomUUID(),token:randomUUID()}});
  const first=msg(1),retry=msg(1),second=msg(2);
  await wake().push(first);
  const sw=wake();
  await Promise.all([sw.push(retry),sw.push(second)]);
  assert.deepEqual(cards.map(n=>n.tag),[first.tag,second.tag]);
  assert.equal(state.tab.focused,false);assert.deepEqual(state.tab.checks,[]);
  const stages=m=>receipts.filter(r=>r.id===m.orderReceipt.id).map(r=>r.stage);
  assert.deepEqual(stages(first),['received','displayed']);
  assert.deepEqual(stages(retry),['received','duplicate']);
  assert.deepEqual(stages(second),['received','displayed']);
  state.ordersOnline=false;await sw.click(cards[0]);await settle();
  assert.equal(state.tab.focused,true);assert.equal(state.cold,undefined);
  assert.equal(state.tab.hint.dataset.noticeState,'retry');
  state.ordersOnline=true;await state.tab.nav.resume();
  assert.deepEqual(state.tab.checks,[first.tag,first.tag]);
  await state.tab.view.onclick();assert.deepEqual(state.tab.reads,[first.tag]);
  assert.equal(cards[0].closed,true);assert.ok(!cards[1].closed);
  state.tab=null;await wake().click(cards[1]);await settle();
  assert.equal(new URL(state.cold).searchParams.get('notice'),second.tag);
  assert.equal(state.tab.url,scope);assert.deepEqual(state.tab.checks,[second.tag]);
  assert.deepEqual(state.tab.reads,[]);await state.tab.view.onclick();
  assert.deepEqual(state.tab.reads,[second.tag]);
  assert.deepEqual(receipts.filter(r=>r.stage==='seen').map(r=>r.id),[first.orderReceipt.id,second.orderReceipt.id]);
  assert.ok(receipts.every(r=>r.path==='/order-receipt'));
 });
 test(name+' | one preview per saved message, exact warm and cold targets, no read on delivery',async()=>{
  const {messages}=await import('../notifications/scanner.mjs');
  const author=profile.id==='yu'?'大伟':'于姐';
  const rows=['1000,2000','0,4000','0,2000','0,2000','0,2000'].map((quantities,i)=>({
    date:'2026-12-20',revision:i+1,mutationId:'m'+i,updatedByName:author,
    updatedBy:profile.id==='yu'?'dawei':'yu',quantities,units:{'kr:67':'박스','other:25':'박스'},
    orderStage:i===3?'pending':'finalized'
  }));
  const packets=messages('count-fixture',rows).map(m=>({
    title:m.title,body:m.body,tag:m.amended?m.id.replace('/','/amend-'):m.id,
    orderReceipt:{id:randomUUID(),token:randomUUID()}
  }));
  const {state,cards,receipts,wake}=device(profile),sw=wake(),targets=[];
  state.permission='granted';
  state.latest=tag=>tag===packets.at(-1).tag?'current':'updated';
  state.thread=(tag,result,active)=>{targets.push([tag,result,active()]);return true;};
  // The scan may fill in an earlier gap. Preserve both original message IDs.
  for(const i of [0,2,1,3,1])await sw.push(packets[i]);
  assert.deepEqual(cards.map(c=>c.tag),['count-fixture/m0','count-fixture/amend-m2','count-fixture/amend-m1','count-fixture/m4']);
  assert.ok(cards.every(c=>c.title===author+' · 2026年12月20日订货群（周日）'));
  assert.deepEqual(cards.map(c=>c.body),[
   '已定稿，韩国食品 1 样、其他商品 1 样。','改了 1 项：咖啡 4박스→2박스。',
   '改了 2 项：取消湿巾 1박스、咖啡 2박스→4박스。','已重新定稿，请查看最新订单。'
  ]);
  assert.deepEqual(targets,[]);assert.ok(!receipts.some(r=>r.stage==='seen'));
  await sw.click(cards[0]);await settle();
  assert.equal(new URL(state.cold).searchParams.get('notice'),cards[0].tag);
  assert.equal(state.tab.url,scope);
  await sw.click(cards[2]);await settle();
  await sw.click(cards[3]);await settle();
  assert.deepEqual(targets,[[cards[0].tag,'updated',true],[cards[2].tag,'updated',true],[cards[3].tag,'current',true]]);
  assert.equal(state.tab.nav.hasPending(),false);assert.equal(state.tab.hint.hidden,true);
  assert.deepEqual(state.tab.reads,[]);assert.ok(!cards[1].closed);
 });
 test(name+' | reopened order card names the finisher and shows an unordered unit change without an amendment tag',async()=>{
  const {messages}=await import('../notifications/scanner.mjs');
  const people={dawei:'大伟',yu:'于姐',boss:'老板娘'};
  const [opener,finisher]=Object.keys(people).filter(uid=>uid!==profile.id);
  const rows=[profile.id,opener,finisher].map((uid,i)=>({
   revision:i+1,date:'2026-12-20',updatedAt:new Date(Date.UTC(2026,11,20,11,i)).toISOString(),
   updatedBy:uid,updatedByName:people[uid],orderStage:i===1?'pending':'finalized',
   quantities:'0',units:{'cn:45':i===2?'박스':'봉'},mutationId:'rev-'+(i+1)
  }));
  const events=messages('count-reopen',rows,()=>assert.fail('valid history was deferred'));
  assert.deepEqual(events.map(m=>m.revision),[1,3]);
  const event=events[1],{state,cards,wake}=device(profile);
  state.permission='granted';state.now=Date.parse(event.time)+1000;
  const packet={title:event.title,body:event.body,revision:event.revision,finalizedAt:event.time,
   tag:event.amended?event.id.replace('/','/amend-'):event.id};
  await wake().push(packet);await wake().push(packet);
  assert.equal(cards.length,1);assert.equal(cards[0].tag,'count-reopen/rev-3');
  assert.equal(cards[0].title,people[finisher]+' · 2026年12月20日订货群（周日）');
  assert.equal(cards[0].body,'第 3 版 · 已重新定稿，本次有 1 项商品变化：莲藕粉耗子 单位 봉→박스（未订）。');
 });
 test(name+' | eight hours from the saved revision, expired cards cannot open the old message',async()=>{
  const {state,cards,wake,page}=device(profile),sw=wake();
  const at=Date.parse('2026-12-20T11:30:00.987+09:00'),deadline=at+8*3600000;
  const packet=(id,time=at)=>({title:'2026年12月20日（星期日）订单已修改',body:'于姐改了 1 项：取消湿巾 1박스。',
    tag:'count-sample/amend-'+id,revision:3,finalizedAt:new Date(time).toISOString(),serverNow:time+100,
    orderReceipt:{id:randomUUID(),token:randomUUID()}});
  state.permission='granted';state.now=deadline-1;
  await sw.push(packet('first'));await sw.push(packet('second',at+300000));
  assert.equal(cards[0].data.ccxOrderExpires,deadline);
  assert.equal(cards[0].body,'第 3 版 · 改了 1 项：取消湿巾 1박스。');
  assert.equal(cards[1].data.ccxOrderExpires,deadline+300000);
  await sw.push({...packet('expired-at-server'),serverNow:deadline});
  state.now=deadline;
  await sw.push(packet('late'));assert.equal(cards.length,2);
  await sw.click(cards[0]);await settle();
  assert.equal(new URL(state.cold).searchParams.get('notice'),'expired');
  assert.equal(state.tab.url,scope);assert.deepEqual(state.tab.checks,[]);
  assert.equal(state.tab.hint.dataset.noticeState,'expired');assert.equal(state.tab.view.hidden,true);
  assert.equal(state.tab.nav.hasPending(),false);assert.deepEqual(state.tab.reads,[]);
  await sw.click(cards[1]);await settle();assert.deepEqual(state.tab.checks,[cards[1].tag]);
  state.tab=page();state.now+=300000;
  await sw.click(cards[1]);await settle();
  assert.equal(state.tab.hint.dataset.noticeState,'expired');assert.deepEqual(state.tab.checks,[]);
  assert.equal(state.tab.nav.hasPending(),false);
 });
}

for(const profile of profiles){
 const name=profile.model+(profile.id==='boss'?' / Android Chrome':' / Safari');
 test(name+' | a retained subscription is not permission to register after revocation',async()=>{
  const {loadSettings,state,calls}=device(profile);
  const initial=loadSettings();await initial.open();await initial.panel()[1].onclick();
  const endpoint=state.sub.endpoint;
  const registrations=()=>calls.filter(c=>c.path==='/subscribe').map(c=>c.body.endpoint);
  state.permission='denied';
  const blocked=loadSettings();await blocked.open();await blocked.panel()[1].onclick();
  assert.deepEqual(registrations(),[endpoint]);assert.equal(state.grants,1);
  assert.match(blocked.panel()[2].textContent,/手机通知设置/);
  assert.notEqual(blocked.panel()[1].textContent,'关闭本机通知');
  assert.equal(blocked.api.noticeAccess(profile.id,100),null);
  state.permission='default';
  const reset=loadSettings();await reset.open();
  assert.equal(state.grants,1);assert.deepEqual(registrations(),[endpoint]);
  assert.doesNotMatch(reset.panel()[2].textContent,/已确认/);
  await reset.panel()[1].onclick();
  assert.equal(state.grants,2);assert.equal(state.subscriptions,1);
  assert.deepEqual(registrations(),[endpoint,endpoint]);
  assert.equal(reset.panel()[1].textContent,'关闭本机通知');
  // Revoking permission in system settings must not block an explicit opt-out.
  state.permission='denied';await reset.panel()[1].onclick();
  assert.equal(state.grants,2);assert.equal(state.sub,null);
  assert.equal(calls.at(-1).path,'/unsubscribe');
 });
 test(name+' | a missing endpoint offers recovery only to the enrolled owner, never after opt-out',async()=>{
  const {loadSettings,state,calls}=device(profile);
  const initial=loadSettings();await initial.open();
  const recovery=/本机订阅.*重新开启/;
  assert.doesNotMatch(initial.panel()[2].textContent,recovery);
  await initial.panel()[1].onclick();
  const endpoint=state.sub.endpoint;
  state.sub=null;
  const restored=loadSettings();
  await restored.api.session(service,{uid:'other-fixture',getIdToken:async()=>'other-fixture'});
  assert.doesNotMatch(restored.panel()[2].textContent,recovery);
  await restored.open();
  assert.match(restored.panel()[2].textContent,recovery);
  assert.equal(restored.api.noticeAccess(profile.id,200),null);
  assert.equal(calls.filter(c=>c.path==='/subscribe').length,1);
  assert.equal(state.grants,1);assert.equal(state.subscriptions,1);
  await restored.panel()[1].onclick();
  assert.notEqual(state.sub.endpoint,endpoint);
  assert.equal(state.grants,1);assert.equal(state.subscriptions,2);
  assert.doesNotMatch(restored.panel()[2].textContent,recovery);
  // The browser may already have discarded the endpoint when Close is tapped.
  state.sub=null;await restored.panel()[1].onclick();await restored.open();
  assert.doesNotMatch(restored.panel()[2].textContent,recovery);
  assert.equal(calls.filter(c=>c.path==='/subscribe').length,2);
  // A close interrupted between the local and remote steps is also an opt-out.
  await restored.panel()[1].onclick();
  const closing=state.sub.endpoint;
  state.settingsOnline=false;
  state.sub.unsubscribe=async()=>{state.sub=null;return false;};
  await restored.panel()[1].onclick();
  state.settingsOnline=true;await restored.open();
  assert.equal(calls.filter(c=>c.path==='/unsubscribe'&&c.body.endpoint===closing).length,2);
  assert.doesNotMatch(restored.panel()[2].textContent,recovery);
  assert.equal(calls.filter(c=>c.path==='/subscribe').length,3);
 });
}

test('a new phone enrollment script always gets its own URL and matches the installed shell',()=>{
 const files=require('node:fs');
 const digest=require('node:crypto').createHash('sha256').update(files.readFileSync('ordering/phone-push.js')).digest('hex');
 const url='./phone-push.js?v='+digest.slice(0,16);
 assert(files.readFileSync('ordering/index.html','utf8').includes('src="'+url+'"'));
 const shell=JSON.parse(files.readFileSync('ordering/phone-service.js','utf8').match(/^const shellManifest=(.*);$/m)[1]);
 assert.equal(shell.digests[url],digest);
});

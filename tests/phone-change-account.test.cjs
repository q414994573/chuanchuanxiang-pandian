'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../ordering/phone-push.js'),'utf8');

function phone({samsung=false,permission='default',manager=true,prior}={}){
 const {events=[],store=new Map(),accounts=new Map(),device={sub:null,fail:false},tab=new Map()}=prior||{};
 const user=uid=>({uid,getIdToken:async()=>uid});
 function subscription(endpoint){
  return {endpoint,keys:{},async unsubscribe(){events.push('local '+endpoint);device.sub=null;return true;}};
 }
 const reg={pushManager:{getSubscription:async()=>device.sub,subscribe:async()=>device.sub=subscription('fixture')}};
 const notification={permission,requestPermission:async()=>{events.push('permission');if(notification.permission==='default')notification.permission='granted';return notification.permission;}};
 const window={Notification:{}};
 if(!samsung)window.PushManager={};
 if(!manager)delete reg.pushManager;
 reg.showNotification=async (title,options)=>{events.push(title);device.options=options;};
 reg.getNotifications=async()=>device.listed??[{tag:device.options?.tag}];
 const document={querySelectorAll:()=>[],createElement:()=>({setAttribute(){}})};
 let Settings;
 vm.runInNewContext(source,{window,document,Uint8Array,atob,btoa,crypto:require("node:crypto").webcrypto,setTimeout,clearTimeout,HTMLElement:class{replaceChildren(){}append(...els){this.card=els[0];}},
  customElements:{define:(tag,cls)=>{Settings=cls;}},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  sessionStorage:{getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,v),removeItem:k=>tab.delete(k)},
  navigator:{userAgent:samsung?'Mozilla/5.0 SamsungBrowser/28.0 Chrome/130.0':'',serviceWorker:{register:async()=>reg,getRegistration:async()=>reg,ready:Promise.resolve(reg)}},
  Notification:notification,fetch:async(url,init)=>{
   const action=new URL(url).pathname,uid=init.headers.Authorization.split(' ')[1];
   const body=JSON.parse(init.body);events.push(action+' '+uid);
   if(action==='/key' && device.keyDown)throw Error('server unavailable');
   if(action==='/unsubscribe'){
    if(device.fail)throw Error('offline');if(accounts.get(body.endpoint)===uid)accounts.delete(body.endpoint);
   }
   if(action==='/phone-test/start'){device.probe=body;return {ok:true,status:200,json:async()=>({id:body.id,selection:'unregistered'})};}
   if(action==='/subscribe'){
    if(device.reject)return {ok:false,status:device.reject};
    if(accounts.has(body.endpoint)&&accounts.get(body.endpoint)!==uid)return {ok:false,status:409};
    accounts.set(body.endpoint,uid);
   }
   return {ok:true,status:action==='/key'?200:204,json:async()=>({key:'YQ'})};
  }});
 document.createElement=()=>({setAttribute(){},append(...children){this.children=(this.children||[]).concat(children);}});
 function controls(){const el=new Settings();el.paint();return el.card.children;}
 async function toggle(){return controls()[1].onclick();}
 return {api:window.ccxPhone,user,events,accounts,device,toggle,controls,store,reg,notification,tab};
}
test('same phone changes owner after logout with a reused endpoint',async()=>{
 const {api,user,events,accounts,toggle}=phone();
 await api.session('https://fixture.invalid',user('fixturea'));await toggle();
 await api.detach();assert.deepEqual(events.slice(-2),['/unsubscribe fixturea','local fixture']);assert.equal(accounts.size,0);
 await api.session('https://fixture.invalid',user('yu'));await toggle();assert.equal(accounts.get('fixture'),'yu');
});
test('offline local revocation retries authenticated cleanup when the previous owner returns',async()=>{
 const {api,user,events,accounts,toggle,device}=phone(),url='https://fixture.invalid';
 await api.session(url,user('fixturea'));await toggle();device.fail=true;await api.detach();assert.equal(device.sub,null);
 device.fail=false;await api.session(url,user('fixturea'));assert.equal(accounts.size,0);
 assert.equal(events.filter(e=>e==='/unsubscribe fixturea').length,2);
});
test('a direct signed-in account switch disposes of the old registration before the new user opts in',async()=>{
 const {api,user,accounts,toggle}=phone(),url='https://fixture.invalid';
 await api.session(url,user('fixturea'));await toggle();await api.session(url,null);
 await api.session(url,user('yu'));assert.equal(accounts.size,0);await toggle();assert.equal(accounts.get('fixture'),'yu');
});

test('Samsung Internet can subscribe through the registration and check local display without an order',async()=>{
 const {api,user,events,controls,toggle}=phone({samsung:true,permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[1].disabled,false);
 await toggle();
 assert.equal(controls()[1].textContent,'关闭本机通知');
 await controls()[3].onclick();
 assert.deepEqual(events,['/key tester','/subscribe tester','川川香 · 本机测试']);
});
test('Samsung Internet shows permission recovery when blocked',async()=>{
 const {api,user,events,controls,toggle}=phone({samsung:true,permission:'denied'});
 await api.session('https://fixture.invalid',user('tester'));await toggle();
 assert.match(controls()[2].textContent,/三星浏览器中允许本站通知/);
 assert.deepEqual(events,['/key tester'],'blocked permission must not prompt again or register');
});
test('a resolved permission request cannot override a permission lost before enrollment',async()=>{
 const {api,user,toggle,accounts,notification,events,controls}=phone();
 notification.requestPermission=async()=>{events.push('permission');notification.permission='denied';return 'granted';};
 await api.session('https://fixture.invalid',user('tester'));await toggle();
 assert.deepEqual(events,['/key tester','permission']);
 assert.equal(accounts.size,0);
 assert.notEqual(controls()[1].textContent,'关闭本机通知');
 assert.doesNotMatch(controls()[2].textContent,/已确认/);
});
test('Samsung Internet with no registration push manager gets device-specific help',async()=>{
 const {api,user,events,controls}=phone({samsung:true,manager:false});
 await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[1].disabled,true);assert.match(controls()[2].textContent,/普通标签页/);
 assert.deepEqual(events,[]);
});

test('non-Samsung phone with display permission can check independently before and after opting out',async()=>{
 const {api,user,controls,toggle,events}=phone({permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[3].textContent,'测试本机通知显示');
 assert.equal(controls()[3].disabled,false);
 await toggle();assert.equal(controls()[3].disabled,false);
 await controls()[3].onclick();assert.equal(events.at(-1),'川川香 · 本机测试');
 await toggle();assert.equal(controls()[3].disabled,false);
});

test('Samsung repeated tests request another alert and report an empty notification list',async()=>{
 const {api,user,controls,toggle,device}=phone({samsung:true,permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));await toggle();
 await controls()[3].onclick();
 assert.equal(device.options.renotify,true);assert.match(controls()[4].textContent,/下拉/);
 device.listed=[];await controls()[3].onclick();
 assert.match(device.options.tag,/^ccx-local-display-test-/);
 assert.match(controls()[4].textContent,/没有查到/);assert.equal(controls()[3].disabled,false);
});

test('Samsung can isolate display even when registration server is unavailable',async()=>{
 const {api,user,events,controls,device}=phone({samsung:true,permission:'default'});
 device.keyDown=true;await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[1].disabled,true);assert.equal(controls()[3].disabled,false);
 await controls()[3].onclick();assert.deepEqual(events,['/key tester','permission','川川香 · 本机测试']);
 assert.match(controls()[4].textContent,/本次提醒/);
});

test('Samsung checks this attempt and never dismisses an order notification',async()=>{
 const {api,user,controls,device}=phone({samsung:true,permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));await controls()[3].onclick();
 const old= device.options.tag, dismissed=[];
 device.listed=[{tag:old,close:()=>dismissed.push(old)},{tag:'count-shop/revision',close:()=>dismissed.push('order')}];
 await controls()[3].onclick();assert.notEqual(device.options.tag,old);assert.deepEqual(dismissed,[old]);
 assert.match(controls()[4].textContent,/没有查到本次/);assert.match(controls()[7].children[1].textContent,/本次标签 未找到/);
});

test('Samsung restores a previously opted-in subscription missing on the server',async()=>{
 const {api,user,events,accounts,toggle}=phone({samsung:true,permission:'granted'}),u=user('tester');
 await api.session('https://fixture.invalid',u);await toggle();accounts.clear();
 await api.session('https://fixture.invalid',u);assert.equal(accounts.get('fixture'),'tester');
 assert.deepEqual(events.slice(-2),['/key tester','/subscribe tester']);
});

for(const code of [400,409,503])test('failed registration remains visible after display test '+code,async()=>{
 const p=phone({samsung:true,permission:'granted'}), u=p.user('boss'), url='https://fixture.invalid';
 await p.api.session(url,u);await p.toggle();p.device.reject=code;
 await p.api.session(url,u);
 assert.equal(p.controls()[1].textContent,'重新登记本机通知');
 await p.controls()[3].onclick();
 assert.match(p.controls()[2].textContent,new RegExp('未确认.*'+code));
 assert.match(p.controls()[4].textContent,/已有本次提醒/);
});
test('a different subscription public key is detected and the test attaches the actual subscription',async()=>{
 const p=phone({samsung:true,permission:'granted'}),u=p.user('boss'),url='https://fixture.invalid';
 await p.api.session(url,u);await p.toggle();
 p.device.sub.options={applicationServerKey:Uint8Array.of(98).buffer};
 const count=p.events.length;await p.api.session(url,u);
 assert.deepEqual(p.events.slice(count),['/key boss']);
 assert.match(p.controls()[2].textContent,/公钥不一致/);
 await p.controls()[5].onclick();
 assert.equal(p.device.probe.key,'Yg');assert.equal(p.device.probe.subscription.endpoint,'fixture');
 assert.match(p.controls()[6].textContent,/未选中/);
});

// The display and delivery APIs must still work if the optional cleanup
// metadata cannot be persisted, parsed or associated with this user.
const service='https://fixture.invalid',ownerKey='ccx-phone-push-owner';
const boundary=ownerKey+':notice-boundary',upper=Date.parse('2026-12-16T12:21:00Z');
async function enrolled(samsung=false){
 const p=phone({permission:'granted',samsung});
 await p.api.session(service,p.user('boss'));await p.toggle();
 return p;
}
const releaseKey=ownerKey+':release:boss';
function quotaOnRelease(store){
 const put=store.set.bind(store);
 store.set=(k,v)=>{
  if(k===releaseKey)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});
  return put(k,v);
 };
}
for(const failure of ['returns false','throws'])test('closing survives reload when local unsubscribe '+failure,async()=>{
 const p=await enrolled(),sub=p.device.sub,unsubscribe=sub.unsubscribe;
 sub.unsubscribe=async()=>{if(failure==='throws')throw Error('browser failure');return false;};
 await p.toggle();
 assert.match(p.controls()[2].textContent,/本机通知尚未关闭/);
 assert.equal(p.accounts.size,0);
 assert.equal(p.api.noticeAccess('boss',upper),null);
 assert.equal(JSON.parse(p.store.get(releaseKey)).endpoint,'fixture');
 sub.unsubscribe=unsubscribe;
 const next=phone({prior:p,permission:'granted'});
 await next.api.session(service,next.user('boss'));
 assert.equal(next.controls()[1].textContent,'开启本机通知');
 assert.equal(next.device.sub,null);
 assert.equal(next.store.has(ownerKey),false);
 assert.equal(next.store.has(releaseKey),false);
 assert.equal(next.accounts.size,0);
 assert.deepEqual(next.events.filter(e=>e.startsWith('/subscribe')),['/subscribe boss']);
 await next.toggle();
 assert.equal(next.accounts.get('fixture'),'boss');
});
test('release metadata quota does not block logout or skip either unsubscribe',async()=>{
 const p=await enrolled();
 quotaOnRelease(p.store);
 const preview=require('node:fs').readFileSync(require.resolve('../redesign-preview/preview.js'),'utf8');
 const leave=vm.runInNewContext(preview.slice(preview.indexOf('async function leaveAccount('),preview.indexOf('function localAmendmentDescription('))+';leaveAccount',{
  window:{ccxPhone:p.api},sessionEpoch:1,peerEnabled:true,peerViewing:true,peerSave:async()=>{},peerDirty:()=>false,peerFlight:null,
  cloudConflict:false,orderFlight:false,orderStageWriting:false,dirtyCount:()=>0,unfinishedOrderInput:()=>false,
  currentAmendment:()=>null,amendLocked:()=>false,auth:{},signOut:async()=>p.events.push('signOut')
 });
 await leave('logout');
 assert.deepEqual(p.events.slice(-3),['/unsubscribe boss','local fixture','signOut']);
 assert.equal(p.accounts.size,0);
 assert.equal(p.device.sub,null);
 assert.equal(p.tab.has(releaseKey),false);
});
for(const signedOut of [true,false])test('quota on release still clears previous owner on account change / signedOut='+signedOut,async()=>{
 const p=await enrolled();
 quotaOnRelease(p.store);
 await p.api.session(service,null,signedOut);
 await p.api.session(service,p.user('yu'));
 assert.equal(p.accounts.size,0);
 assert.equal(p.device.sub,null);
 assert.equal(p.controls()[1].disabled,false);
 await p.toggle();
 assert.equal(p.accounts.get('fixture'),'yu');
 assert.deepEqual(p.events.filter(e=>e.startsWith('/subscribe')),['/subscribe boss','/subscribe yu']);
});
test('offline opt-out with full storage retries only as the previous owner on tab reload',async()=>{
 const p=await enrolled();
 quotaOnRelease(p.store);
 p.device.fail=true;
 await p.api.detach();
 assert.equal(p.device.sub,null);
 assert.equal(p.accounts.get('fixture'),'boss');
 assert.ok(p.tab.has(releaseKey));
 p.device.fail=false;
 const next=phone({prior:p,permission:'granted'});
 await next.api.session(service,next.user('yu'));
 assert.equal(next.accounts.get('fixture'),'boss');
 await next.api.session(service,next.user('boss'));
 assert.deepEqual(next.events.filter(e=>e.startsWith('/unsubscribe')),['/unsubscribe boss','/unsubscribe boss']);
 assert.equal(next.tab.has(releaseKey),false);
 assert.equal(next.accounts.size,0);
});
test('an older tab-only retry cannot revoke an explicit re-enrollment in another tab',async()=>{
 const p=await enrolled();
 quotaOnRelease(p.store);
 p.device.fail=true;
 await p.toggle();
 assert.ok(p.tab.has(releaseKey));
 p.device.fail=false;
 const other=phone({prior:{...p,tab:new Map()},permission:'granted'});
 await other.api.session(service,other.user('boss'));
 await other.toggle();
 assert.equal(other.controls()[1].textContent,'关闭本机通知');
 await p.api.session(service,p.user('boss'));
 assert.equal(p.controls()[1].textContent,'关闭本机通知');
 assert.equal(p.accounts.get('fixture'),'boss');
 assert.deepEqual(p.events.filter(e=>e.startsWith('/unsubscribe')),['/unsubscribe boss']);
});
test('deferred release is authenticated as the old owner and cannot delete another account on a reused endpoint',async()=>{
 const p=await enrolled();
 quotaOnRelease(p.store);
 p.device.fail=true;
 await p.api.detach();
 assert.equal(p.device.sub,null);
 p.accounts.set('fixture','yu');
 p.device.fail=false;
 await p.api.session(service,p.user('yu'));
 assert.equal(p.events.filter(e=>e==='/unsubscribe yu').length,0);
 assert.equal(p.tab.has(releaseKey),true);
 await p.api.session(service,p.user('boss'));
 assert.deepEqual(p.events.filter(e=>e.startsWith('/unsubscribe')),['/unsubscribe boss','/unsubscribe boss']);
 assert.equal(p.tab.has(releaseKey),false);
 assert.equal(p.accounts.get('fixture'),'yu');
 assert.equal(p.device.sub,null);
});
test('when neither store can record the close, a retained endpoint loses permission to register automatically',async()=>{
 const p=await enrolled(),sub=p.device.sub,unsubscribe=sub.unsubscribe;
 quotaOnRelease(p.store);quotaOnRelease(p.tab);
 sub.unsubscribe=async()=>false;
 await p.toggle();
 assert.equal(p.accounts.size,0);
 assert.equal(p.store.has(ownerKey),false);
 assert.match(p.controls()[2].textContent,/尚未关闭/);
 sub.unsubscribe=unsubscribe;
 const next=phone({prior:p,permission:'granted'});
 await next.api.session(service,next.user('boss'));
 assert.equal(next.accounts.size,0);
 assert.equal(next.device.sub,null);
 assert.deepEqual(next.events.filter(e=>e.startsWith('/subscribe')),['/subscribe boss']);
});
for(const samsung of [false,true]){
 const platform=samsung?'Samsung registration':'standard registration';
 test(platform+' only grants cleanup after enrollment and a trusted upper time bound',async()=>{
  const {api,user,toggle,events,reg}=phone({samsung,permission:'granted'});
  await api.session(service,user('boss'));
  assert.equal(api.noticeAccess('boss',upper),null);
  await toggle();
  assert.equal(api.noticeAccess('yu',upper),null);
  for(const invalid of [undefined,null,'100',NaN,Infinity,0,-1])assert.equal(api.noticeAccess('boss',invalid),null);
  const first=api.noticeAccess('boss',upper+0.25);
  assert.equal(first.registration,reg);
  assert.equal(first.since,upper+1);
  assert.equal(api.noticeAccess('boss',upper+8000).since,first.since);
  const refresh=api.session(service,user('boss'));
  assert.equal(api.noticeAccess('boss',upper+9000),null);
  await refresh;
  const sameOwner=api.noticeAccess('boss',upper+10000);
  assert.equal(sameOwner.since,first.since);
  assert.notEqual(sameOwner.generation,first.generation);
  assert.deepEqual(events,['/key boss','/subscribe boss','/key boss','/subscribe boss']);
 });
 test(platform+' switching owners on a reused endpoint starts a new boundary',async()=>{
  const {api,user,toggle,accounts}=await enrolled(samsung);
  const first=api.noticeAccess('boss',upper);
  const next=api.session(service,user('yu'));
  assert.equal(api.noticeAccess('boss',upper),null);
  assert.equal(api.noticeAccess('yu',upper),null);
  await next;
  assert.equal(api.noticeAccess('yu',upper),null);
  await toggle();
  assert.equal(api.noticeAccess('boss',upper),null);
  assert.equal(api.noticeAccess('yu'),null);
  const access=api.noticeAccess('yu',upper+12000);
  assert.equal(access.since,upper+12000);
  assert.notEqual(access.generation,first.generation);
  assert.equal(accounts.get('fixture'),'yu');
 });
}
test('opting out blocks cleanup immediately, opting back in sets a fresh boundary',async()=>{
 const {api,toggle,accounts}=await enrolled();
 assert.equal(api.noticeAccess('boss',upper).since,upper);
 const disabling=toggle();
 assert.equal(api.noticeAccess('boss',upper),null);
 await disabling;
 assert.equal(api.noticeAccess('boss',upper),null);
 assert.equal(accounts.size,0);
 await toggle();
 assert.equal(api.noticeAccess('boss'),null);
 assert.equal(api.noticeAccess('boss',upper+100).since,upper+100);
 assert.equal(accounts.get('fixture'),'boss');
});
test('detaching an active phone blocks cleanup before local unsubscribe finishes',async()=>{
 const {api,accounts}=await enrolled();
 assert.ok(api.noticeAccess('boss',upper));
 const detaching=api.detach();
 assert.equal(api.noticeAccess('boss',upper),null);
 await detaching;
 assert.equal(api.noticeAccess('boss',upper),null);
 assert.equal(accounts.size,0);
});
test('permission loss, changed local owner and pending release revoke cleanup without toggling push',async()=>{
 const {api,notification,store,accounts,events}=await enrolled();
 assert.ok(api.noticeAccess('boss',upper));
 for(const permission of ['default','denied']){
  notification.permission=permission;
  assert.equal(api.noticeAccess('boss',upper),null);
 }
 notification.permission='granted';
 assert.ok(api.noticeAccess('boss',upper));
 store.set(ownerKey,'yu');
 assert.equal(api.noticeAccess('boss',upper),null);
 store.set(ownerKey,'boss');store.set(ownerKey+':release:boss','pending');
 assert.equal(api.noticeAccess('boss',upper),null);
 assert.equal(accounts.get('fixture'),'boss');
 assert.deepEqual(events,['/key boss','/subscribe boss']);
});
test('unconfirmed registration cannot authorize cleanup, explicit re-registration renews the time bound',async()=>{
 const {api,user,device,toggle,accounts}=await enrolled(true);
 assert.equal(api.noticeAccess('boss',upper).since,upper);
 device.reject=503;
 await api.session(service,user('boss'));
 assert.equal(api.noticeAccess('boss',upper+1000),null);
 device.reject=null;await toggle();
 assert.equal(api.noticeAccess('boss'),null);
 assert.equal(api.noticeAccess('boss',upper+2000).since,upper+2000);
 assert.equal(accounts.get('fixture'),'boss');
});
test('an existing confirmed installation without enrollment metadata keeps its registration',async()=>{
 const {api,user,store,accounts,events}=await enrolled();
 store.delete(boundary);
 await api.session(service,user('boss'));
 assert.equal(api.noticeAccess('boss'),null);
 assert.equal(api.noticeAccess('boss',upper).since,upper);
 await api.session(service,user('boss'));
 assert.equal(api.noticeAccess('boss',upper+60000).since,upper);
 assert.equal(accounts.get('fixture'),'boss');
 assert.deepEqual(events,['/key boss','/subscribe boss','/key boss','/subscribe boss','/key boss','/subscribe boss']);
});
test('a full-storage account change cannot expose old cards on the next successful startup',async()=>{
 const {api,user,store,accounts}=await enrolled(true);
 store.delete(boundary);
 await api.session(service,user('boss'));
 const set=store.set.bind(store);
 store.set=(k,v)=>{if(k===boundary)throw Error('quota');return set(k,v);};
 assert.equal(api.noticeAccess('boss',upper),null);
 store.set=set;
 assert.equal(api.noticeAccess('boss',upper+60000).since,upper+60000);
 assert.equal(accounts.get('fixture'),'boss');
});
for(const failure of ['enrollment write','clock write','read','corrupt','other user','invalid time']){
 test('cleanup metadata error leaves registration and finalized dispatch intact / '+failure,async()=>{
  const {api,user,store,toggle,events,accounts,controls}=phone({permission:'granted'});
  await api.session(service,user('boss'));
  const failWrite=()=>{const put=store.set.bind(store);store.set=(k,v)=>{
   if(k===boundary)throw Error('quota exceeded');
   return put(k,v);
  };};
  if(failure==='enrollment write')failWrite();
  await toggle();
  if(failure==='clock write')failWrite();
  if(failure==='read'){
   const get=store.get.bind(store);
   store.get=k=>{if(k===boundary)throw Error('storage unavailable');return get(k);};
  }
  if(failure==='corrupt')store.set(boundary,'{');
  if(failure==='other user')store.set(boundary,JSON.stringify({uid:'yu',since:upper}));
  if(failure==='invalid time')store.set(boundary,JSON.stringify({uid:'boss',since:-1}));
  assert.equal(api.noticeAccess('boss',upper),null);
  assert.equal(controls()[1].textContent,'关闭本机通知');
  await api.finalized('count-test','fixture-commit');
  assert.equal(accounts.get('fixture'),'boss');
  assert.deepEqual(events,['/key boss','/subscribe boss','/finalized boss']);
 });
}

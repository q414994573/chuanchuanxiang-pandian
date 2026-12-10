'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../ordering/phone-push.js'),'utf8');

function phone({samsung=false,permission='default',manager=true}={}){
 const events=[],store=new Map(),accounts=new Map(),device={sub:null,fail:false};
 const user=uid=>({uid,getIdToken:async()=>uid});
 function subscription(endpoint){
  return {endpoint,keys:{},async unsubscribe(){events.push('local '+endpoint);device.sub=null;return true;}};
 }
 const reg={pushManager:{getSubscription:async()=>device.sub,subscribe:async()=>device.sub=subscription('fixture')}};
 const window={Notification:{}};
 if(!samsung)window.PushManager={};
 if(!manager)delete reg.pushManager;
 reg.showNotification=async (title,options)=>{events.push(title);device.options=options;};
 reg.getNotifications=async()=>device.listed??[{tag:device.options?.tag}];
 const document={querySelectorAll:()=>[],createElement:()=>({setAttribute(){}})};
 let Settings;
 vm.runInNewContext(source,{window,document,Uint8Array,atob,setTimeout,clearTimeout,HTMLElement:class{replaceChildren(){}append(...els){this.card=els[0];}},
  customElements:{define:(tag,cls)=>{Settings=cls;}},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  navigator:{userAgent:samsung?'Mozilla/5.0 SamsungBrowser/28.0 Chrome/130.0':'',serviceWorker:{register:async()=>reg,getRegistration:async()=>reg,ready:Promise.resolve(reg)}},
  Notification:{permission,requestPermission:async()=>{events.push('permission');return permission==='denied'?'denied':'granted';}},fetch:async(url,init)=>{
   const action=new URL(url).pathname,uid=init.headers.Authorization.split(' ')[1];
   const body=JSON.parse(init.body);events.push(action+' '+uid);
   if(action==='/key' && device.keyDown)throw Error('server unavailable');
   if(action==='/unsubscribe'){
    if(device.fail)throw Error('offline');if(accounts.get(body.endpoint)===uid)accounts.delete(body.endpoint);
   }
   if(action==='/subscribe'){
    if(accounts.has(body.endpoint)&&accounts.get(body.endpoint)!==uid)return {ok:false,status:409};
    accounts.set(body.endpoint,uid);
   }
   return {ok:true,status:action==='/key'?200:204,json:async()=>({key:'YQ'})};
  }});
 document.createElement=()=>({setAttribute(){},append(...children){this.children=(this.children||[]).concat(children);}});
 function controls(){const el=new Settings();el.paint();return el.card.children;}
 async function toggle(){return controls()[1].onclick();}
 return {api:window.ccxPhone,user,events,accounts,device,toggle,controls};
}
test('same phone changes owner after logout with a reused endpoint',async()=>{
 const {api,user,events,accounts,toggle}=phone();
 await api.session('https://fixture.invalid',user('dawei'));await toggle();
 await api.detach();assert.deepEqual(events.slice(-2),['/unsubscribe dawei','local fixture']);assert.equal(accounts.size,0);
 await api.session('https://fixture.invalid',user('yu'));await toggle();assert.equal(accounts.get('fixture'),'yu');
});
test('offline local revocation retries authenticated cleanup when the previous owner returns',async()=>{
 const {api,user,events,accounts,toggle,device}=phone(),url='https://fixture.invalid';
 await api.session(url,user('dawei'));await toggle();device.fail=true;await api.detach();assert.equal(device.sub,null);
 device.fail=false;await api.session(url,user('dawei'));assert.equal(accounts.size,0);
 assert.equal(events.filter(e=>e==='/unsubscribe dawei').length,2);
});
test('a direct signed-in account switch disposes of the old registration before the new user opts in',async()=>{
 const {api,user,accounts,toggle}=phone(),url='https://fixture.invalid';
 await api.session(url,user('dawei'));await toggle();await api.session(url,null);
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
 assert.deepEqual(events,['/key tester','permission']);
});
test('Samsung Internet with no registration push manager gets device-specific help',async()=>{
 const {api,user,events,controls}=phone({samsung:true,manager:false});
 await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[1].disabled,true);assert.match(controls()[2].textContent,/普通标签页/);
 assert.deepEqual(events,[]);
});

test('non-Samsung phone sees the display check before opting in and after opting out',async()=>{
 const {api,user,controls,toggle,events}=phone({permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[3].textContent,'测试本机通知显示');
 assert.equal(controls()[3].disabled,true);
 await toggle();assert.equal(controls()[3].disabled,false);
 await controls()[3].onclick();assert.equal(events.at(-1),'川川香 · 本机测试');
 await toggle();assert.equal(controls()[3].disabled,true);
});

test('Samsung repeated tests request another alert and report an empty notification list',async()=>{
 const {api,user,controls,toggle,device}=phone({samsung:true,permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));await toggle();
 await controls()[3].onclick();
 assert.equal(device.options.renotify,true);assert.match(controls()[2].textContent,/下拉/);
 device.listed=[];await controls()[3].onclick();
 assert.match(device.options.tag,/^ccx-local-display-test-/);
 assert.match(controls()[2].textContent,/没有查到/);assert.equal(controls()[3].disabled,false);
});

test('Samsung can isolate display even when registration server is unavailable',async()=>{
 const {api,user,events,controls,device}=phone({samsung:true,permission:'default'});
 device.keyDown=true;await api.session('https://fixture.invalid',user('tester'));
 assert.equal(controls()[1].disabled,true);assert.equal(controls()[3].disabled,false);
 await controls()[3].onclick();assert.deepEqual(events,['/key tester','permission','川川香 · 本机测试']);
 assert.match(controls()[2].textContent,/本次提醒/);
});

test('Samsung checks this attempt and never dismisses an order notification',async()=>{
 const {api,user,controls,device}=phone({samsung:true,permission:'granted'});
 await api.session('https://fixture.invalid',user('tester'));await controls()[3].onclick();
 const old= device.options.tag, dismissed=[];
 device.listed=[{tag:old,close:()=>dismissed.push(old)},{tag:'count-shop/revision',close:()=>dismissed.push('order')}];
 await controls()[3].onclick();assert.notEqual(device.options.tag,old);assert.deepEqual(dismissed,[old]);
 assert.match(controls()[2].textContent,/没有查到本次/);assert.match(controls()[2].textContent,/q414994573.github.io/);
});

test('Samsung restores a previously opted-in subscription missing on the server',async()=>{
 const {api,user,events,accounts,toggle}=phone({samsung:true,permission:'granted'}),u=user('tester');
 await api.session('https://fixture.invalid',u);await toggle();accounts.clear();
 await api.session('https://fixture.invalid',u);assert.equal(accounts.get('fixture'),'tester');
 assert.deepEqual(events.slice(-2),['/key tester','/subscribe tester']);
});

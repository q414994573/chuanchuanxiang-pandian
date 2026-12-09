'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../ordering/phone-push.js'),'utf8');

function phone(){
 const events=[],store=new Map(),accounts=new Map(),device={sub:null,fail:false};
 const user=uid=>({uid,getIdToken:async()=>uid});
 function subscription(endpoint){
  return {endpoint,keys:{},async unsubscribe(){events.push('local '+endpoint);device.sub=null;return true;}};
 }
 const reg={pushManager:{getSubscription:async()=>device.sub,subscribe:async()=>device.sub=subscription('fixture')}};
 const window={Notification:{},PushManager:{}};
 const document={querySelectorAll:()=>[],createElement:()=>({setAttribute(){}})};
 let Settings;
 vm.runInNewContext(source,{window,document,Uint8Array,atob,HTMLElement:class{replaceChildren(){}append(...els){this.card=els[0];}},
  customElements:{define:(tag,cls)=>{Settings=cls;}},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  navigator:{serviceWorker:{register:async()=>reg,getRegistration:async()=>reg,ready:Promise.resolve(reg)}},
  Notification:{requestPermission:async()=>'granted'},fetch:async(url,init)=>{
   const action=new URL(url).pathname,uid=init.headers.Authorization.split(' ')[1];
   const body=JSON.parse(init.body);events.push(action+' '+uid);
   if(action==='/unsubscribe'){
    if(device.fail)throw Error('offline');if(accounts.get(body.endpoint)===uid)accounts.delete(body.endpoint);
   }
   if(action==='/subscribe'){
    if(accounts.has(body.endpoint)&&accounts.get(body.endpoint)!==uid)return {ok:false,status:409};
    accounts.set(body.endpoint,uid);
   }
   return {ok:true,status:action==='/key'?200:204,json:async()=>({key:'YQ'})};
  }});
 document.createElement=()=>({setAttribute(){},append(...children){this.children=children;}});
 async function toggle(){const el=new Settings();el.paint();return el.card.children[1].onclick();}
 return {api:window.ccxPhone,user,events,accounts,device,toggle};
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

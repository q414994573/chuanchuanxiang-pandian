import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDocFromServer} from 'firebase/firestore';
import {createECDH,randomBytes,generateKeyPairSync,hkdfSync,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import worker from './dist/worker.js';
import {sharedCountStore} from '../cloud/shared-count.js';
import Core from '../count-core.js';
const projectId='demo-ccx-order-notifications',local=process.env.FIRESTORE_EMULATOR_HOST;
if(process.env.GCLOUD_PROJECT!==projectId||!/^127\.0\.0\.1:\d+$/.test(local||''))throw Error('Local emulator required');
const app=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:Number(local.split(':')[1]),rules:readFileSync('firestore.rules','utf8')}});
const source=JSON.parse(readFileSync('current-order.json'));
const db=new DatabaseSync(':memory:');db.exec(readFileSync('notifications/schema.sql','utf8'));
const vapid=createECDH('prime256v1');vapid.generateKeys();
const env={VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid',
 FIRESTORE_READER:JSON.stringify({client_email:'reader@example.invalid',private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'})}),
 DB:{prepare(q){const st=db.prepare(q);let args=[];return {bind(...a){args=a;return this},first(){return st.get(...args)},run(){return {meta:st.run(...args)}},all(){return {results:st.all(...args)}}}}}};
const origin='https://q414994573.github.io',nativeFetch=globalThis.fetch,phones=new Map(),queue=[];
const invoke=(path,body,uid)=>worker.fetch(new Request('https://fixture.invalid'+path,{method:'POST',headers:{Origin:origin,...(uid?{Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'}:{})},body:JSON.stringify(body)}),env);
function decrypt(buffer,receiver,auth){
 const bytes=Buffer.from(buffer),start=21+bytes[20],sender=bytes.subarray(21,start);
 const ikm=hkdfSync('sha256',receiver.computeSecret(sender),auth,Buffer.concat([Buffer.from('WebPush: info\0'),receiver.getPublicKey(),sender]),32);
 const derive=(alg,len)=>hkdfSync('sha256',ikm,bytes.subarray(0,16),Buffer.from('Content-Encoding: '+alg+'\0'),len);
 const dec=createDecipheriv('aes-128-gcm',derive('aes128gcm',16),derive('nonce',12));dec.setAuthTag(bytes.subarray(-16));
 const plain=Buffer.concat([dec.update(bytes.subarray(start,-16)),dec.final()]);return JSON.parse(plain.subarray(0,plain.lastIndexOf(2)));
}
try{
 await app.clearFirestore();
 const accounts={yu:'于姐',dawei:'大伟',boss:'老板娘'}, stores={};
 for(const [uid,name] of Object.entries(accounts)){
  await app.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'members',uid),{role:'editor',name,active:true}));
  const client=app.authenticatedContext(uid).firestore();stores[uid]=sharedCountStore(client,uid,name,Core,source);
  assert.equal((await getDocFromServer(doc(client,'members',uid))).data().name,name);
 }
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url);
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
  if(u.hostname==='firestore.googleapis.com')return nativeFetch('http://'+local+u.pathname.replace('/projects/chuanchuanxiang-order/','/projects/'+projectId+'/')+u.search,{...init,headers:{...init.headers,Authorization:'Bearer owner'}});
  if(u.hostname==='127.0.0.1')return nativeFetch(url,init);
  const phone=phones.get(u.href);assert.ok(phone);assert.equal(init.headers.urgency,'high');
  queue.push([phone,decrypt(await new Response(init.body).arrayBuffer(),phone.key,phone.auth)]);return new Response(null,{status:201});
 };
 for(const uid of Object.keys(accounts)){
  const key=createECDH('prime256v1');key.generateKeys();const auth=randomBytes(16),hooks={},items=new Map(),shown=[];
  const endpoint=(uid==='boss'?'https://fcm.googleapis.com/fcm/send/':'https://web.push.apple.com/')+uid;
  const phone={uid,key,auth,hooks,shown};phones.set(endpoint,phone);
  runInNewContext(readFileSync('ordering/phone-service.js','utf8'),{self:{registration:{scope:origin+'/fixture/',showNotification:async(title,opts)=>shown.push({title,...opts}),getNotifications:async()=>shown},addEventListener:(n,f)=>hooks[n]=f},URL,Response,AbortSignal,caches:{open:async()=>({match:k=>items.get(k)?.clone(),put:(k,v)=>items.set(k,v)})},fetch:(url,opt)=>invoke(new URL(url).pathname,JSON.parse(opt.body))});
  assert.equal((await invoke('/subscribe',{endpoint,keys:{p256dh:key.getPublicKey('base64url'),auth:auth.toString('base64url')}},uid)).status,204);
 }
 const api=stores.yu;
 let head=await api.start(Core.create(source,'2026-12-10','count-fixture-phoneflow'));
 for(const again of [false,true]){
  const draft=structuredClone(head.draft);draft.seen={};
  for(const p of draft.catalog){if(p.id==='cn:9')Core.edit(draft,p.id,'quantity',again?'4':'2');Core.finish(draft,p.id,p.id!=='cn:9');draft.seen[p.id]=true;}
  head=await api.save(head,draft);draft.status='reviewed';draft.reviewedAt=new Date().toISOString();
  head=await api.finalize(head,draft);
  assert.equal((await invoke('/finalized',{orderId:head.orderId,mutationId:head.mutationId},'yu')).status,204);
  assert.deepEqual(queue.map(([p])=>p.uid).sort(),['boss','dawei']);
  for(const [p,message] of queue.splice(0)){
   assert.ok(message.title.endsWith(again?'已重新定稿':'已定稿'));assert.ok(message.body.includes('于姐'));
   let completed;p.hooks.push({data:{json:()=>message},waitUntil:v=>completed=v});await completed;
   const row=db.prepare('SELECT * FROM order_receipts WHERE id=?').get(message.orderReceipt.id);
   assert.equal(row.uid,p.uid);assert.equal(row.upstream,201);assert.ok(row.received);assert.equal(row.display,'ok');assert.equal(row.listed,'yes');assert.equal(row.seen,null);
   p.hooks.push({data:{json:()=>message},waitUntil:v=>completed=v});await completed;
   assert.ok(db.prepare('SELECT duplicate FROM order_receipts WHERE id=?').get(message.orderReceipt.id).duplicate);
   assert.equal(p.shown.length,again?2:1);console.log(message.title,p.uid,'accepted, received, display OK, listed, duplicate suppressed');
  }
  if(!again)head=await api.reopen(head);
 }
}finally{globalThis.fetch=nativeFetch;await app.cleanup();db.close();}

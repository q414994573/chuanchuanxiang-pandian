import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDocFromServer} from 'firebase/firestore';
import {createECDH,randomBytes,generateKeyPairSync,hkdfSync,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import worker from './dist/worker.js';
import {store} from '../cloud/store.js';
import {sharedCountStore} from '../cloud/shared-count.js';
import Core from '../count-core.js';
const projectId='demo-ccx-order-notifications',local=process.env.FIRESTORE_EMULATOR_HOST;
if(process.env.GCLOUD_PROJECT!==projectId||!/^127\.0\.0\.1:\d+$/.test(local||''))throw Error('Local emulator required');
const profile=process.env.CCX_RULES||'firestore.rules';
assert.ok(['firestore.rules','firestore.chat.rules'].includes(profile));
const app=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:Number(local.split(':')[1]),rules:readFileSync(profile,'utf8')}});
console.log('Three-account order fixture',profile);
const source=JSON.parse(readFileSync('current-order.json'));
const db=new DatabaseSync(':memory:');db.exec(readFileSync('notifications/schema.sql','utf8'));
const vapid=createECDH('prime256v1');vapid.generateKeys();
const env={VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid',
 FIRESTORE_READER:JSON.stringify({client_email:'reader@example.invalid',private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'})}),
 DB:{batch(stmts){return stmts.map(s=>s.run())},prepare(q){const st=db.prepare(q);let args=[];return {bind(...a){args=a;return this},first(){return st.get(...args)},run(){return {meta:st.run(...args)}},all(){return {results:st.all(...args)}}}}}};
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
 let checks=0;
 const archive=async()=>{
  const work=[];await worker.scheduled({},env,{waitUntil:p=>work.push(p)});
  await Promise.all(work);
  assert.equal(db.prepare("SELECT value FROM state WHERE name='archive-error'").get(),undefined);
  assert.equal(db.prepare("SELECT MAX(revision) AS rev FROM verified_counts").get().rev,head.revision);
 };
 const accounts={yu:'于姐',fixturea:'大伟',boss:'老板娘'}, stores={},orderStores={};
 for(const [uid,name] of Object.entries(accounts)){
  await app.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'members',uid),{role:'editor',name,active:true}));
  const client=app.authenticatedContext(uid).firestore();stores[uid]=sharedCountStore(client,uid,name,Core,source,false,async data=>{
   checks++;
   assert.equal(data.stage,'finalized');
   for(const patch of [{body:'invalid'},{snapshot:'{}'},{quantities:'0'},{units:{}}])
    assert.equal((await invoke('/validate-count',{...data,...patch},uid)).status,422);
   assert.equal((await invoke('/validate-count',data,null)).status,403);
   const res=await invoke('/validate-count',data,uid);
   assert.equal(res.status,200);
   assert.deepEqual(await res.json(),{ok:true,revision:data.revision,mutationId:data.mutationId});
  });
  orderStores[uid]=store(client,uid,'orders',name);
  assert.equal((await getDocFromServer(doc(client,'members',uid))).data().name,name);
 }
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url);
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
  if(u.hostname==='firestore.googleapis.com')return nativeFetch('http://'+local+u.pathname.replace('/projects/chuanchuanxiang-order/','/projects/'+projectId+'/')+u.search,{...init,headers:{...init.headers,Authorization:'Bearer owner'}});
  if(u.hostname==='127.0.0.1')return nativeFetch(url,init);
  const phone=phones.get(u.href);assert.ok(phone);assert.equal(init.headers.urgency,'high');
  const packet=decrypt(await new Response(init.body).arrayBuffer(),phone.key,phone.auth);
  const ttl=Number(init.headers.ttl);
  assert.ok(Number.isSafeInteger(packet.revision)&&packet.revision>0);
  assert.equal(packet.expires,Date.parse(packet.finalizedAt)+8*60*60*1000);
  assert.ok(Number.isSafeInteger(packet.serverNow)&&packet.serverNow<packet.expires);
  assert.ok(Number.isInteger(ttl)&&ttl>=0&&ttl<=28800&&ttl*1000<=packet.expires-packet.serverNow);
  queue.push([phone,packet]);return new Response(null,{status:201});
 };
 for(const uid of Object.keys(accounts)){
  const key=createECDH('prime256v1');key.generateKeys();const auth=randomBytes(16),hooks={},items=new Map(),shown=[];
  const endpoint=(uid==='boss'?'https://fcm.googleapis.com/fcm/send/':'https://web.push.apple.com/')+uid;
  const phone={uid,key,auth,hooks,shown};phones.set(endpoint,phone);
  runInNewContext(readFileSync('ordering/phone-service.js','utf8'),{self:{registration:{scope:origin+'/fixture/',showNotification:async(title,opts)=>shown.push({title,...opts}),getNotifications:async()=>shown},addEventListener:(n,f)=>hooks[n]=f},URL,Response,AbortSignal,caches:{open:async()=>({match:k=>items.get(k)?.clone(),put:(k,v)=>items.set(k,v)})},fetch:(url,opt)=>invoke(new URL(url).pathname,JSON.parse(opt.body))});
  assert.equal((await invoke('/subscribe',{endpoint,keys:{p256dh:key.getPublicKey('base64url'),auth:auth.toString('base64url')}},uid)).status,204);
 }
 let head;
 for (const [actor, api] of Object.entries(stores)) {
  const blank = Core.create(source, profile==='firestore.chat.rules'?'2026-12-21':'2026-12-10', 'count-fixture-phoneflow-' + actor);
  head = head ? await api.newBlank(blank, head) : await api.start(blank);
  for (const again of [false, true]) {
   const before = new Map([...phones.values()].map(phone => [phone.uid, phone.shown.length]));
   const draft = structuredClone(head.draft);
   draft.seen = {};
   for (const product of draft.catalog) {
    if (product.id === 'cn:9') Core.edit(draft, product.id, 'quantity', again ? '4' : '2');
    Core.finish(draft, product.id, product.id !== 'cn:9');
    draft.seen[product.id] = true;
   }
   head = await api.save(head, draft);
   await archive();
   draft.status = 'reviewed';
   draft.reviewedAt = new Date().toISOString();
   head = await api.finalize(head, draft);
   const event = head.orderId + '/' + head.mutationId;
   assert.equal((await invoke('/finalized', {orderId:head.orderId, mutationId:head.mutationId}, actor)).status, 204);
   const recipients = Object.keys(stores).filter(uid => uid !== actor).sort();
   assert.deepEqual(queue.map(([phone]) => phone.uid).sort(), recipients);

   await archive();
   for (const [phone, message] of queue.splice(0)) {
    assert.equal(message.tag, event);
    assert.ok(message.title.endsWith(again ? '已重新定稿' : '已定稿'));
    assert.ok(message.body.includes(accounts[actor]));
    const push = () => {
     let completed;
     phone.hooks.push({data:{json:() => message}, waitUntil:promise => { completed = promise; }});
     return completed;
    };
    await push();
    const row = db.prepare('SELECT * FROM order_receipts WHERE id=?').get(message.orderReceipt.id);
    assert.equal(row.event, event);
    assert.equal(row.uid, phone.uid);
    assert.equal(row.upstream, 201);
    assert.ok(row.received >= row.started && row.started > 0);
    assert.equal(row.display, 'ok');
    assert.equal(row.listed, 'yes');
    assert.equal(row.seen, null);
    await push();
    assert.ok(db.prepare('SELECT duplicate FROM order_receipts WHERE id=?').get(message.orderReceipt.id).duplicate);
   }
   for (const phone of phones.values()) {
    assert.equal(phone.shown.length - before.get(phone.uid), phone.uid === actor ? 0 : 1);
   }
   console.log(actor, again ? 'reconfirmation' : 'first confirmation', recipients.join(','),
    'accepted; both receipts and displays recorded; duplicates suppressed; actor silent');
   if (!again) head = await api.reopen(head);
   else {
    const mutationId=crypto.randomUUID();
    // Exercise the bundled worker's catalogue through both immediate and scan paths.
    const ids=actor==='fixturea'?['kr:3','kr:67','kr:68','kr:7']:actor==='boss'?['kr:67','kr:68','other:25','other:3']:['kr:3','kr:68','other:25','other:3'];
    const changes=ids.map(id=>({
     id,base:{amount:0,unit:head.draft.items[id].unit},quantity:'1.05',unit:head.draft.items[id].unit
    }));
    head=await api.amend(head.orderId,changes,mutationId);
    assert.equal(head.mutationId,mutationId);
    const readReceipt=await api.amend(head.orderId,changes,mutationId);
    assert.equal(readReceipt.revision,head.revision);
    const trigger=()=>invoke('/finalized',{orderId:head.orderId,mutationId},actor);
    if(actor==='boss')await worker.scheduled({},env);
    else assert.equal((await trigger()).status,204);
    await trigger();await worker.scheduled({},env);
    assert.deepEqual(queue.map(([phone])=>phone.uid).sort(),recipients);
    for(const [phone,msg] of queue.splice(0)){
     assert.equal(msg.tag,head.orderId+'/amend-'+mutationId);
     assert.match(msg.body,/改了 4 项.*另有 1 项/);
     assert.match(msg.body,/新增泡菜 1\.05박스/);
     if(ids.includes('kr:67'))assert.match(msg.body,/新增湿巾 1\.05박스/);
     if(ids.includes('other:25'))assert.match(msg.body,/新增咖啡 1\.05박스/);
     const initial=phone.shown.length;
     for(let repeat=0;repeat<2;repeat++){
      let done;phone.hooks.push({data:{json:()=>msg},waitUntil:p=>done=p});await done;
     }
     assert.equal(phone.shown.length,initial+1);
     const receipt=db.prepare('SELECT * FROM order_receipts WHERE id=?').get(msg.orderReceipt.id);
     assert.equal(receipt.event,head.orderId+'/'+mutationId);assert.equal(receipt.display,'ok');assert.ok(receipt.duplicate);
     const reader=orderStores[phone.uid], detail=await reader.readRevision(head.orderId,mutationId);
     assert.equal(msg.revision,detail.revision);
     assert.equal(Date.parse(msg.finalizedAt),Math.floor(detail.updatedAt.toMillis()));
     const previous=await reader.previousRevision(head.orderId,detail.revision);
     for(const {id} of changes){assert.equal(previous.quantities[id],0);assert.equal(detail.quantities[id],1050);}
    }
    console.log(actor,'four-line amendment, two recipients, retry + scan deduplicated');
   }
  }
 }
 await archive();await archive();
 assert.equal(checks,9);
 assert.equal(db.prepare('SELECT count(*) n FROM verified_counts').get().n,3);
 console.log('PASS nine verified submissions; no draft calls; three committed backups');
}finally{globalThis.fetch=nativeFetch;await app.cleanup();db.close();}

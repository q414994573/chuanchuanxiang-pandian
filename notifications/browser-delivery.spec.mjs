import {mkdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import pw from 'playwright';
import {createServer} from 'node:http';
import ece from 'http_ece';

import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,createECDH,randomBytes} from 'node:crypto';
import worker from './worker.mjs';
import {messages} from './scanner.mjs';

test('two people finalize the same fixture in turn; repeat scan and ordinary edits are silent', async t=>{

  const script=readFileSync(new URL('../ordering/phone-service.js',import.meta.url));
  const server=createServer((req,res)=>{
    if(req.url==='/phone-service.js'){res.setHeader('Content-Type','application/javascript');res.end("const show=self.registration.showNotification.bind(self.registration);self.registration.showNotification=async (title,options)=>{try{await show(title,options);}catch(e){for(const c of await clients.matchAll({includeUncontrolled:true}))c.postMessage({title:e.message,tag:options.tag});return;}for(const c of await clients.matchAll({includeUncontrolled:true}))c.postMessage({title,tag:options.tag});};\n"+script);}
    else {res.setHeader('Content-Type','text/html');res.end('<title>Isolated notification test</title>');}
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const local='http://127.0.0.1:'+server.address().port,devices=new Map();
  const sql=new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  t.after(()=>sql.close());
  const db={prepare(query){const stmt=sql.prepare(query);let args=[];return {
    bind(...values){args=values;return this;},run(){return {meta:stmt.run(...args)};},
    first(){return stmt.get(...args);},all(){return {results:stmt.all(...args)};}
  };}};
  const key=createECDH('prime256v1');key.generateKeys();
  const rsa=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  const env={DB:db,FIRESTORE_READER:JSON.stringify({client_email:'fixture@example.invalid',private_key:rsa}),
    VAPID_PRIVATE:key.getPrivateKey('base64url'),VAPID_PUBLIC:key.getPublicKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  const at=new Date(Date.now()+3000).toISOString(), date='2026-12-09';
  const rows=[],sent=[],members=new Set(['dawei','yu','boss']);
  const responses=new Map();
  const add=(stage,uid)=>rows.push({orderStage:stage,revision:String(rows.length+1),updatedBy:uid,updatedByName:uid,date,updatedAt:at,mutationId:'m'+rows.length});
  const asDoc=r=>({fields:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,{[k==='revision'?'integerValue':k==='updatedAt'?'timestampValue':'stringValue']:v}]))});
  const response=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url=new URL(input);
    if(url.hostname==='oauth2.googleapis.com')return response({access_token:'test',expires_in:3600});
    if(url.pathname.includes('/members/'))return response({fields:{active:{booleanValue:members.has(url.pathname.split('/').pop())},role:{stringValue:'editor'}}});
    if(url.pathname.endsWith(':runQuery'))return response([{document:{name:'fixture/orders/count-isolated'}},{document:{name:'fixture/orders/test-count-excluded'}}]);
    if(url.pathname.endsWith('/count-isolated/revisions'))return response({documents:rows.map(asDoc)});
    if(url.hostname==='web.push.apple.com' && !responses.has(url.pathname)){
      const device=devices.get(url.pathname);
      const clear=ece.decrypt(Buffer.from(init.body),{version:'aes128gcm',privateKey:device.key,authSecret:device.secret});
      await device.ctx.serviceWorkers()[0].evaluate(data=>self.dispatchEvent(new PushEvent('push',{data})),clear.toString());
      const payload=JSON.parse(clear.toString());
      const handle=await device.page.waitForFunction(tag=>window.receipts.find(n=>n.tag===tag)?.title,payload.tag,{timeout:6000});device.received.push(await handle.jsonValue());
    }
    if(url.hostname==='web.push.apple.com'){assert.equal(init.headers['content-encoding'],'aes128gcm');sent.push(url.pathname);return new Response(null,{status:responses.get(url.pathname)??201});}
    throw Error('Unexpected URL '+url);
  });
  const subscribe=async (uid,device)=>{
    const subKey=createECDH('prime256v1');subKey.generateKeys();
    const secret=randomBytes(16);
    if(members.has(uid)){
      const dir=mkdtempSync('/tmp/ccx-tray-');mkdirSync(dir+'/Default');
      writeFileSync(dir+'/Default/Preferences',JSON.stringify({profile:{default_content_setting_values:{notifications:1},content_settings:{exceptions:{notifications:{[local+',*']:{setting:1}}}}}}));
      const ctx=await pw.chromium.launchPersistentContext(dir,{channel:'chromium',headless:true,args:['--no-sandbox']});
      t.after(async()=>{await ctx.close();rmSync(dir,{recursive:true,force:true});});await ctx.grantPermissions(['notifications'],{origin:local});
      const page=await ctx.newPage();await page.goto(local);const cdp=await ctx.newCDPSession(page);
      let id;cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations})=>{for(const r of registrations)if(r.scopeURL===local+'/')id=r.registrationId;});
      await cdp.send('ServiceWorker.enable');
      await page.evaluate(async()=>{window.receipts=[];navigator.serviceWorker.onmessage=e=>window.receipts.push(e.data);await navigator.serviceWorker.register('/phone-service.js');await navigator.serviceWorker.ready;});
      assert.ok(id);devices.set('/'+device,{ctx,page,cdp,id,secret,key:subKey,received:[]});
    }
    const body={endpoint:'https://web.push.apple.com/'+device,keys:{p256dh:subKey.getPublicKey('base64url'),auth:secret.toString('base64url')}};
    const req=new Request('https://fixture.invalid/subscribe',{method:'POST',headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'},body:JSON.stringify(body)});
    return (await worker.fetch(req,env)).status;
  };
  for(const [uid,device] of [['dawei','a'],['dawei','b'],['yu','c'],['boss','d']])assert.equal(await subscribe(uid,device),204);
  assert.equal(await subscribe('inactive','e'),403);
  const notify=async(uid,mutationId,id='count-isolated')=>(await worker.fetch(new Request('https://fixture.invalid/finalized',{
    method:'POST',headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'},
    body:JSON.stringify({orderId:id,mutationId})}),env)).status;
  add('finalized','dawei');
  assert.equal(await notify('boss','m0'),409);
  assert.equal(await notify('dawei','missing'),409);
  assert.equal(await notify('dawei','m0','test-count-excluded'),400);
  assert.deepEqual(sent,[]);
  assert.equal(await notify('dawei','m0'),204);
  assert.deepEqual(sent.slice().sort(),['/c','/d']);
  await Promise.all([notify('dawei','m0'),worker.scheduled({},env)]);

  assert.deepEqual(sent.sort(),['/c','/d']);
  assert.match(messages('x',rows)[0].title,/12月9日（星期三）订单已定稿/);
  add('finalized','boss');add('pending','yu');await worker.scheduled({},env);assert.equal(sent.length,2);
  add('finalized','yu');await Promise.all([notify('yu','m3'),worker.scheduled({},env)]);
  assert.deepEqual(sent.slice(2).sort(),['/a','/b','/d']);
  const actual={};
  for(const [id,d] of devices)actual[id]=d.received.slice().sort();
  const first='2026年12月9日（星期三）订单已定稿',again='2026年12月9日（星期三）订单已重新定稿';
  assert.deepEqual(actual,{'/a':[again],'/b':[again],'/c':[first],'/d':[first,again].sort()});
  console.log('VERIFIED isolated browser notification trays',JSON.stringify(actual));
  assert.match(messages('x',rows)[1].title,/星期三）订单已重新定稿/);
  await worker.scheduled({},env);assert.equal(sent.length,5);
  members.delete('boss');add('pending','yu');add('finalized','dawei');await worker.scheduled({},env);
  assert.deepEqual(sent.slice(5),['/c']);
  // One device is temporarily unreachable, while another subscription has expired.
  responses.set('/a',503);responses.set('/b',410);
  add('pending','yu');add('finalized','yu');await worker.scheduled({},env);
  assert.deepEqual(sent.slice(6).sort(),['/a','/b']);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM devices WHERE endpoint LIKE ?').get('%/b').n,0);
  await worker.scheduled({},env);assert.equal(sent.length,8);
  responses.delete('/a');sql.exec('UPDATE deliveries SET lease=0 WHERE done=0');
  await worker.scheduled({},env);assert.deepEqual(sent.slice(8),['/a']);
  await worker.scheduled({},env);assert.equal(sent.length,9);
});

test('out-of-order revision records keep both actors and the order date across Korean midnight',()=>{
  const fields={date:'2026-12-31'};
  const row=(revision,orderStage,updatedBy,updatedAt)=>({...fields,revision,orderStage,updatedBy,updatedAt,mutationId:'fixture-'+revision});
  const initial=row(1,'finalized','dawei','2026-12-31T14:59:58Z');
  const edit=row(2,'finalized','boss','2026-12-31T14:59:59Z');
  const reopen=row(3,'pending','yu','2026-12-31T15:00:00Z');
  const again=row(4,'finalized','yu','2026-12-31T15:00:01Z');
  const events=messages('count-year-end',[again,edit,initial,reopen]);
  assert.deepEqual(events.map(e=>[e.actor,e.title]),[
    ['dawei','2026年12月31日（星期四）订单已定稿'],
    ['yu','2026年12月31日（星期四）订单已重新定稿']
  ]);
  assert.equal(new Set(events.map(e=>e.id)).size,2);
});

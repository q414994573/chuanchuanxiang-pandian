import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,createECDH,randomBytes} from 'node:crypto';
import worker from './worker.mjs';
import {messages} from './scanner.mjs';

test('two people finalize the same fixture in turn; repeat scan and ordinary edits are silent', async t=>{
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
  const add=(stage,uid)=>rows.push({orderStage:stage,revision:String(rows.length+1),updatedBy:uid,updatedByName:uid,date,updatedAt:at,mutationId:'m'+rows.length});
  const asDoc=r=>({fields:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,{[k==='revision'?'integerValue':k==='updatedAt'?'timestampValue':'stringValue']:v}]))});
  const response=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url=new URL(input);
    if(url.hostname==='oauth2.googleapis.com')return response({access_token:'test',expires_in:3600});
    if(url.pathname.includes('/members/'))return response({fields:{active:{booleanValue:members.has(url.pathname.split('/').pop())},role:{stringValue:'editor'}}});
    if(url.pathname.endsWith(':runQuery'))return response([{document:{name:'fixture/orders/count-isolated'}},{document:{name:'fixture/orders/test-count-excluded'}}]);
    if(url.pathname.endsWith('/count-isolated/revisions'))return response({documents:rows.map(asDoc)});
    if(url.hostname==='web.push.apple.com'){assert.equal(init.headers['content-encoding'],'aes128gcm');sent.push(url.pathname);return new Response(null,{status:201});}
    throw Error('Unexpected URL '+url);
  });
  const subscribe=async (uid,device)=>{
    const subKey=createECDH('prime256v1');subKey.generateKeys();
    const body={endpoint:'https://web.push.apple.com/'+device,keys:{p256dh:subKey.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}};
    const req=new Request('https://fixture.invalid/subscribe',{method:'POST',headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'},body:JSON.stringify(body)});
    return (await worker.fetch(req,env)).status;
  };
  for(const [uid,device] of [['dawei','a'],['dawei','b'],['yu','c'],['boss','d']])assert.equal(await subscribe(uid,device),204);
  assert.equal(await subscribe('inactive','e'),403);
  add('finalized','dawei');await worker.scheduled({},env);
  assert.deepEqual(sent.sort(),['/c','/d']);
  assert.match(messages('x',rows)[0].title,/12月9日（星期三）订单已定稿/);
  add('finalized','boss');add('pending','yu');await worker.scheduled({},env);assert.equal(sent.length,2);
  add('finalized','yu');await worker.scheduled({},env);
  assert.deepEqual(sent.slice(2).sort(),['/a','/b','/d']);
  assert.match(messages('x',rows)[1].title,/星期三）订单已重新定稿/);
  await worker.scheduled({},env);assert.equal(sent.length,5);
  members.delete('boss');add('pending','yu');add('finalized','dawei');await worker.scheduled({},env);
  assert.deepEqual(sent.slice(5),['/c']);
});

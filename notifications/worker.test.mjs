import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,createECDH,randomBytes} from 'node:crypto';
import worker from './worker.mjs';
import {messages} from './scanner.mjs';

test('two people finalize the same fixture in turn; repeat scan and ordinary edits are silent', async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-09T10:00:00Z')});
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
  const date='2026-12-09';
  const rows=[],sent=[],members=new Set(['dawei','yu','boss']);
  const responses=new Map();
  const add=(stage,uid)=>{t.mock.timers.tick(1000);rows.push({orderStage:stage,revision:String(rows.length+1),updatedBy:uid,updatedByName:uid,date,updatedAt:new Date().toISOString(),mutationId:'m'+rows.length});};
  const asDoc=r=>({fields:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,{[k==='revision'?'integerValue':k==='updatedAt'?'timestampValue':'stringValue']:v}]))});
  const response=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url=new URL(input);
    if(url.hostname==='oauth2.googleapis.com')return response({access_token:'test',expires_in:3600});
    if(url.pathname.includes('/members/'))return response({fields:{active:{booleanValue:members.has(url.pathname.split('/').pop())},role:{stringValue:'editor'}}});
    if(url.pathname.endsWith(':runQuery'))return response([{document:{name:'fixture/orders/count-isolated'}},{document:{name:'fixture/orders/test-count-excluded'}}]);
    if(url.pathname.endsWith('/count-isolated/revisions'))return response({documents:rows.map(asDoc)});
    if(url.hostname==='web.push.apple.com'){assert.equal(init.headers['content-encoding'],'aes128gcm');sent.push(url.pathname);const reply=responses.get(url.pathname);if(reply instanceof Error)throw reply;return new Response(null,{status:reply??201});}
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
  add('finalized','yu');await Promise.all([notify('yu','m3'),notify('yu','m3'),worker.scheduled({},env)]);
  assert.deepEqual(sent.slice(2).sort(),['/a','/b','/d']);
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
  t.mock.timers.tick(1000);members.add('boss');await subscribe('boss','e');
  responses.set('/a',Error('simulated network reset'));
  add('pending','yu');add('finalized','yu');await worker.scheduled({},env);
  assert.deepEqual(sent.slice(9).sort(),['/a','/e']);
  responses.delete('/a');sql.exec('UPDATE deliveries SET lease=0 WHERE done=0');
  await worker.scheduled({},env);assert.deepEqual(sent.slice(11),['/a']);
  for(const path of ['/subscribe','/unsubscribe']){
    const request=new Request('https://fixture.invalid'+path,{method:'POST',headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from('{"sub":"boss"}').toString('base64url')+'.x'},body:'{'});
    assert.equal((await worker.fetch(request,env)).status,400);
  }
  assert.equal(await subscribe('yu','a'),409);
  responses.set('/a',403);responses.set('/e',400);
  add('pending','yu');add('finalized','yu');await worker.scheduled({},env);
  const delivery=suffix=>sql.prepare("SELECT * FROM deliveries WHERE event=? AND endpoint LIKE ?").get('count-isolated/m'+(rows.length-1),'%/'+suffix);
  assert.equal(delivery('a').lease-Date.now(),3600000);assert.equal(delivery('e').done,2);
  assert.equal(JSON.parse(delivery('a').payload).attempts,1);
  t.mock.timers.tick(86400000);
  const total=sent.length;await worker.scheduled({},env);assert.equal(sent.length,total);assert.equal(delivery('a').done,2);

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

test('short summaries compare notified versions by sorted id, including fractions, units, additions and cancellations',()=>{
  const base={date:'2026-12-09',updatedByName:'大伟',units:{'kr:5':'个','kr:3':'箱','kr:4':'包'}};
  const row=(revision,orderStage,quantities,extras={})=>({...base,revision,orderStage,quantities,mutationId:String(revision),...extras});
  const history=[row(1,'finalized','1000,0,1000'),row(2,'finalized','1050,500,0'),row(3,'pending','1050,500,0'),row(4,'finalized','1050,500,0')];
  const [first,again]=messages('fixture',history);
  assert.match(first.body,/大伟定稿，韩国食品 2 样/);
  assert.match(again.body,/改了 3 项：生菜 1箱→1.05箱、取消.* 等。/);
  const follow=(q,extras)=>messages('fixture',[...history,row(5,'pending',q),row(6,'finalized',q,extras)]).at(-1).body;
  assert.match(follow('1050,500,0'),/明细未变/);
  assert.match(follow('1050,500,0',{units:{...base.units,'kr:4':'盒'}}),/0.5包→0.5盒/);
  assert.match(follow('1050,500,2000'),/新增.*2个/);
  assert.match(follow(''),/点开查看/);
});

test('first notice counts positive product lines per category, in shop order',()=>{
  const row={revision:1,date:'2026-12-10',orderStage:'finalized',updatedByName:'于姐',
    units:{'kr:3':'箱','other:3':'个','cn:3':'包','kr:4':'包'}};
  const body=q=>messages('fixture',[{...row,quantities:q}])[0].body;
  assert.equal(body('0,1500,9000,0'),'于姐定稿，韩国食品 2 样。');
  assert.equal(body('2000,1500,9000,0'),'于姐定稿，韩国食品 2 样、中国食品 1 样。');
  assert.equal(body('2000,0,0,0'),'于姐定稿，中国食品 1 样。');
  assert.equal(body('1000,1,0,3000'),'于姐定稿，韩国食品 1 样、中国食品 1 样、其他商品 1 样。');
  assert.equal(body('0,0,0,0'),'于姐定稿，本单未订商品。');
});

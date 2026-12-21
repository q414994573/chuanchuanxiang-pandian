import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,createECDH,randomBytes} from 'node:crypto';
import worker from './worker.mjs';
import {messages} from './scanner.mjs';

test('two people finalize the same fixture in turn; repeat scan and revisions without order changes are silent', async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-09T10:00:00Z')});
  const {db,sql}=scanFixture(t);
  const key=createECDH('prime256v1');key.generateKeys();
  const rsa=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  const env={DB:db,FIRESTORE_READER:JSON.stringify({client_email:'fixture@example.invalid',private_key:rsa}),
    VAPID_PRIVATE:key.getPrivateKey('base64url'),VAPID_PUBLIC:key.getPublicKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  const date='2026-12-09';
  const rows=[],sent=[],members=new Set(['fixturea','yu','boss']);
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
  for(const [uid,device] of [['fixturea','a'],['fixturea','b'],['yu','c'],['boss','d']])assert.equal(await subscribe(uid,device),204);
  assert.equal(await subscribe('inactive','e'),403);
  const notify=async(uid,mutationId,id='count-isolated')=>(await worker.fetch(new Request('https://fixture.invalid/finalized',{
    method:'POST',headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'},
    body:JSON.stringify({orderId:id,mutationId})}),env)).status;
  add('finalized','fixturea');
  assert.equal(await notify('boss','m0'),409);
  assert.equal(await notify('fixturea','missing'),409);
  assert.equal(await notify('fixturea','m0','test-count-excluded'),400);
  assert.deepEqual(sent,[]);
  assert.equal(await notify('fixturea','m0'),204);
  assert.deepEqual(sent.slice().sort(),['/c','/d']);
  const timing=()=>JSON.parse(sql.prepare('SELECT payload FROM deliveries WHERE event=? LIMIT 1').get('count-isolated/m0').payload);
  const first=timing();assert.equal(first.trigger,'finalized');assert.equal(first.finalizedAt,rows[0].updatedAt);assert.equal(first.queuedAt,Date.now());
  t.mock.timers.tick(50);
  await Promise.all([notify('fixturea','m0'),worker.scheduled({},env)]);
  assert.equal(timing().queuedAt,first.queuedAt);assert.equal(timing().trigger,'finalized');
  assert.deepEqual(sent.sort(),['/c','/d']);
  assert.match(messages('x',rows)[0].title,/12月9日（星期三）订单已定稿/);
  add('finalized','boss');add('pending','yu');await worker.scheduled({},env);assert.equal(sent.length,2);
  add('finalized','yu');await Promise.all([notify('yu','m3'),notify('yu','m3'),worker.scheduled({},env)]);
  assert.deepEqual(sent.slice(2).sort(),['/a','/b','/d']);
  assert.match(messages('x',rows)[1].title,/星期三）订单已重新定稿/);
  await worker.scheduled({},env);assert.equal(sent.length,5);
  members.delete('boss');add('pending','yu');add('finalized','fixturea');await worker.scheduled({},env);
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
  const initial=row(1,'finalized','fixturea','2026-12-31T14:59:58Z');
  const edit=row(2,'finalized','boss','2026-12-31T14:59:59Z');
  const reopen=row(3,'pending','yu','2026-12-31T15:00:00Z');
  const again=row(4,'finalized','yu','2026-12-31T15:00:01Z');
  const events=messages('count-year-end',[again,edit,initial,reopen]);
  assert.deepEqual(events.map(e=>[e.actor,e.title]),[
    ['fixturea','2026年12月31日（星期四）订单已定稿'],
    ['yu','2026年12月31日（星期四）订单已重新定稿']
  ]);
  assert.equal(new Set(events.map(e=>e.id)).size,2);
});

test('short summaries compare notified versions by sorted id, including fractions, units, additions and cancellations',()=>{
  const base={date:'2026-12-09',updatedByName:'大伟',units:{'kr:5':'个','kr:3':'箱','kr:4':'包'}};
  const row=(revision,orderStage,quantities,extras={})=>({...base,revision,orderStage,quantities,mutationId:String(revision),...extras});
  const history=[row(1,'finalized','1000,0,1000'),row(2,'finalized','1050,500,0'),row(3,'pending','1050,500,0'),row(4,'finalized','1050,500,0')];
  const [first,amend,again]=messages('fixture',history);
  assert.match(first.body,/大伟定稿，韩国食品 2 样/);
  assert.match(amend.body,/改了 3 项：生菜 1箱→1.05箱、新增蒜 0.5包、取消紫甘蓝 1个/);
  assert.ok(amend.amended);assert.equal(again.body,'大伟重新定稿，请查看最新订单。');
  const follow=(q,extras)=>messages('fixture',[...history,row(5,'pending',q),row(6,'finalized',q,extras)]).at(-1).body;
  assert.equal(follow('1050,500,0'),'大伟重新定稿，请查看最新订单。');
  assert.match(follow('1050,500,0',{units:{...base.units,'kr:4':'盒'}}),/0.5包→0.5盒/);
  assert.match(follow('1050,500,2000'),/新增.*2个/);
  // Malformed item data cannot be safely summarized, even as a re-confirmation.
  assert.deepEqual(messages('fixture',[...history,row(5,'pending',''),row(6,'finalized','')]),[first,amend,again]);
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

test('device-only remote diagnostics select one registered subscription and track independent receipts',async t=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));t.after(()=>sql.close());
  const db={prepare(q){const stmt=sql.prepare(q);let params=[];return {
    bind(...p){params=p;return this;},run(){return {meta:stmt.run(...params)};},first(){return stmt.get(...params);}};}};
  const {handleDeviceTest}=await import('./device-tests.mjs');
  const base='https://fcm.googleapis.com/fcm/send/',uid='tester';
  const sub={endpoint:base+'mine',keys:{p256dh:'synthetic-p256dh',auth:'synthetic-auth'}};
  const other={...sub,endpoint:base+'other'};
  for(const device of [sub,other])sql.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(device.endpoint,uid,JSON.stringify(device),'fixture');
  const sent=[];
  let status=201;
  async function call(path,body,owner=uid){
    const req=new Request('https://fixture.invalid'+path,{method:'POST',body:JSON.stringify(body)});
    return handleDeviceTest({req,path,env:{DB:db,VAPID_PUBLIC:'key'},uid:owner,
      valid:s=>s.endpoint.startsWith(base),reply:(status,json)=>({status,json}),
      send:async(s,msg,ttl)=>{sent.push({s,msg,ttl});return {status};}});
  }
  const start=(body,owner)=>call('/phone-test/start',body,owner);
  const check=id=>call('/phone-test/status',{id});
  const reset=()=>sql.prepare('UPDATE phone_tests SET started=started-61000').run();
  const id=crypto.randomUUID();
  const result=await start({id,subscription:sub,key:'key'});
  assert.equal(result.json.upstream,201);assert.equal(result.json.selection,'selected');
  assert.equal(result.json.received,null);assert.equal(sent.length,1);assert.equal(sent[0].s.endpoint,sub.endpoint);
  assert.ok(!JSON.stringify(result.json).includes('fcm/send'));assert.ok(!JSON.stringify(result.json).includes(sent[0].msg.test.token));
  assert.equal((await start({id,subscription:sub,key:'key'})).json.id,id);assert.equal(sent.length,1);
  assert.equal((await start({id:crypto.randomUUID(),subscription:sub})).status,429);
  assert.equal((await call('/phone-test/status',{id},'another')).status,404);
  const receipt=(stage,token,listed)=>call('/phone-test/receipt',{id,stage,token,listed},null);
  assert.equal((await receipt('received',crypto.randomUUID())).status,404);
  const {token}=sent[0].msg.test;
  assert.equal((await receipt('displayed',token,'yes')).status,204);
  assert.equal((await receipt('received',token)).status,204);
  assert.equal((await check(id)).json.display,'ok');
  assert.equal((await check(id)).json.seen,null);await receipt('seen',token);assert.ok((await check(id)).json.seen);
  sql.prepare('DELETE FROM devices WHERE endpoint=?').run(other.endpoint);
  assert.ok((await check(id)).json.received);
  for(const [body,owner,label] of [
    [{subscription:sub,key:'wrong'},uid,'key-mismatch'],[{subscription:null},uid,'missing'],
    [{subscription:sub},'another','unregistered'],[{subscription:{...sub,keys:{...sub.keys,auth:'wrong'}}},uid,'unregistered'],
    [{subscription:{...sub,endpoint:'https://unsupported.invalid/abc'}},uid,'invalid']
  ]){
    reset();const r=await start({id:crypto.randomUUID(),...body},owner);assert.equal(r.json.selection,label);
  }
  assert.equal(sent.length,1);
  for(status of [302,403,410,503]){
    reset();const r=await start({id:crypto.randomUUID(),subscription:sub});assert.equal(r.json.upstream,status);
    assert.equal(r.json.key_check,'unknown');assert.equal(r.json.received,null);
  }
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM deliveries').get().n,0);
  reset();const attempts=await Promise.all([1,2].map(()=>start({id:crypto.randomUUID(),subscription:sub})));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,429]);
});

test('shipping bundle encrypts an addressed probe; phone reports receipt, display and a real click in order',async t=>{
  const {hkdfSync,createDecipheriv}=await import('node:crypto');
  const {runInNewContext}=await import('node:vm');
  const runtime=(await import('./dist/worker.js')).default;
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const db={prepare(q){const st=sql.prepare(q);let a=[];return {bind(...p){a=p;return this},run(){return {meta:st.run(...a)}},first(){return st.get(...a)}}}};
  const vapid=createECDH('prime256v1');vapid.generateKeys();
  const env={DB:db,VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  const receiver=createECDH('prime256v1');receiver.generateKeys();const auth=randomBytes(16);
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/local-fixture',keys:{p256dh:receiver.getPublicKey('base64url'),auth:auth.toString('base64url')}};
  const origin='https://q414994573.github.io', host='https://ccx-order-notices.q414994573.workers.dev';
  const invoke=(path,data,uid)=>runtime.fetch(new Request(host+path,{method:'POST',headers:{Origin:origin,...(uid?{Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.x'}:{})},body:JSON.stringify(data)}),env);
  let message;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(String(url).includes('firestore.googleapis.com')&&String(url).endsWith('/members/fixture'))return Response.json({fields:{active:{booleanValue:true},role:{stringValue:'editor'}}});
    assert.equal(url,sub.endpoint);assert.equal(init.redirect,'manual');
    const bytes=Buffer.from(await new Response(init.body).arrayBuffer()),salt=bytes.subarray(0,16),start=21+bytes[20],sender=bytes.subarray(21,start);
    const info=Buffer.concat([Buffer.from('WebPush: info\0'),receiver.getPublicKey(),sender]);
    const ikm=hkdfSync('sha256',receiver.computeSecret(sender),auth,info,32);
    const derive=(alg,len)=>hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: '+alg+'\0'),len);
    const dec=createDecipheriv('aes-128-gcm',derive('aes128gcm',16),derive('nonce',12));
    dec.setAuthTag(bytes.subarray(-16));const raw=Buffer.concat([dec.update(bytes.subarray(start,-16)),dec.final()]);
    let end=raw.length-1;while(end>0&&raw[end]===0)end--;assert.equal(raw[end],2);message=JSON.parse(raw.subarray(0,end));
    return new Response(null,{status:201});
  });
  const id=crypto.randomUUID();
  assert.equal((await invoke('/phone-test/start',{id,subscription:sub})).status,403);
  assert.equal((await invoke('/subscribe',sub,'fixture')).status,204);
  const r=await (await invoke('/phone-test/start',{id,subscription:sub,key:env.VAPID_PUBLIC},'fixture')).json();
  assert.equal(r.received,null);assert.equal(r.upstream,201);assert.equal(message.test.id,id);
  const hooks={},stages=[];let displayed,failDisplay=false;
  runInNewContext(readFileSync(new URL('../ordering/phone-service.js',import.meta.url),'utf8'),{URL,AbortSignal,
    self:{registration:{scope:origin+'/fixture/',async showNotification(title,opt){if(failDisplay)throw Error('display unavailable');displayed={title,...opt};},async getNotifications(){return [displayed]}},addEventListener:(n,fn)=>hooks[n]=fn},
    clients:{matchAll:async()=>[],openWindow:async()=>{}},fetch:async(url,opt)=>{
      assert.equal(url,host+'/phone-test/receipt');const body=JSON.parse(opt.body);
      stages.push(body.stage);return invoke('/phone-test/receipt',body);
    }});
  let done;const waitUntil=p=>done=p;hooks.push({data:{json:()=>message},waitUntil});await done;
  const read=async()=> (await invoke('/phone-test/status',{id},'fixture')).json();
  assert.deepEqual(stages,['received','displayed']);assert.equal((await read()).listed,'yes');assert.equal((await read()).seen,null);
  hooks.notificationclick({notification:{...displayed,close(){}},waitUntil});await done;assert.ok((await read()).seen);
  assert.equal(sql.prepare('SELECT count(*) n FROM deliveries').get().n,0);
  // A fresh test can acknowledge receipt even if the display API rejects.
  sql.exec('UPDATE phone_tests SET started=started-60001');const next=crypto.randomUUID();
  await invoke('/phone-test/start',{id:next,subscription:sub},'fixture');failDisplay=true;
  hooks.push({data:{json:()=>message},waitUntil});await done;
  const failed=await (await invoke('/phone-test/status',{id:next},'fixture')).json();
  assert.ok(failed.received);assert.equal(failed.display,'error');assert.equal(failed.seen,null);
});

test('amend banners name up to three edits, count the remainder and ignore unchanged order lines',()=>{
 const units={'kr:3':'箱','kr:4':'包','kr:5':'桶','kr:6':'箱','kr:7':'包','kr:8':'箱'};
 const base={date:'2026-12-11',updatedBy:'yu',updatedByName:'于姐',units,revision:1,
  mutationId:'first',orderStage:'finalized',quantities:'1000,1000,1000,1000,0,0'};
 const save={...base,revision:2,mutationId:'save',units:{...units,'kr:3':'包'},quantities:'1000,500,0,2000,1000,0'};
 const same={...save,revision:3,mutationId:'unchanged'};
 const zeroUnit={...same,revision:4,mutationId:'unit-only',units:{...same.units,'kr:8':'个'}};
 const unitEvents=messages('count-x',[same,save,base,zeroUnit]);
 assert.match(unitEvents.at(-1).body,/改了 1 项：.*单位 箱→个（未订）/);
 const events=messages('count-x',[same,save,base]);
 assert.equal(events.length,2);assert.equal(events[1].actor,'yu');
 assert.match(events[1].body,/于姐改了 5 项：生菜 1箱→1包、蒜 1包→0.5包、取消.+，另有 2 项。/);
 assert.equal(events[1].id,'count-x/save');assert.match(events[1].title,/订单已修改$/);
});

test('catalogue amendments show the saved bean name and names for both new vegetables',()=>{
 const scan=ids=>{
  const units=Object.fromEntries(ids.map(id=>[id,id==='kr:65'?'단':id==='kr:66'?'봉':'包']));
  const row={date:'2026-12-11',orderStage:'finalized',updatedByName:'于姐',units};
  return messages('count-veg',[{...row,revision:1,mutationId:'first',quantities:ids.map(()=>0).join(',')},
   {...row,revision:2,mutationId:'second',quantities:ids.map(()=>1000).join(',')}]).at(-1).body;
 };
 assert.match(scan(['cn:87']),/新增豆角 1包/);
 const current=scan(['cn:87','kr:65','kr:66']);
 for(const line of ['冻豆角 1包','韭菜 1단','青阳辣椒 1봉'])assert.ok(current.includes(line),line);
});

test('first notice separates drinks from other goods in supplier order',()=>{
  const body=ids=>messages('fixture',[{revision:1,date:'2026-12-11',orderStage:'finalized',updatedByName:'甲',
    units:Object.fromEntries(ids.map(id=>[id,'箱'])),quantities:ids.map(()=>'1000').join(',')}])[0].body;
  assert.equal(body(['other:18']),'甲定稿，饮料 1 样。');
  assert.equal(body(['other:18','other:19','other:20','other:21','other:22','other:3','kr:4','cn:4']),
    '甲定稿，韩国食品 1 样、中国食品 1 样、其他商品 1 样、饮料 5 样。');
});

test('every current item and 360 mixed scope, actor and quantity combinations',async()=>{
  const {default:catalog}=await import('../current-order.json',{with:{type:'json'}});
  const keys=['韩国食品','中国食品','其他商品','饮料'];
  const drinkIds=new Set(['other:18','other:19','other:20','other:21','other:22']);
  const group=id=>drinkIds.has(id)?3:id.startsWith('kr:')?0:id.startsWith('cn:')?1:2;
  const ids=catalog.products.map(p=>p.id).sort();
  const units=Object.fromEntries(ids.map(id=>[id,'箱']));let n=0;
  function run(actor,qty){
    const counts=[0,0,0,0];
    qty.forEach((q,i)=>{if(q>0)counts[group(ids[i])]++});
    const parts=keys.map((k,i)=>counts[i]?k+' '+counts[i]+' 样':'').filter(Boolean);
    const [notice]=messages('fixture',[{date:'2026-12-11',orderStage:'finalized',revision:1,updatedByName:actor,updatedBy:actor,units,quantities:qty.join(',')}]);
    assert.equal(notice.actor,actor);
    assert.equal(notice.body,actor+'定稿，'+(parts.join('、')||'本单未订商品')+'。');
    n++;
  }
  for(const id of ids)run('甲',ids.map(other=>other===id?1000:0));
  for(let mask=1;mask<=15;mask++)for(const actor of ['甲','乙','丙'])for(let p=0;p<8;p++){
    run(actor,ids.map((id,i)=>(mask&(1<<group(id)))&&i%8<=p?(i+1)*13:0));
  }
  assert.equal(n,catalog.products.length+360);
});

function scanFixture(t){
  const sql=new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  t.after(()=>sql.close());
  let calls=0;
  const db={
    prepare(q){
      const s=sql.prepare(q);let values=[];
      return {
        bind(...args){values=args;return this;},
        execute(){return {meta:s.run(...values)};},
        run(){calls++;return this.execute();},
        all(){calls++;return {results:s.all(...values)};},
        first(){calls++;return s.get(...values);}
      };
    },
    batch(statements){
      calls++;
      sql.exec('BEGIN');
      try{
        const rows=statements.map(s=>s.execute());
        sql.exec('COMMIT');
        return rows;
      }catch(error){sql.exec('ROLLBACK');throw error;}
    }
  };
  const retries=()=>sql.prepare("SELECT name FROM state WHERE name GLOB 'order-scan:*' ORDER BY name").all().map(r=>r.name);
  return {db,sql,retries,calls:()=>calls};
}

test('scheduled scan isolates bad dates, missing timestamps and failed reads; repaired orders survive the overlap exactly once',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-09T10:00:00Z')});
  const {db,sql,retries}=scanFixture(t), vapid=createECDH('prime256v1'), phone=createECDH('prime256v1');
  phone.generateKeys();
  do{vapid.generateKeys();}while(vapid.getPrivateKey().length!==32);
  const env={DB:db,FIRESTORE_READER:JSON.stringify({client_email:'fixture@example.invalid',
    private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})}),
    VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  for(const uid of ['yu','boss']){
    const sub={endpoint:'https://fcm.googleapis.com/fcm/send/'+uid,keys:{p256dh:phone.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}};
    sql.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(sub.endpoint,uid,JSON.stringify(sub),new Date().toISOString());
  }
  t.mock.timers.tick(1000);
  const row={date:'2026-12-09',orderStage:'finalized',updatedAt:new Date().toISOString(),updatedBy:'yu',revision:'1',mutationId:'first'};
  const rows={
    'count-date':[{...row,date:'invalid'},{...row,orderStage:'pending',revision:'2',mutationId:'pending'},{...row,revision:'3',mutationId:'again'}],
    'count-time':[{...row,updatedAt:undefined}],
    'count-read':null,
    'count-ok':[row]
  };
  const asDoc=r=>({fields:Object.fromEntries(Object.entries(r).filter(([,v])=>v!==undefined)
    .map(([k,v])=>[k,{[k==='revision'?'integerValue':k==='updatedAt'?'timestampValue':'stringValue']:v}]))});
  const sent=[],reads=[];
  let discover=Object.keys(rows),offline=false,status=201;
  t.mock.method(globalThis,'fetch',async input=>{
    const u=new URL(input);
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
    if(u.pathname.endsWith(':runQuery'))return offline?new Response(null,{status:503}):
      Response.json(discover.map(id=>({document:{name:'fixture/orders/'+id}})));
    if(u.pathname.endsWith('/revisions')){
      const id=u.pathname.split('/').at(-2);
      reads.push(id);
      return rows[id]?Response.json({documents:rows[id].map(asDoc)}):new Response(null,{status:503});
    }
    if(u.pathname.endsWith('/members/boss'))return Response.json({fields:{active:{booleanValue:true},role:{stringValue:'editor'}}});
    if(u.hostname==='fcm.googleapis.com'){sent.push(u.pathname);return new Response(null,{status});}
    throw Error('Unmocked request');
  });
  const scan=()=>worker.scheduled({},env);
  const events=()=>sql.prepare('SELECT event FROM deliveries WHERE done=1 ORDER BY event').all().map(r=>r.event);
  const cursor=()=>sql.prepare("SELECT value FROM state WHERE name='cursor'").get()?.value;
  await scan();
  assert.deepEqual(retries(),['order-scan:count-date','order-scan:count-read','order-scan:count-time']);
  assert.deepEqual(events(),['count-date/again','count-ok/first']);
  assert.equal(cursor(),row.updatedAt);
  // Overlapping discovery must neither create duplicate retry keys nor send twice.
  t.mock.timers.tick(60000);await scan();assert.equal(sent.length,2);assert.equal(retries().length,3);
  discover=[];
  t.mock.timers.tick(60000);await scan();
  t.mock.timers.tick(60000);await scan();
  assert.equal(sent.length,2);
  assert.ok(Date.parse(cursor())-Date.parse(row.updatedAt)>120000);
  rows['count-date'][0]=row;rows['count-time']=[row];rows['count-read']=[row];
  for(let i=0;i<6;i++){
    reads.length=0;t.mock.timers.tick(60000);await scan();
    assert.ok(reads.length<=2,'background retries are bounded per minute');
  }
  assert.deepEqual(retries(),[]);
  assert.deepEqual(events(),['count-date/again','count-date/first','count-ok/first','count-read/first','count-time/first']);
  assert.deepEqual(sent,Array(5).fill('/fcm/send/boss'));
  // A failed journal write must leave the cursor intact and other orders eligible.
  const before=cursor();
  sql.exec("CREATE TRIGGER no_journal BEFORE INSERT ON state WHEN NEW.name GLOB 'order-scan:*' BEGIN SELECT RAISE(ABORT,'journal offline'); END;");
  rows['count-read']=null;
  rows['count-new']=[{...row,updatedAt:new Date().toISOString()}];
  discover=['count-read','count-new'];status=503;
  await assert.rejects(scan(),/journal offline/);
  assert.equal(cursor(),before);assert.equal(sent.length,6);
  // A failure of the discovery query does not suppress a pending provider retry.
  t.mock.timers.tick(100000);offline=true;status=201;
  await assert.rejects(scan(),/Upstream HTTP 503/);
  assert.equal(cursor(),before);assert.equal(sent.length,7);assert.ok(events().includes('count-new/first'));
});

test('a permanently broken order ages out without extending its own lifetime',async t=>{
  const {scanOrders}=await import('./scan-retry.mjs');
  const {db,retries}=scanFixture(t);
  const start=Date.parse('2026-12-09T10:00:00Z');
  const iso=ms=>new Date(start+ms).toISOString(), calls=[];
  const run=(ms,ids=[])=>scanOrders(db,ids,iso(ms-120000),iso(ms),async(id,lower)=>{calls.push([id,lower]);throw Error('bad order');});
  await run(0,['count-broken']);
  await run(50000);
  assert.equal(calls.length,1);
  await run(60000);
  assert.deepEqual(calls[1],['count-broken',iso(-120000)]);
  await run(8*60*60*1000);
  assert.equal(calls.length,2);assert.deepEqual(retries(),[]);
});

test('coffee keeps the other-goods category and the supplier unit on 150-item orders and amendments',async()=>{
  const {default:catalog}=await import('../catalog-v150.json',{with:{type:'json'}});
  const ids=catalog.products.map(p=>p.id).sort(), coffee='other:25';
  const item=catalog.products.find(p=>p.id===coffee);
  assert.equal(item.name,'커피');assert.equal(item.unit,'박스');
  const units=Object.fromEntries(ids.map(id=>[id,id===coffee?item.unit:'箱']));
  const row=(revision,n)=>({revision,orderStage:'finalized',date:'2026-12-17',mutationId:'coffee-'+revision,
    units,updatedByName:'于姐',quantities:ids.map(id=>id===coffee?n*1000:0).join(',')});
  const notices=messages('count-coffee',[row(1,1),row(2,2),row(3,0),row(4,3)]);
  assert.deepEqual(notices.map(n=>n.body),[
    '于姐定稿，其他商品 1 样。','于姐改了 1 项：咖啡 1박스→2박스。',
    '于姐改了 1 项：取消咖啡 2박스。','于姐改了 1 项：新增咖啡 3박스。'
  ]);
  const oldIds=ids.filter(id=>id!==coffee), legacy=revision=>({...row(revision,0),
    units:Object.fromEntries(oldIds.map(id=>[id,'箱'])),quantities:oldIds.map(id=>id==='kr:3'?1000*revision:0).join(',')});
  assert.equal(oldIds.length,149);
  assert.equal(messages('count-legacy',[legacy(1),legacy(2)])[1].body,'于姐改了 1 项：生菜 1箱→2箱。');
});

 test('151 item notices render the wet wipes name and unit on add, change and cancellation',async()=>{
  const {default:catalog}=await import('../catalog-v151-bag.json',{with:{type:'json'}});
  const ids=catalog.products.map(p=>p.id).sort(), id='kr:67';
  const units=Object.fromEntries(ids.map(k=>[k,k===id?'봉':'箱']));
  const row=(revision,n)=>({revision,orderStage:'finalized',date:'2026-12-17',mutationId:'wipes-'+revision,
   units,updatedByName:'于姐',quantities:ids.map(k=>k===id?n:0).join(',')});
  assert.deepEqual(messages('count-wipes',[row(1,1050),row(2,2000),row(3,0),row(4,1050)]).map(n=>n.body),[
   '于姐定稿，韩国食品 1 样。','于姐改了 1 项：湿巾 1.05봉→2봉。','于姐改了 1 项：取消湿巾 2봉。','于姐改了 1 项：新增湿巾 1.05봉。'
  ]);
 });

test('verified Korean orders keep both historical wipes units and announce kimchi changes in boxes',async()=>{
  const {default:core}=await import('../count-core.js');
  const {default:validator}=await import('../validator/check.cjs');
  const {default:bag}=await import('../catalog-v151-bag.json',{with:{type:'json'}});
  const {default:box}=await import('../catalog-v151.json',{with:{type:'json'}});
  const {default:current}=await import('../current-order.json',{with:{type:'json'}});
  for(const [catalog,id,name,unit] of [[bag,'kr:67','湿巾','봉'],[box,'kr:67','湿巾','박스'],[current,'kr:68','泡菜','박스']]){
    const orderId='count-notice-korean',date='2026-12-21';
    const rows=[1,2,0,3].map((quantity,i)=>{
      const draft=core.create(catalog,date,orderId);
      draft.scope=['kr'];
      for(const p of draft.catalog){
        if(!core.inScope(draft,p))continue;
        const order=p.id===id&&quantity>0;
        if(order)core.edit(draft,p.id,'quantity',String(quantity));
        core.finish(draft,p.id,!order);
      }
      draft.status='reviewed';
      const proof=validator.check({body:JSON.stringify(draft),stage:'finalized',localId:orderId,
        date,revision:i+1,mutationId:'test-korean-'+i});
      assert.equal(proof.units[id],unit);
      assert.equal(Object.hasOwn(proof.units,'kr:68'),catalog===current);
      return {...proof,orderStage:proof.stage,updatedBy:'yu',updatedByName:'于姐',updatedAt:date+'T02:00:0'+i+'Z'};
    });
    assert.deepEqual(messages(orderId,rows,()=>assert.fail('invalid Korean order')).map(n=>n.body),[
      '于姐定稿，韩国食品 1 样。','于姐改了 1 项：'+name+' 1'+unit+'→2'+unit+'。',
      '于姐改了 1 项：取消'+name+' 2'+unit+'。','于姐改了 1 项：新增'+name+' 3'+unit+'。'
    ]);
  }
});

test('8-hour expiry uses each commit independently across immediate calls, scans, retries and old delivery rows',async t=>{
  const now=Date.parse('2026-12-21T00:00:00Z'),ttl=8*60*60*1000;
  t.mock.timers.enable({apis:['Date'],now});
  const {db,sql}=scanFixture(t),vapid=createECDH('prime256v1'),phone=createECDH('prime256v1');
  do{vapid.generateKeys();}while(vapid.getPrivateKey().length!==32);
  phone.generateKeys();
  const env={DB:db,FIRESTORE_READER:JSON.stringify({client_email:'fixture@example.invalid',
    private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})}),
    VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  const stamp=age=>new Date(now-age).toISOString();
  const sub={endpoint:'https://web.push.apple.com/local-only',keys:{p256dh:phone.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}};
  sql.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(sub.endpoint,'boss',JSON.stringify(sub),stamp(3*ttl));
  const id='count-lifetime';
  const row=(version,age)=>({fields:{
    date:{stringValue:'2026-12-20'},orderStage:{stringValue:'finalized'},updatedAt:{timestampValue:stamp(age)},
    updatedBy:{stringValue:'yu'},revision:{integerValue:String(version)},mutationId:{stringValue:'r'+version},
    quantities:{stringValue:String(1000*version)},units:{mapValue:{fields:{'kr:3':{stringValue:'箱'}}}}
  }});
  const rows=[row(1,ttl),row(2,ttl-999),row(3,30250)];
  const sent=[],queries=[];
  let delay=0,status=201;
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const u=new URL(input);
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
    if(u.pathname.endsWith(':runQuery')){
      queries.push(JSON.parse(init.body).structuredQuery.where.fieldFilter.value.timestampValue);
      return Response.json([{document:{name:'fixture/orders/'+id}}]);
    }
    if(u.pathname.endsWith('/'+id+'/revisions'))return Response.json({documents:rows});
    if(u.pathname.includes('/members/')){
      if(u.pathname.endsWith('/boss'))t.mock.timers.tick(delay);
      return Response.json({fields:{active:{booleanValue:true},role:{stringValue:'editor'}}});
    }
    if(u.href===sub.endpoint){
      sent.push(Number(init.headers.ttl));
      return new Response(null,{status});
    }
    throw Error('Unexpected request');
  });
  const deliver=async n=>worker.fetch(new Request('https://fixture.invalid/finalized',{method:'POST',
    headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from('{"sub":"yu"}').toString('base64url')+'.x'},
    body:JSON.stringify({orderId:id,mutationId:'r'+n})}),env);
  const read=n=>sql.prepare('SELECT * FROM deliveries WHERE event=?').get(id+'/r'+n);
  const scan=()=>worker.scheduled({},env);
  assert.equal((await deliver(1)).status,204);
  assert.equal(read(1),undefined);
  assert.deepEqual(sent,[]);
  await scan();
  assert.equal(queries[0],stamp(ttl));
  assert.equal(read(1),undefined);
  assert.deepEqual(sent,[0,28769]);
  const fresh=JSON.parse(read(3).payload);
  assert.equal(fresh.revision,3);
  assert.equal(fresh.finalizedAt,stamp(30250));
  assert.equal(fresh.expires,now-30250+ttl);
  assert.equal(fresh.tag,id+'/amend-r3');
  assert.equal((await deliver(2)).status,204);
  assert.deepEqual(sent,[0,28769]);
  // A pre-upgrade 24-hour job and an untraceable payload may not restart the clock.
  const legacy=(n,finalizedAt)=>sql.prepare('INSERT INTO deliveries(endpoint,event,payload) VALUES(?,?,?)')
    .run(sub.endpoint,id+'/r'+n,JSON.stringify({title:'old',body:'old',tag:id+'/r'+n,finalizedAt,expires:now+2*ttl}));
  legacy(4,stamp(ttl));legacy(5,undefined);
  await scan();
  assert.deepEqual(sent,[0,28769]);
  assert.equal(read(4).done,2);assert.equal(read(5).done,2);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM order_receipts').get().n,2);
  // Membership lookup can cross the boundary. Stop before recording a send.
  legacy(6,stamp(ttl-500));delay=500;
  await scan();
  assert.equal(read(6).done,2);
  assert.deepEqual(sent,[0,28769]);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM order_receipts').get().n,2);
  // A retry in the new window is capped to the original deadline, not 8 hours after the attempt.
  legacy(7,stamp(ttl-30000));delay=1000;status=503;
  await scan();
  assert.deepEqual(sent,[0,28769,28]);
  assert.equal(read(7).lease,now+30000);
  t.mock.timers.tick(now+30000-Date.now());status=201;
  await scan();
  assert.equal(read(7).done,2);
  assert.deepEqual(sent,[0,28769,28]);
});

async function backlogFixture(t,receivers){
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T04:58:30Z')});
  const {db,sql,retries,calls}=scanFixture(t),vapid=createECDH('prime256v1'),phone=createECDH('prime256v1');
  do{vapid.generateKeys();}while(vapid.getPrivateKey().length!==32);
  phone.generateKeys();
  const env={DB:db,FIRESTORE_READER:JSON.stringify({client_email:'fixture@example.invalid',
    private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})}),
    VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:fixture@example.invalid'};
  const sent=[],rows=[],id='count-budget',date='2026-12-21';
  for(let i=0;i<=receivers;i++){
    const uid=i===0?'dawei':i%2?'yu':'boss';
    const endpoint=(uid==='boss'?'https://fcm.googleapis.com/fcm/send/':'https://web.push.apple.com/')+i;
    const sub={endpoint,keys:{p256dh:phone.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}};
    sql.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(endpoint,uid,JSON.stringify(sub),new Date().toISOString());
  }
  const {default:core}=await import('../count-core.js');
  const {default:catalog}=await import('../current-order.json',{with:{type:'json'}});
  const draft=core.create(catalog,date,'count-archive');
  const state={status:201,broken:false};
  const str=stringValue=>({stringValue});
  t.mock.method(globalThis,'fetch',async input=>{
    const u=new URL(input);
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
    if(u.pathname.endsWith('/sharedCounts/current'))return Response.json({fields:{
      localId:str(draft.id),orderId:str(draft.id),date:str(date),mutationId:str('budget-draft'),
      stage:str('draft'),revision:{integerValue:'1'},body:str(JSON.stringify(draft))}});
    if(u.pathname.endsWith(':runQuery'))return Response.json([id,...(state.broken?['count-missing']:[])].map(key=>({document:{name:'fixture/orders/'+key}})));
    if(u.pathname.endsWith('/count-missing/revisions'))return new Response(null,{status:503});
    if(u.pathname.endsWith('/'+id+'/revisions'))return Response.json({documents:rows});
    if(u.pathname.includes('/members/'))return Response.json({fields:{active:{booleanValue:true},role:str('editor')}});
    if(['web.push.apple.com','fcm.googleapis.com'].includes(u.hostname)){
      sent.push(u.pathname.split('/').pop());return new Response(null,{status:state.status});
    }
    throw Error('Unexpected request');
  });
  function add(){
    const n=String(rows.length+1);
    rows.push({fields:{revision:{integerValue:n},mutationId:str('m'+n),orderStage:str('finalized'),date:str(date),
      updatedBy:str('dawei'),updatedAt:{timestampValue:new Date().toISOString()},quantities:str(n+'000'),
      units:{mapValue:{fields:{'kr:3':str('箱')}}}}});
  }
  async function notify(){
    const before=calls();
    const res=await worker.fetch(new Request('https://fixture.invalid/finalized',{method:'POST',
      headers:{Origin:'https://q414994573.github.io',Authorization:'Bearer x.'+Buffer.from('{"sub":"dawei"}').toString('base64url')+'.x'},
      body:JSON.stringify({orderId:id,mutationId:'m'+rows.length})}),env);
    assert.equal(res.status,204);
    assert.ok(calls()-before<=50,'immediate delivery exceeded D1 Free');
  }
  async function scan(){
    const before=calls(),pending=[];
    try{await worker.scheduled({scheduledTime:Date.now()},env,{waitUntil:p=>pending.push(p)});}
    finally{await Promise.all(pending);}
    const total=calls()-before;
    t.diagnostic('D1 calls including archive and cleanup: '+total);
    assert.ok(total<=50,'scheduled delivery exceeded D1 Free');
  }
  return {sql,sent,add,notify,scan,state,retries};
}

test('six edits, two offline providers: retry all twelve within D1 Free even during archive recovery and hourly cleanup',async t=>{
  const {sql,sent,add,notify,scan,state,retries}=await backlogFixture(t,2);
  state.status=503;
  for(let i=0;i<6;i++){add();await notify();}
  assert.equal(sent.length,12);
  assert.equal(sql.prepare('SELECT count(*) n FROM order_receipts WHERE upstream=503').get().n,12);
  state.status=201;state.broken=true;
  // Force the largest archive path including its fallback write.
  sql.exec(`INSERT INTO state VALUES('archive-error','fixture');
    CREATE TRIGGER archive_busy BEFORE DELETE ON state WHEN OLD.name='archive-error'
    BEGIN SELECT RAISE(ABORT,'archive busy'); END;
    INSERT INTO phone_tests(id,uid,started,selection,key_check,receipt_hash) VALUES('expired','yu',0,'fixture','unknown','fixture');`);
  t.mock.timers.tick(90000);
  await scan();
  assert.deepEqual(retries(),['order-scan:count-missing']);
  assert.equal(sql.prepare('SELECT count(*) n FROM verified_counts').get().n,1);
  assert.equal(sql.prepare('SELECT count(*) n FROM phone_tests').get().n,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM order_receipts WHERE upstream=201').get().n,12);
  assert.equal(sql.prepare('SELECT count(*) n FROM deliveries WHERE done=1 AND json_extract(payload,\'$.attempts\')=2').get().n,12);
  assert.deepEqual(sent.sort(),[...Array(12).fill('1'),...Array(12).fill('2')]);
  sql.exec('DROP TRIGGER archive_busy');
  await scan();assert.equal(sent.length,24);
});

test('scheduled overflow is durable, balanced by device and drained in order across minutes',async t=>{
  const {sql,sent,add,scan}=await backlogFixture(t,5);
  for(let i=0;i<6;i++)add();
  for(let i=0;i<3;i++){
    await scan();
    assert.equal(sent.length,Math.min((i+1)*12,30));
    for(let device=1;device<=5;device++){
      const events=sql.prepare("SELECT event FROM deliveries WHERE endpoint LIKE ? AND done=1 ORDER BY rowid").all('%/'+device);
      assert.ok(events.length>=Math.floor(sent.length/5));
      assert.deepEqual(events.map(e=>e.event),Array.from({length:events.length},(_,j)=>'count-budget/m'+(j+1)));
    }
    t.mock.timers.tick(60000);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM deliveries WHERE done=1').get().n,30);
  await scan();assert.equal(sent.length,30);
});

test('immediate delivery retains its 15 endpoint fan-out, then the scanner only sends the remainder',async t=>{
  const {sent,add,notify,scan}=await backlogFixture(t,16);
  add();await notify();assert.equal(sent.length,15);
  await scan();assert.equal(sent.length,16);assert.equal(new Set(sent).size,16);assert.ok(!sent.includes('0'));
});

test('failed queue batch keeps the retry journal and shared cursor until the complete queue is durable',async t=>{
  const {sql,sent,add,scan,retries}=await backlogFixture(t,2);
  add();add();
  const old=new Date(Date.now()-60000).toISOString();
  sql.prepare("INSERT INTO state VALUES('cursor',?)").run(old);
  sql.prepare("INSERT INTO state VALUES('order-scan:count-budget',?)")
    .run(JSON.stringify({due:Date.now(),since:old,until:Date.now()+600000,attempt:1}));
  sql.exec(`CREATE TRIGGER queue_busy BEFORE INSERT ON deliveries WHEN NEW.event='count-budget/m2'
    BEGIN SELECT RAISE(ABORT,'queue busy'); END;`);
  await assert.rejects(scan(),/queue busy/);
  assert.deepEqual(retries(),['order-scan:count-budget']);
  assert.equal(sql.prepare("SELECT value FROM state WHERE name='cursor'").get().value,old);
  assert.equal(sql.prepare('SELECT count(*) n FROM deliveries').get().n,0);
  sql.exec('DROP TRIGGER queue_busy');
  await scan();assert.deepEqual(retries(),[]);assert.equal(sent.length,4);
});

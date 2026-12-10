const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const assert=require('node:assert/strict'),fs=require('node:fs'),{createECDH,randomBytes,generateKeyPairSync}=require('node:crypto');
(async()=>{
 const origin='https://q414994573.github.io';
 const device=createECDH('prime256v1'),vapid=createECDH('prime256v1');device.generateKeys();vapid.generateKeys();
 let posts=0,redirectNext=false;
 let mutation='synthetic-final',providerGate=null;
 const actor='colleague';
 const reader=JSON.stringify({private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}),client_email:'fixture@example.invalid'});
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-01-01',script:fs.readFileSync(require.resolve('./dist/worker.js'),'utf8'),
   d1Databases:['DB'],bindings:{FIRESTORE_READER:reader,VAPID_PUBLIC:vapid.getPublicKey('base64url'),VAPID_PRIVATE:vapid.getPrivateKey('base64url'),VAPID_SUBJECT:'mailto:test@example.invalid'},
   outboundService:async req=>{
    const u=new URL(req.url);
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture-reader',expires_in:3600});
    if(u.hostname==='firestore.googleapis.com'&&u.pathname.endsWith('/count-synthetic/revisions')){
      const fields={revision:{integerValue:'1'},date:{stringValue:'2026-12-10'},orderStage:{stringValue:'finalized'},
        updatedAt:{timestampValue:new Date().toISOString()},mutationId:{stringValue:mutation},updatedBy:{stringValue:actor}};
      return Response.json({documents:[{fields}]});
    }
    if(u.hostname==='firestore.googleapis.com'&&['fixture','second',actor].some(uid=>u.pathname.endsWith('/members/'+uid)))return Response.json({fields:{active:{booleanValue:true},role:{stringValue:'editor'}}});
    if(providerGate && ['web.push.apple.com','fcm.googleapis.com'].includes(u.hostname)){
      providerGate.calls.push(u.hostname);
      if(u.hostname===providerGate.slow){providerGate.entered.resolve();await providerGate.release.promise;}
      else providerGate.fast.resolve();
      return new Response(null,{status:201});
    }
    if(u.hostname==='fcm.googleapis.com'&&u.pathname==='/fcm/send/local-device'){assert.equal(req.method,'POST');posts++;return redirectNext?Response.redirect('https://redirect.invalid/',302):new Response(null,{status:201});}
    throw Error('Unexpected network access, only local fixtures allowed');
   }}));
 try{
   const db=await mf.getD1Database('DB');
   for(const statement of fs.readFileSync(require.resolve('./schema.sql'),'utf8').split(';').filter(x=>x.trim()))await db.prepare(statement).run();
   const host='https://edge.invalid',headers={Origin:origin,Authorization:'Bearer x.'+Buffer.from('{"sub":"fixture"}').toString('base64url')+'.x','Content-Type':'application/json'};
   const post=(p,body)=>mf.dispatchFetch(host+p,{method:'POST',headers,body:JSON.stringify(body)});
   const sub={endpoint:'https://fcm.googleapis.com/fcm/send/local-device',keys:{p256dh:device.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}};
   assert.equal((await post('/subscribe',sub)).status,204);
   const id=crypto.randomUUID();
   const r=await post('/phone-test/start',{id,subscription:sub,key:vapid.getPublicKey('base64url')});
   assert.equal(r.status,200);const row=await r.json();assert.equal(row.upstream,201);assert.equal(row.received,null);assert.equal(row.selection,'selected');
   assert.equal((await post('/phone-test/start',{id:crypto.randomUUID(),subscription:sub})).status,429);
   assert.equal((await post('/phone-test/start',{id,subscription:sub})).status,200);assert.equal(posts,1);
   const stored=await db.prepare('SELECT id, received, provider FROM phone_tests WHERE id=?').bind(id).first();
   assert.equal(stored.provider,'fcm.googleapis.com');assert.equal(stored.received,null);
   assert.equal((await db.prepare('SELECT count(*) n FROM deliveries').first()).n,0);
   await db.prepare('UPDATE phone_tests SET started=started-61000 WHERE id=?').bind(id).run();
   redirectNext=true;
   const redirect=await post('/phone-test/start',{id:crypto.randomUUID(),subscription:sub});
   assert.equal((await redirect.json()).upstream,302);assert.equal(posts,2);
   redirectNext=false;
   const before=posts;
   const event=await mf.dispatchFetch(host+'/finalized',{method:'POST',headers:{...headers,Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:actor})).toString('base64url')+'.x'},body:JSON.stringify({orderId:'count-synthetic',mutationId:mutation})});
   assert.equal(event.status,204);
   const delivery=await db.prepare('SELECT done FROM deliveries WHERE event=?').bind('count-synthetic/'+mutation).first();
   assert.equal(delivery.done,1);assert.equal(posts-before,1);
   const apple={...sub,endpoint:'https://web.push.apple.com/local-device'};
   await db.prepare('INSERT INTO devices VALUES(?,?,?,?)').bind(apple.endpoint,'second',JSON.stringify(apple),'2026-01-01').run();
   for(const slow of ['fcm.googleapis.com','web.push.apple.com']){
     mutation='independent-'+slow.replaceAll('.','-');
     providerGate={slow,entered:Promise.withResolvers(),release:Promise.withResolvers(),fast:Promise.withResolvers(),calls:[]};
     const send=()=>mf.dispatchFetch(host+'/finalized',{method:'POST',headers:{...headers,Authorization:'Bearer x.'+Buffer.from(JSON.stringify({sub:actor})).toString('base64url')+'.x'},body:JSON.stringify({orderId:'count-synthetic',mutationId:mutation})});
     const first=send();
     let timer;
     try{
       await Promise.race([Promise.all([providerGate.entered.promise,providerGate.fast.promise]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('second provider waited for '+slow)),3000);})]);
       const overlap=send();
       providerGate.release.resolve();
       assert.deepEqual((await Promise.all([first,overlap])).map(r=>r.status),[204,204]);
       assert.deepEqual(providerGate.calls.sort(),['fcm.googleapis.com','web.push.apple.com']);
       const completed=await db.prepare('SELECT count(*) n FROM deliveries WHERE event=? AND done=1').bind('count-synthetic/'+mutation).first();
       assert.equal(completed.n,2);
     }finally{clearTimeout(timer);providerGate.release.resolve();await first;}
   }
   assert.equal((await mf.dispatchFetch(host+'/order-history',{method:'POST',headers:{Origin:origin}})).status,403);
   assert.equal((await post('/order-history',{})).status,503);
   await db.prepare('INSERT INTO legacy_order_history VALUES(?,?)').bind('2026-10-18',JSON.stringify({demo:[0,7]})).run();
   const history=await post('/order-history',{});
   assert.equal(history.headers.get('Cache-Control'),'no-store');
   assert.deepEqual(await history.json(),{day:'2026-10-18',amounts:{demo:[0,7]}});
   console.log('PASS two slow-provider directions, concurrent duplicate finalized requests, and private archive permissions');
   console.log('PASS isolated finalized order reached its mock push provider once');
   console.log('PASS local workerd + D1: schema creation, device registration, one targeted encrypted request, idempotency, rate limit, no device receipt, no order delivery.');
 }finally{await mf.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});

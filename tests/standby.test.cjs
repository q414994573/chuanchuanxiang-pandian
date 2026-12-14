const {test}=require('node:test'),assert=require('node:assert/strict');
const {run,check}=require('../ops/check-sites.cjs');
const base='https://ccx-standby-414994573.pages.dev';
test('only same-site authenticated order operations are relayed',async()=>{
 const {handle}=await import('../ops/standby.mjs');
 for(const path of ['/validate-count','/finalized','/order-history']){
  const req=new Request(base+'/bridge'+path,{method:'POST',headers:{Origin:base,Authorization:'Bearer fixture',Cookie:'omit'},body:'{}'});
  const r=await handle(req,{},async(url,opts)=>{
   assert.equal(url,'https://ccx-order-notices.q414994573.workers.dev'+path);
   assert.equal(opts.headers.get('Authorization'),'Bearer fixture');
   assert(!opts.headers.has('Cookie'));assert.equal(opts.redirect,'manual');
   assert.equal(await new Response(opts.body).text(),'{}');
   return Response.json({ok:true});
  });
  assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');
 }
});
for(const [route,origin,token,status] of [['/subscribe',base,true,404],['/unsubscribe',base,true,404],['/validate-count','https://unrelated.invalid',true,403],['/finalized',base,false,401],['/order-history?x=1',base,true,403]]){
 test('standby rejects '+route+' '+status,async()=>{
  let calls=0;
  const r=await (await import('../ops/standby.mjs')).handle(new Request(base+'/bridge'+route,{method:'POST',headers:{Origin:origin,Authorization:token?'Bearer mock':''}}),{},()=>calls++);
  assert.equal(r.status,status);assert.equal(calls,0);
 });
}
test('empty 200, wrong hash, wrong MIME and service errors fail; transient outages retry',async()=>{
 const row={url:base+'/',sha:require('node:crypto').createHash('sha256').update('ok').digest('hex')};
 for(const r of [new Response(''),new Response('invalid'),new Response('ok'),new Response(null,{status:503})])await assert.rejects(check(row,async()=>r));
 let n=0;
 assert.deepEqual(await run([row],async()=>++n<3?new Response(''):new Response('ok',{headers:{'Content-Type':'text/html'}}),async()=>{}),[]);
 assert.equal(n,3);assert.equal((await run([row],async()=>new Response(''),async()=>{})).length,1);
});
test('standby never follows a redirect or passes through a Location header',async()=>{
 const {handle}=await import('../ops/standby.mjs');
 const r=await handle(new Request(base+'/bridge/health'),{},async(_,o)=>{
  assert.equal(o.redirect,'manual');return Response.redirect('https://example.invalid/');
 });
 assert.equal(r.status,502);assert(!r.headers.has('Location'));
});

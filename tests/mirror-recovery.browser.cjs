'use strict';
// Separate loopback origins, no real Firebase sessions, orders or push traffic.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),{once}=require('node:events');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium',pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-mirror-')),out=path.join(dir,'standby');
require('../ops/standby.cjs')(out);
const files=new Set([...require('../scripts/site-files.cjs')]);
const mime={html:'text/html;charset=utf-8',js:'application/javascript',css:'text/css',png:'image/png',json:'application/json',webmanifest:'application/manifest+json',jpg:'image/jpeg'};
const worker=fs.readFileSync('ordering/phone-service.js','utf8');
const manifest=JSON.parse(worker.match(/^const shellManifest=(.*);$/m)[1]);
const digests=new Set(Object.values(manifest.digests));
const origin=s=>'http://127.0.0.1:'+s.address().port;
let mode='healthy',requests=[];
const mirror=http.createServer((req,res)=>{
 requests.push({url:req.url,cookie:req.headers.cookie,auth:req.headers.authorization,ref:req.headers.referer,method:req.method});
 const sha=req.url.match(/^\/recovery\/([a-f0-9]{64})\.bin$/)?.[1];
 if(!digests.has(sha))return res.writeHead(404).end();
 if(mode!=='cors')res.setHeader('Access-Control-Allow-Origin',origin(main));
 res.setHeader('Cache-Control','no-store');
 if(mode==='corrupt')return res.end('wrong version');
 if(mode==='both')return res.writeHead(503).end();
 res.end(fs.readFileSync(path.join(out,req.url)));
});
const main=http.createServer((req,res)=>{
 if(req.url==='/ordering/seed.html')return res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<!doctype html><title>Setup</title>');
 const file=new URL(req.url,'http://localhost').pathname.slice(1).replace(/\/$/,'/index.html');
 if(!files.has(file))return res.writeHead(404).end();
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type',mime[file.split('.').pop()]||'application/octet-stream');
 if(file==='ordering/phone-service.js')return res.end(worker.replace("const mirrorOrigin='https://ccx-standby-414994573.pages.dev'","const mirrorOrigin='"+origin(mirror)+"'"));
 if(mode==='empty')return res.end('');
 if(mode==='wrong')return res.end('wrong build');
 if(mode!=='healthy')return res.writeHead(503).end();
 res.end(fs.readFileSync(file));
});
(async()=>{
 let browser;
 try{
  for(const server of [main,mirror]){server.listen(0,'127.0.0.1');await once(server,'listening');}
  browser=await pw[engine].launch({headless:true});
  // Neither a prior repair nor the last document's memory cache may satisfy
  // a different outage. Install the real worker without loading the app yet.
  for(const [phase,missing] of [['down','none'],['down','index.html'],['empty','preview.bundle.js'],['wrong','firebase-config.json'],['down','all'],['corrupt','preview.bundle.js'],['both','index.html'],['cors','index.html'],['healthy','all']]){
   mode='healthy';
   const ctx=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
   await ctx.route('**/*',r=>[origin(main),origin(mirror)].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
   const p=await ctx.newPage(),url=origin(main)+'/ordering/';
   await p.goto(url+'seed.html');
   await p.evaluate(async()=>{
    await navigator.serviceWorker.register('./phone-service.js');
    await navigator.serviceWorker.ready;
    localStorage.setItem('fixture-draft','qty-2');
   });
   await p.reload();
   await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
   mode=phase;requests=[];
   const removed=await p.evaluate(async({missing,version})=>{
    const c=await caches.open('ccx-ordering-opening-'+version);
    const dropped=[];
    for(const key of await c.keys())if(missing==='all'||key.url.includes(missing)){
     if(!await c.delete(key)||await c.match(key))throw Error('Could not remove '+key.url);
     dropped.push(key.url);
    }
    return dropped;
   },{missing,version:manifest.version});
   assert.equal(removed.length,missing==='none'?0:missing==='all'?Object.keys(manifest.digests).length:1,phase+' '+missing);
   const dest=url+'?check=isolated';
   await p.goto(dest,{waitUntil:'commit'});
   const blocked=['corrupt','both','cors'].includes(mode);
   if(blocked){await p.getByText('打开独立备用站',{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await p.locator('#app').count(),0);}
   else{
    await p.locator('#login input[name=account]').waitFor({timeout:15000});
    await p.locator('#login input[type=password]').waitFor({timeout:15000});
    await p.locator('#login button[type=submit]').waitFor({timeout:15000});
    assert.equal(p.url(),dest);
   }
   assert.equal(await p.evaluate(()=>localStorage.getItem('fixture-draft')),'qty-2');
   if(missing==='none'||phase==='healthy')assert.equal(requests.length,0);
   else{
    const target=missing==='all'?'index.html':missing;
    const ref=Object.keys(manifest.digests).find(key=>key.includes(target));
    assert(ref&&requests.some(r=>r.url==='/recovery/'+manifest.digests[ref]+'.bin'),phase+' did not request '+target+' from the mirror');
   }
   for(const r of requests){
    assert.match(r.url,/^\/recovery\/[a-f0-9]{64}\.bin$/);
    assert.equal(r.method,'GET');assert(!r.auth&&!r.cookie&&!r.ref);
   }
   console.log(engine,phase,missing,requests.length,blocked?'safe stop':'usable');
   await ctx.close();
  }
 }finally{
  await browser?.close();main.close();mirror.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});

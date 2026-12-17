// Exercise the real status handler and the built service worker on loopback.
// Never register a worker on a shop URL or use a signed-in browser profile.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const src=read('redesign-preview/preview.js');
const start=src.indexOf('function checkOfflineShell('),end=src.indexOf("document.addEventListener('input',",start);
assert(start>0&&end>start);
const code=src.slice(start,end);
const worker=read('ordering/phone-service.js');
const manifest=JSON.parse(worker.match(/const shellManifest=(.*);/)[1]);
const fixture='<details id="ccx-health"><summary>检查</summary><p id="cache-health"></p></details>';
const assets=new Map(Object.keys(manifest.digests).map(p=>{
 const u=new URL(p,'http://localhost/ordering/index.html');
 return [u.pathname+u.search,path.join(root,u.pathname)];
}));
let movieRequests=0,offline=false,bundleRequests=0;
const bundle=[...assets.keys()].find(u=>u.includes('/preview.bundle.js?'));
const movie=fs.readFileSync(path.join(root,'ordering/intro/a.mp4'));
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/ordering/intro/')){
  movieRequests++;
  res.setHeader('Cache-Control','no-store');
  if(offline||req.url!=='/ordering/intro/a.mp4')return res.writeHead(503).end();
  return res.writeHead(200,{'Content-Type':'video/mp4'}).end(movie);
 }
 if(req.url==='/ordering/check.html'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(fixture);}
 if(req.url==='/ordering/phone-service.js'){res.setHeader('Content-Type','application/javascript');return res.end(worker);}
 if(req.url===bundle){
  bundleRequests++;
  res.setHeader('Cache-Control','no-store');
  if(offline)return res.writeHead(503).end();
 }
 if(assets.has(req.url))return res.end(fs.readFileSync(assets.get(req.url)));
 res.writeHead(404);res.end();
});
(async()=>{
 const browser=await pw[engine].launch({headless:true}),cases=[],errors=[];
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/ordering/check.html');
  await page.addScriptTag({content:code});
  async function close(){
   // A close increments the same counter. Wait for that event before taking
   // the baseline used to distinguish the next open from the previous one.
   const before=await page.evaluate(()=>healthRequest);
   await page.click('summary');
   await page.waitForFunction(n=>healthRequest>n&&!document.querySelector('#ccx-health').open,before);
  }
  async function check(){
   // On reopening, the previous successful text survives until toggle fires.
   // Require a new check, not an old result sampled between click and toggle.
   const before=await page.evaluate(()=>healthRequest);
   await page.click('summary');
   await page.waitForFunction(n=>healthRequest>n&&document.querySelector('#ccx-health').open&&
    document.querySelector('#cache-health').textContent.includes('资源完整'),before,{timeout:12000});
   const text=await page.locator('#cache-health').innerText();
   assert(text.includes(manifest.version));
   assert(await page.locator('[data-storage-estimate]').count()<=1);
   return text;
  }
  await page.evaluate(async()=>{await navigator.serviceWorker.register('./phone-service.js');await navigator.serviceWorker.ready;});
  const first=await check();
  if(!await page.evaluate(()=>!!navigator.serviceWorker.controller))assert.match(first,/重开后生效/);
  cases.push('first visit with newly activated worker');
  await close();await check();
  await page.waitForFunction(async()=>!navigator.storage?.estimate||!(await navigator.storage.estimate()).quota||
   document.querySelectorAll('[data-storage-estimate]').length===1);
  cases.push('one estimate after reopening');
  await page.reload();await page.addScriptTag({content:code});
  assert(await page.evaluate(()=>!!navigator.serviceWorker.controller));
  assert.doesNotMatch(await check(),/重开后生效/);
  cases.push('controlled page');
  assert.equal(movieRequests,0,'worker installation never downloads movies');
  // Damage a copy of the program that contains all twelve keypad clips.
  // Do not rely on a successful online fetch as evidence of durable repair.
  const name='ccx-ordering-opening-'+manifest.version;
  const expected=fs.statSync(assets.get(bundle)).size;
  await close();
  await page.evaluate(async({name,bundle})=>{
   await (await caches.open(name)).put(bundle,new Response('broken'));
  },{name,bundle});
  const prior=bundleRequests;
  await page.click('summary');
  await page.waitForFunction(()=>document.querySelector('#cache-health').textContent.includes('资源未齐'));
  assert.equal(bundleRequests,prior,'diagnosis stays local');
  const readBundle=()=>page.evaluate(async url=>(await (await fetch(url,{cache:'no-store'})).arrayBuffer()).byteLength,bundle);
  assert.equal(await readBundle(),expected);
  await page.waitForFunction(async({name,bundle,expected})=>{
   const stored=await (await caches.open(name)).match(bundle);
   return stored&&(await stored.arrayBuffer()).byteLength===expected;
  },{name,bundle,expected});
  assert.equal(bundleRequests,prior+1);
  await close();await check();
  cases.push('corrupt program detected and repaired from the matching version');
  const readRange=(file,range)=>page.evaluate(async({file,range})=>{
   const r=await fetch('./intro/'+file+'.mp4',{headers:{Range:range}});
   return [r.status,r.headers.get('content-range'),[...new Uint8Array(await r.arrayBuffer())].slice(0,4)];
  },{file,range});
  assert.deepEqual(await readRange('a','bytes=0-1'),[206,'bytes 0-1/'+movie.length,[...movie.subarray(0,2)]]);
  assert.equal(movieRequests,1);
  await page.waitForFunction(async()=>!!await (await caches.open('ccx-intro-media-v1')).match('./intro/a.mp4'));
  offline=true;
  assert.equal(await readBundle(),expected);
  assert.equal(bundleRequests,prior+1);
  cases.push('repaired keypad program is available without another request');
  assert.deepEqual(await readRange('a','bytes=4-7'),[206,'bytes 4-7/'+movie.length,[...movie.subarray(4,8)]]);
  assert.equal(movieRequests,1);
  assert.equal((await readRange('b','bytes=0-1'))[0],503);
  await close();await check();
  cases.push('verified optional video seeks offline and a missing video does not invalidate the app');
  assert.deepEqual(errors,[]);
  const report={engine,browserVersion:browser.version(),passed:cases.length,failed:0,cases,errors};
  if(process.env.CCX_BROWSER_OUTPUT){
   fs.mkdirSync(process.env.CCX_BROWSER_OUTPUT,{recursive:true});
   fs.writeFileSync(path.join(process.env.CCX_BROWSER_OUTPUT,'cache-health-report.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

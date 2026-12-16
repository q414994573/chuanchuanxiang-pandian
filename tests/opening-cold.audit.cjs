// Persistent browser profiles, no login and no production connections.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
(async()=>{
const manifest=JSON.parse(fs.readFileSync('ordering/phone-service.js','utf8').match(/const shellManifest=(.*);/)[1]);
const shell='ccx-ordering-opening-'+manifest.version,count=Object.keys(manifest.digests).length;
let denyHTML=false;const server=http.createServer(async(req,res)=>{
 const f=new URL(req.url,'http://localhost').pathname.replace(/^\//,'').replace(/\/$/,'/index.html');
 const disk=path.join(root,f);
 if(denyHTML&&f!=='ordering/phone-service.js'){res.statusCode=503;return res.end('network unavailable');}
 if(f==='ordering/index.html')res.setHeader('Cache-Control','no-store');
 if(f==='ordering/index.html')await new Promise(r=>setTimeout(r,850));
 if(f.endsWith('preview.bundle.js'))await new Promise(r=>setTimeout(r,2400));
 if(!disk.startsWith(root+'/')||!fs.existsSync(disk)||!fs.statSync(disk).isFile()){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',({html:'text/html',mp4:'video/mp4',png:'image/png',css:'text/css',js:'application/javascript',webmanifest:'application/manifest+json'})[f.split('.').pop()]||'application/json');
 res.end(fs.readFileSync(disk));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/ordering/';
try{for(const [engine,width,height] of [['webkit',393,852],['webkit',440,956],['chromium',360,880]]){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-cold-'));
 for(const run of ['first','relaunch']){
 denyHTML=run==='relaunch';const ctx=await pw[engine].launchPersistentContext(dir,{headless:true,isMobile:true,viewport:{width,height}});try{
 const page=ctx.pages()[0]||await ctx.newPage();
 await page.addInitScript(()=>{
  window.trace=[];
  window.addEventListener('ccx-opening-done',()=>window.opened=performance.now());
  function frame(t){
   const el=document.querySelector('#ccx-welcome');
   if(el&&el.dataset.film)window.trace.push([t,el.dataset.film,el.getBoundingClientRect().height,getComputedStyle(el).visibility,performance.now()]);
   if(!window.opened)requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
 });
 await page.goto(url,{waitUntil:'commit'});
 await page.waitForFunction(()=>window.trace?.length>0,null,{timeout:12000});
 const rows=await page.evaluate(()=>window.trace);
 assert.match(rows[0][1],/^[a-e]$/);assert.ok(Math.abs(rows[0][2]-height)<1);
 assert.equal(rows[0][3],'visible');
 // The cover precedes the synchronous install.js tag. A browser can paint
 // before it parses #ccx-start-help. Compare directly to the bundle response.
 let bundleEnd;
 if(run==='first'){
  await page.waitForFunction(()=>document.querySelector('#app')?.innerText.includes('请登录'),null,{timeout:15000});
  bundleEnd=await page.evaluate(()=>performance.getEntriesByType('resource')
   .filter(r=>new URL(r.name).pathname.endsWith('/preview.bundle.js')&&r.responseEnd>0)
   .map(r=>r.responseEnd).sort((a,b)=>a-b)[0]);
  assert.ok(Number.isFinite(bundleEnd)&&rows[0][4]<bundleEnd,
   'visible opening must precede order bundle delivery '+JSON.stringify([rows[0],bundleEnd]));
 }
 await page.evaluate(()=>navigator.serviceWorker.ready);let keys=[];
 const inventory=()=>page.evaluate(async({shell,count})=>{const native=await(await caches.open(shell)).keys();if(native.length===count)return native.map(k=>k.url);
 const db=await new Promise((res,rej)=>{const r=indexedDB.open(shell,1);r.onupgradeneeded=()=>r.result.createObjectStore('assets');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
 try{return await new Promise(res=>{const r=db.transaction('assets').objectStore('assets').getAllKeys();r.onsuccess=()=>res(r.result);});}finally{db.close();}
 },{shell,count});
 for(let n=0;n<120;n++){keys=await inventory();if(keys.length===count)break;await page.waitForTimeout(100);}
 assert.equal(keys.length,count,JSON.stringify(keys));await page.waitForTimeout(200);
 const nav=await page.evaluate(()=>performance.getEntriesByType('navigation')[0].toJSON());
 console.log(JSON.stringify({engine,width,height,run,bundleEnd,firstOpeningFrameMs:Math.round(rows[0][0]),responseMs:Math.round(nav.responseStart),worker:nav.workerStart}));
 await page.waitForFunction(()=>window.opened&&!document.getElementById('ccx-welcome'),null,{timeout:7500});
 assert.ok(await page.evaluate(()=>window.opened-window.trace[0][0]<5600));
 if(run==='relaunch'){
 await page.evaluate(()=>{
  const b=document.createElement('button');b.id='press-probe';b.style.cssText='position:fixed;left:10px;top:200px;z-index:999';b.textContent='test';b.onclick=()=>b.dataset.ok='yes';document.body.append(b);
 });
 await page.locator('#press-probe').click({timeout:1200});assert.equal(await page.locator('#press-probe').getAttribute('data-ok'),'yes');
 await page.waitForFunction(()=>document.querySelector('#app').innerText.includes('请登录'),null,{timeout:10000});
 assert(await page.evaluate(()=>!!navigator.serviceWorker.controller));const names=await inventory();assert.equal(names.length,count);}
 }finally{await ctx.close();}
 }fs.rmSync(dir,{recursive:true,force:true});
}}finally{server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

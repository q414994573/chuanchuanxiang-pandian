'use strict';
// Two builds on one loopback origin and an isolated, persistent browser profile.
// The predecessor differs only by an HTML marker and the resulting shell manifest.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const root=path.resolve(__dirname,'..'),prefix='/restaurant/',entry='ordering/index.html';
const files=new Map(require('../scripts/site-files.cjs').map(p=>[p,fs.readFileSync(path.join(root,p))]));
const script='ordering/phone-service.js',worker=files.get(script).toString();
const encoded=worker.match(/^const shellManifest=(.*);$/m)[1],target=JSON.parse(encoded);
const hash=s=>createHash('sha256').update(s).digest('hex');
const oldHTML=Buffer.concat([files.get(entry),Buffer.from('\n<!-- prior-build -->')]);
const digests={...target.digests,'index.html':hash(oldHTML)};
const prior={version:hash(JSON.stringify(digests)).slice(0,16),digests};
const oldWorker=worker.replace(encoded,JSON.stringify(prior));
const mime={html:'text/html;charset=utf-8',js:'application/javascript',css:'text/css',png:'image/png',
 json:'application/json',webmanifest:'application/manifest+json',jpg:'image/jpeg'};
let phase='prior',mixedRequests=0;
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const p=pathname.slice(prefix.length).replace(/\/$/,'/index.html');
 if(!pathname.startsWith(prefix)||!files.has(p)){res.writeHead(404);return res.end();}
 if(phase==='offline'&&p!==script){res.writeHead(503);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(p).slice(1)]||'application/octet-stream');
 res.setHeader('Cache-Control','no-store');
 if(phase==='prior'&&p===script)return res.end(oldWorker);
 if(phase==='mixed'&&p===entry)mixedRequests++;
 if((phase==='prior'||phase==='mixed')&&p===entry)return res.end(oldHTML);
 res.end(files.get(p));
});
async function version(page,slot){
 return page.evaluate(async slot=>{
  const reg=await navigator.serviceWorker.ready,w=reg[slot];
  if(!w)return null;
  const channel=new MessageChannel();
  try{
   return await new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(new Error('No status from '+slot)),10000);
    channel.port1.onmessage=e=>{clearTimeout(t);resolve(e.data);};
    w.postMessage('ccx-shell-status',[channel.port2]);
   });
  }finally{channel.port1.close();}
 },slot);
}
async function update(page){
 return page.evaluate(async()=>{
  const reg=await navigator.serviceWorker.ready;
  await reg.update();
  const w=reg.installing||reg.waiting;
  if(!w)return 'absent';
  if(w.state==='installing')await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('Install stalled')),30000);
   w.addEventListener('statechange',()=>{clearTimeout(timer);resolve();},{once:true});
  });
  return w.state;
 });
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-upgrade-'));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+prefix;
 const url=base+'ordering/',errors=[];
 let ctx;
 async function launch(){
  ctx=await pw[engine].launchPersistentContext(dir,{headless:true,isMobile:true,hasTouch:true,
   viewport:{width:engine==='webkit'?440:412,height:885},timezoneId:'Asia/Seoul'});
  ctx.on('weberror',event=>errors.push(event.error().message));
  await ctx.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 }
 async function open(){
  const p=await ctx.newPage();
  await p.goto(url,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.getElementById('app')?.innerText.includes('请登录'));
  await p.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(r=>r?.active?.state==='activated'));
  return p;
 }
 // The previous worker has the legacy two-field reply. Require both new
 // bindings as well as the stored-byte and version checks on the new one.
 const check=async(page,slot,manifest)=>{
  const expected={ok:true,version:manifest.version};
  if(manifest===target){
   const release=JSON.parse(files.get('ordering/release.json'));
   expected.build=release.build;expected.entry=hash(files.get(entry));
   assert.equal(release.version,target.version);
   assert.equal(target.build,release.build);
   assert.equal(expected.entry,release.entry);
  }
  assert.deepEqual(await version(page,slot),expected);
 };
 try{
  await launch();
  // The separate page must boot without any additional static requests.
  const rescue=await ctx.newPage();
  await rescue.route('**/*',r=>r.request().url()===base+'isolated/ordering/rescue.html'?
   r.fulfill({contentType:'text/html; charset=utf-8',body:require('../scripts/recovery-page.cjs')(root)}):r.abort());
  await rescue.goto(base+'isolated/ordering/rescue.html',{waitUntil:'domcontentloaded'});
  await rescue.waitForFunction(()=>document.querySelector('#app')?.innerText.includes('请登录'));
  assert(await rescue.evaluate(()=>!!window.ccxPhone&&document.querySelector('.banner img').naturalWidth>0&&getComputedStyle(document.body).marginTop==='0px'));
  await rescue.close();
  console.log('PASS',engine,'self-contained rescue without secondary resources');
  const first=await open();
  await check(first,'active',prior);
  await first.reload({waitUntil:'domcontentloaded'});
  assert(await first.evaluate(()=>!!navigator.serviceWorker.controller));
  const second=await open();
  assert(await second.evaluate(()=>!!navigator.serviceWorker.controller));
  await second.evaluate(()=>localStorage.setItem('ccx-upgrade-sentinel','untouched'));
  phase='mixed';
  assert(['redundant','absent'].includes(await update(second)));
  assert(mixedRequests>0);
  assert.equal(await version(second,'waiting'),null);
  await check(second,'active',prior);
  console.log('PASS',engine,'inconsistent HTML rejected, prior shell still complete');
  phase='target';
  assert.equal(await update(second),'installed');
  await check(second,'waiting',target);
  await first.close();
  await check(second,'active',prior);
  await check(second,'waiting',target);
  await second.close();
  await ctx.close();ctx=null;
  phase='offline';
  await launch();
  const reopened=await open();
  await check(reopened,'active',target);
  assert(await reopened.evaluate(()=>!!navigator.serviceWorker.controller));
  assert.equal(await reopened.evaluate(()=>localStorage.getItem('ccx-upgrade-sentinel')),'untouched');
  assert(!((await reopened.content()).includes('<!-- prior-build -->')));
  assert.deepEqual(errors,[]);
  console.log('PASS',engine,'two tabs, persistent restart, offline entry and local storage',target.version);
 }finally{
  if(ctx)await ctx.close();
  server.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});

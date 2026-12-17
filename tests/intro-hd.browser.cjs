'use strict';
// Run the actual production entry, bundle, worker and MP4 bytes in an isolated
// profile. No account, remote origin or platform H.264 decoder is required.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const files=new Map(require('../scripts/site-files.cjs').map(p=>[p,fs.readFileSync(path.join(__dirname,'..',p))]));
const mime={js:'text/javascript',css:'text/css',html:'text/html;charset=utf-8',webmanifest:'application/manifest+json',
 json:'application/json',png:'image/png',jpg:'image/jpeg',mp4:'video/mp4'};
const ids=[...'abcde'],directory='ordering/intro/hd/';
const sha=Object.fromEntries(ids.map(id=>[id,crypto.createHash('sha256').update(files.get(directory+id+'.mp4')).digest('hex')]));
const requests=[],cases=[],errors=[];
let active=0,peak=0;
const server=http.createServer((req,res)=>{
 const key=new URL(req.url,'http://localhost').pathname.slice(1).replace(/\/$/,'/index.html');
 if(req.method!=='GET'||!files.has(key))return res.writeHead(404).end();
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type',mime[path.extname(key).slice(1)]||'application/octet-stream');
 if(key==='ordering/phone-service.js')res.setHeader('Content-Security-Policy',"connect-src 'self'");
 if(!key.startsWith(directory))return res.end(files.get(key));
 requests.push(key);
 peak=Math.max(peak,++active);
 res.once('finish',()=>active--);
 setTimeout(()=>res.end(files.get(key)),25);
});
function setup(id){
 const q=window.qa={pulls:[],gaps:[],plays:[],revoked:[],blobs:new Map(),idle:0};
 Object.defineProperty(navigator,'connection',{value:{type:'wifi',effectiveType:'4g',downlink:10,rtt:25}});
 // Keep the actual random choice logic, selecting each variant once. Model
 // media events without invoking an optional Linux codec or loading a movie.
 const random=Math.random;
 Math.random=()=>{
  const layer=document.getElementById('ccx-welcome');
  if(!layer||layer.dataset.film)return random();
  const list=[...'abcde'].filter(v=>v!==localStorage.getItem('ccx:marks5:last'));
  return (list.indexOf(id)+.5)/list.length;
 };
 const proto=HTMLMediaElement.prototype;
 proto.canPlayType=()=> 'probably';
 Object.defineProperty(HTMLVideoElement.prototype,'src',{set(value){this.chosen=value;},get(){return this.chosen;}});
 proto.play=function(){q.plays.push(this.src);this.dispatchEvent(new Event('playing'));return Promise.resolve();};
 const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
 URL.createObjectURL=blob=>{const url=create(blob);q.blobs.set(url,blob);return url;};
 URL.revokeObjectURL=url=>{q.revoked.push(url);revoke(url);};
 // Accelerate only quiet periods. Hold idle callbacks until explicitly released.
 // Give verified disk reads extra time on busy CI machines: this is a source
 // selection test, not a timing benchmark.
 const timer=window.setTimeout.bind(window);
 window.setTimeout=(fn,ms,...args)=>{
  if(ms===12000||ms===4000){q.gaps.push(ms);ms=12;}
  if(ms===250&&document.getElementById('ccx-welcome'))ms=1500;
  return timer(fn,ms,...args);
 };
 const pending=new Map();
 window.requestIdleCallback=fn=>{
  const token=++q.idle;
  if(q.run)return timer(fn,0);
  pending.set(token,fn);return -token;
 };
 window.cancelIdleCallback=token=>token<0?pending.delete(-token):clearTimeout(token);
 q.release=()=>{q.run=true;for(const fn of pending.values())fn();pending.clear();};
 const fetch=window.fetch.bind(window);
 window.fetch=(url,opts)=>{
  if(String(url).includes('/intro/hd/'))q.pulls.push([opts.priority,opts.credentials,opts.referrerPolicy,
   document.readyState,!document.querySelector('#ccx-welcome,#ccx-start-help'),q.run]);
  return fetch(url,opts);
 };
 q.hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
(async()=>{
 const browser=await pw[engine].launch({headless:true});
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/';
  const context=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  await context.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  async function open(id){
   const page=await context.newPage();
   page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(setup,id);
   await page.goto(base+'ordering/');
   await page.waitForFunction(()=>qa.plays.length&&document.querySelector('#app')?.textContent.includes('请登录'));
   await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
   await page.waitForFunction(()=>!document.querySelector('#ccx-welcome')&&qa.idle>0);
   return page;
  }
  const first=await open('e');
  await first.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(r=>r?.active?.state==='activated'));
  assert.deepEqual(await first.evaluate(()=>qa.plays),['./intro/e.mp4']);
  assert.deepEqual(requests,[]);
  cases.push('production login, first opening and worker install fetch no HD');
  await first.evaluate(()=>qa.release());
  await first.waitForFunction(sha=>Object.entries(sha).every(([id,hash])=>localStorage.getItem('ccx:marks5:hd:'+id)===hash),sha);
  assert.equal(peak,1);
  assert.deepEqual([...requests].sort(),ids.map(id=>directory+id+'.mp4'));
  const {pulls,gaps}=await first.evaluate(()=>({pulls:qa.pulls,gaps:qa.gaps}));
  assert.deepEqual(pulls,ids.map(()=>['low','omit','no-referrer','complete',true,true]));
  assert.ok(gaps.includes(12000)&&gaps.filter(ms=>ms===4000).length>=4);
  cases.push('five low-priority, spaced, sequential, same-origin transfers after idle');
  const cached=await first.evaluate(async ids=>{
   const cache=await caches.open('ccx-intro-media-v1'),result={};
   for(const id of ids)result[id]=await qa.hash(await (await cache.match('./intro/hd/'+id+'.mp4')).arrayBuffer());
   return result;
  },ids);
  assert.deepEqual(cached,sha);
  cases.push('all five saved in the existing optional cache with exact byte hashes');
  // Keep one origin page open. WebKit may discard ephemeral context data
  // when the last tab closes. This checks use across pages in one profile.
  await first.evaluate(()=>window.dispatchEvent(new Event('ccx-notice-open')));
  for(const id of ids){
   const page=await open(id);
   const result=await page.evaluate(async()=>{
    const [url]=qa.plays,blob=qa.blobs.get(url);
    return [qa.plays.length,url.startsWith('blob:'),blob?.type,blob&&await qa.hash(await blob.arrayBuffer()),qa.revoked.includes(url)];
   });
   if(!result[1])console.error('HD cache diagnostic',await page.evaluate(async id=>{
    const hd=window.ccxIntroHD,r=await caches.match(hd.path(id),{cacheName:hd.cache});
    return {id,plays:qa.plays,marker:localStorage.getItem(hd.key(id)),status:r?.status,
     type:r?.headers.get('Content-Type'),valid:!!await hd.verify(id,r)};
   },id));
   assert.deepEqual(result,[1,true,'video/mp4',sha[id],true],id);
   assert.equal(requests.length,5);
   cases.push('new opening '+id+' plays and releases the exact local HD blob without HD network');
   if(id==='e')await page.evaluate(async()=>{
    const key='./intro/hd/a.mp4',cache=await caches.open('ccx-intro-media-v1');
    const bytes=new Uint8Array(await (await cache.match(key)).arrayBuffer());bytes[bytes.length-1]^=1;
    await cache.put(key,new Response(bytes,{headers:{'Content-Type':'video/mp4'}}));
   });
   await page.close();
  }
  const bad=await open('a');
  assert.deepEqual(await bad.evaluate(()=>qa.plays),['./intro/a.mp4']);
  assert.equal(await bad.evaluate(()=>localStorage.getItem('ccx:marks5:hd:a')),null);
  assert.equal(requests.length,5);
  cases.push('same-size corrupted entry loses its hint and falls back without opening an HD connection');
  await context.close();assert.deepEqual(errors,[]);
  const report={engine,browserVersion:browser.version(),passed:cases.length,failed:0,cases,requests,peak,errors};
  if(process.env.CCX_BROWSER_OUTPUT){
   fs.mkdirSync(process.env.CCX_BROWSER_OUTPUT,{recursive:true});
   fs.writeFileSync(path.join(process.env.CCX_BROWSER_OUTPUT,'intro-hd-report.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error,requests);process.exitCode=1;});

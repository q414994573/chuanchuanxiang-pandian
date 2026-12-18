// Serialize push events even if the browser wakes this worker for two at once.
let showing=Promise.resolve();
// Retain only tags not yet saved while this worker is running.
const unsavedTags = new Map();
async function showOnce(message,tracking,diagnostics){
  if(typeof message.tag!=='string'||!message.tag)return;
  const key = new URL('./recent-notifications', self.registration.scope).href;
  const cutoff = Date.now() - 7 * 86400000;
  for (const [tag, at] of unsavedTags) {
    if (at <= cutoff) unsavedTags.delete(tag);
  }
  let cache, recent = [];
  try {
    cache = await caches.open('ccx-notification-receipts-v1');
    const saved = await cache.match(key);
    if (saved) {
      const body = await saved.text();
      let rows;
      try { rows = JSON.parse(body); } catch { /* Replace malformed history on the next successful write. */ }
      if (Array.isArray(rows)) recent = rows.filter(item =>
        typeof item?.tag === 'string' && Number.isFinite(item.at) && item.at > cutoff);
    }
  } catch {
    // An incomplete read must not overwrite the last durable history.
    cache = null;
  }
  if (unsavedTags.has(message.tag) || recent.some(item => item.tag === message.tag)) {
    if (tracking) diagnostics.push(receipt(tracking, 'duplicate'));
  } else {
    if (!await displayNotice(message.title, message.body, message.tag, tracking, diagnostics)) return;
    unsavedTags.set(message.tag, Date.now());
  }
  if (cache && unsavedTags.size) {
    const entries = recent.filter(item => !unsavedTags.has(item.tag));
    for (const [tag, at] of unsavedTags) entries.push({tag, at});
    try {
      await cache.put(key, new Response(JSON.stringify(entries)));
      unsavedTags.clear();
    } catch {
      // Display succeeded. Retry persisting these tags on the next push.
    }
  }
}
const testService='https://ccx-order-notices.q414994573.workers.dev/phone-test/receipt';
const testUuid=value=>typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
async function receipt(test,stage,listed){
  if(!testUuid(test?.id)||!testUuid(test?.token))return;
  const body=JSON.stringify({id:test.id,token:test.token,stage,listed});
  for(let attempt=0;attempt<2;attempt++){
    try{
      const res=await fetch(test.order?testService.replace('/phone-test/receipt','/order-receipt'):testService,{method:'POST',headers:{'Content-Type':'application/json'},body,
        credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(4000)});
      if(res.ok||res.status<500)return;
    }catch{}
  }
}
async function reportDisplayed(tracking,tag){
  let listed='unknown';
  try {
    const deadline=AbortSignal.timeout(2500);
    const expired=new Promise(resolve=>deadline.addEventListener('abort',()=>resolve(null),{once:true}));
    const notifications=await Promise.race([self.registration.getNotifications({tag}),expired]);
    if(notifications)listed=notifications.some(item=>item.tag===tag)?'yes':'no';
  } catch {}
  await receipt(tracking,'displayed',listed);
}
async function displayNotice(title,body,tag,tracking,diagnostics){
  const options={body,tag,icon:new URL('./assets/icons/apple-touch-v67.png',self.registration.scope).href};
  if(tracking)options.data=tracking.order?{orderReceipt:tracking}:{ccxTest:tracking};
  try{await self.registration.showNotification(title,options);}
  catch(error){
    if(!tracking)throw error;
    diagnostics.push(receipt(tracking,'display-error'));
    return false;
  }
  if(tracking)diagnostics.push(reportDisplayed(tracking,tag));
  return true;
}
async function showTest(message){
  const test=message.test, tag='ccx-phone-test-'+test.id;
  const diagnostics=[receipt(test,'received')];
  await displayNotice('川川香 · 远程测试',message.body,tag,test,diagnostics);
  await Promise.all(diagnostics);
}
self.addEventListener('push',event=>{
  const message=event.data?.json();
  if(!message?.title)return;
  if(testUuid(message.test?.id)&&testUuid(message.test?.token)&&message.tag==='ccx-phone-test-'+message.test.id){
    event.waitUntil(showTest(message));return;
  }
  const raw=message.orderReceipt;
  const tracking=testUuid(raw?.id)&&testUuid(raw?.token)?{id:raw.id,token:raw.token,order:true}:null;
  const diagnostics=tracking?[receipt(tracking,'received')]:[];
  const task=showing.then(()=>showOnce(message,tracking,diagnostics));
  showing=task.catch(()=>{});
  event.waitUntil(task.finally(()=>Promise.all(diagnostics)));
});
async function openNotice(tag){
  const scope=new URL(self.registration.scope);
  const isOrder=typeof tag==='string' && /^count-[\w-]{1,150}\/[\w-]{1,128}$/.test(tag);
  const windows=await clients.matchAll({type:'window',includeUncontrolled:true}).catch(()=>[]);
  const pages=windows.filter(page=>{
    const url=new URL(page.url);
    return page.frameType!=='nested' && url.origin===scope.origin &&
      (url.pathname===scope.pathname || url.pathname===scope.pathname+'index.html');
  });
  // matchAll puts recently focused windows first; prefer an already visible one.
  pages.sort((a,b)=>Number(b.visibilityState==='visible')-Number(a.visibilityState==='visible') ||
    Number(!!b.focused)-Number(!!a.focused));
  for(const page of pages){
    try{
      if(!page.focused || page.visibilityState!=='visible')await page.focus();
      if(isOrder)page.postMessage({type:'ccx-order-notice',tag});
      return;
    }catch{ /* A closing window may disappear between discovery and focus. */ }
  }
  if(isOrder)scope.searchParams.set('notice',tag);
  await clients.openWindow(scope.href);
}
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const test=event.notification.data?.ccxTest;
  if(testUuid(test?.id)&&event.notification.tag==='ccx-phone-test-'+test.id){
    event.waitUntil(Promise.all([receipt(test,'seen'),openNotice(event.notification.tag)]));return;
  }
  const tracking=event.notification.data?.orderReceipt;
  event.waitUntil(Promise.all([openNotice(event.notification.tag),tracking?receipt(tracking,'seen'):Promise.resolve()]));
});

// A worker owns exactly one build. Leave the old worker in charge until its tabs close.
const shellManifest={"version":"8db56e9a6ef29043","digests":{"index.html":"4e73029647e4db4e095f347639858fd26e557091512a745a169c16852846f8c9","./assets/emblem-small.png":"d899927fb1c7427c56ad8c12f98374d0700076cd146e6e2a3e1be877d321e184","./assets/overlay-relief-aligned.png":"2ea20565e4ce6754dc63ff0bbf114c32d0c2431f3ddd7d4252f3587d07b81048","./firebase-config.json":"0e46722031bf78dbba7f138106d26c3298b9df0073c560efa9df865920a1d56a","../current-order.json":"4cec872cb7c4480b6f810d5e68b7b419b2ed04827c6b7e10e6fa4a6f3df0b80b","../redesign-preview/aliases.json":"db247a9ef78dfcfd6fc06d05e2793b574fe180a8136e01cda753716ad315e03a","../redesign-preview/preview.bundle.js?v=635fc2f7a4d4cfad":"635fc2f7a4d4cfade113896e4bc9a1dd7e481243488575786ae2d9836f6c369e","../redesign-preview/preview.css?v=e1cf2a27113a9756":"e1cf2a27113a97568de3848854cb7de44d6a2e1cc0b801d45e0cd537cfb09d24","./install.js?v=20261213-review2":"c2afd849560aab6d54cdbf2c1fdbacd6b45497093cde0a945427a0488b3a9dde","./notice-navigation.js?v=20261217-recheck3":"ef034912289d42e4ababfb0c32025c8af539f031bf2598850597bc23fdd561be","../count-core.js?v=28be7a2731e2d369":"28be7a2731e2d36925a7f7d508a11ac2ad445e7ab21482f83dffae340bf17d11","./phone-push.js?v=20261216-clean1":"e61378d1830678fed106c1c7e055639c1f7fd6c63a67ef2115f1478049344395","../redesign-preview/keyboard-fit.js?v=20261212-safe1":"aa3ac8d623b2340f9304d9b28c1d666ec9b0bc5c6e8c0e8977a195f8cb42305c"}};
const prefix='ccx-ordering-opening-',nameOfShell=prefix+shellManifest.version;
const rootURL=new URL('index.html',self.registration.scope).href;
const resources=new Map(Object.entries(shellManifest.digests).map(([p,d])=>[new URL(p,rootURL).href,d]));
function openDB(){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(nameOfShell,1);
  r.onupgradeneeded=()=>r.result.createObjectStore('assets');
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
async function saved(url,verify=false){
 // A damaged CacheStorage entry must not hide a valid IndexedDB fallback.
 try{
  const hit=await(await caches.open(nameOfShell)).match(url);
  if(hit){
   if(verify)await checkedAsset(hit.clone(),resources.get(url));
   return hit;
  }
 }catch{}
 const db=await openDB();
 try{
  const row=await new Promise((resolve,reject)=>{
   const r=db.transaction('assets').objectStore('assets').get(url);
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  if(row){
   const hit=new Response(row.bytes,{headers:{'Content-Type':row.type}});
   if(verify)await checkedAsset(hit.clone(),resources.get(url));
   return hit;
  }
 }finally{db.close();}
}
async function stage(){
 const rows=await Promise.all([...resources].map(async ([url,digest])=>{
  const r=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
  if(!r.ok||r.redirected)throw Error('资源不可用');
  const bytes=await r.arrayBuffer();
  const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  if(sum!==digest)throw Error('启动资源版本不一致');
  return [url,{bytes,type:r.headers.get('Content-Type')}];
 }));
 await storeAssets(rows);
 if(!(await complete()))throw Error('离线资源不完整');
}
async function storeAssets(rows){
 try{
  const c=await caches.open(nameOfShell);
  for(const [url,row] of rows){
   await c.put(url,new Response(row.bytes,{headers:{'Content-Type':row.type}}));
   if(!await c.match(url))throw Error('缓存无法读回');
  }
 }catch{
  const db=await openDB();
  try{await new Promise((resolve,reject)=>{
   const tx=db.transaction('assets','readwrite');
   for(const [url,row] of rows)tx.objectStore('assets').put(row,url);
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
 }
}
async function complete(verify=false){
 // Only the explicit diagnostic hashes the entire shell. Normal navigation
 // keeps its cheap presence check and validates each asset as it is served.
 return (await Promise.all([...resources.keys()].map(url=>saved(url,verify)))).every(Boolean);
}
self.addEventListener('install',ev=>ev.waitUntil(stage().catch(async err=>{
 // Keep push available on a first installation even if the network drops.
 if(self.registration.active)throw err;
})));
self.addEventListener('activate',ev=>ev.waitUntil((async()=>{
 if(!await complete().catch(()=>false))return;
 for(const key of await caches.keys().catch(()=>[]))if(key.startsWith(prefix)&&key!==nameOfShell)await caches.delete(key).catch(()=>{});
 if(typeof indexedDB.databases==='function')for(const x of await indexedDB.databases().catch(()=>[])){
  if(x.name?.startsWith(prefix)&&x.name!==nameOfShell)indexedDB.deleteDatabase(x.name);
 }
})()));
self.addEventListener('message',ev=>{
 if(ev.data==='ccx-shell-status')ev.waitUntil(complete(true).catch(()=>false).then(ok=>ev.ports[0]?.postMessage({ok,version:shellManifest.version})));
});
// Only recover exact public release bytes. Never pass through the incoming
// navigation, notification tag, credentials or any private API requests.
const mirrorOrigin='https://ccx-standby-414994573.pages.dev';
async function checkedAsset(response,sha){
 if(!response||response.status!==200||response.redirected)throw Error('Missing public resource');
 const bytes=await response.arrayBuffer();
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(!bytes.byteLength||actual!==sha)throw Error('Wrong public resource');
 return bytes;
}
async function recoverAsset(url){
 const sha=resources.get(url);
 if(!sha)throw Error('Not part of the public release');
 const options={cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'};
 let bytes;
 try{
  bytes=await checkedAsset(await fetch(url,{...options,signal:AbortSignal.timeout(5500)}),sha);
 }catch{
  bytes=await checkedAsset(await fetch(mirrorOrigin+'/recovery/'+sha+'.bin',{...options,signal:AbortSignal.timeout(9000)}),sha);
 }
 const ext=new URL(url).pathname.split('.').pop();
 const mime={html:'text/html;charset=utf-8',js:'application/javascript',css:'text/css',png:'image/png',json:'application/json'}[ext];
 if(!mime)throw Error('Unknown public resource');
 return {bytes,type:mime};
}
// Movies are optional. Never fetch them during installation or restoration.
// The five exact URLs overwrite their own cache entries, independently of
// the shell and push receipts. Recheck every hit against this worker's build.
const introManifest={"./intro/a.mp4":{"sha":"6288fa47cf61003cb12ac90066e7cbf903191b75cee35d7b1339ca3157de83a7","size":206937},"./intro/b.mp4":{"sha":"56ca0ad0b9287acd5aea22a0791269c8aa866627deb79702c8f76738a5787484","size":172133},"./intro/c.mp4":{"sha":"cacfeadfe800d525280fe35ec2bbe7c08668d8c852ea1b50781eadec45f45c7b","size":283257},"./intro/d.mp4":{"sha":"f1956ef22a9f32f11b68bb6aa005da8e0394295c055f1bbcf26f032f44aabc22","size":251645},"./intro/e.mp4":{"sha":"85b3681b1d23215095efcd7b6f541ba8bbfe1a99aed9418852f2830abf3b55a2","size":345150}};
const movies=new Map(Object.entries(introManifest).map(([path,row])=>[new URL(path,rootURL).href,row]));
const loadingMovies=new Map();
async function readMovie(url,{sha,size}){
 let cache;
 try{
  cache=await caches.open('ccx-intro-media-v1');
  const hit=await cache.match(url);
  if(hit)return {bytes:await checkedAsset(hit,sha)};
 }catch{/* Corrupt or unavailable optional cache. */}
 // One bounded, same-origin request even when the decoder first probes bytes
 // 0-1 and immediately seeks. Do not pass cookies, a referrer or query data.
 const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
  cache:'no-cache',signal:AbortSignal.timeout(2500)});
 if(Number(r.headers.get('content-length'))>size||!/^video\/mp4(?:\s*;|$)/i.test(r.headers.get('content-type')||''))throw Error('Invalid movie');
 const bytes=await checkedAsset(r,sha);
 // A quota error must not delay playback or retry the request.
 const write=Promise.resolve().then(()=>cache?.put(url,new Response(bytes,{headers:{'Content-Type':'video/mp4'}}))).catch(()=>{});
 return {bytes,write};
}
function movieResponse(bytes,range){
 const size=bytes.byteLength;
 const headers={'Accept-Ranges':'bytes','Content-Type':'video/mp4','Cache-Control':'no-store'};
 if(!range)return new Response(bytes,{headers:{...headers,'Content-Length':String(size)}});
 const start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
 const end=range[1]&&range[2]?Math.min(size-1,Number(range[2])):size-1;
 if(start>end)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+size}});
 return new Response(bytes.slice(start,end+1),{status:206,headers:{...headers,
  'Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size}});
}
function serveMovie(ev,url){
 const headers=ev.request.headers,line=headers.get('Range');
 const range=line&&/^bytes=(\d*)-(\d*)$/i.exec(line.trim());
 // Leave conditional and multipart requests to the browser's network stack.
 if(headers.has('If-Range')||(line&&!range?.[1]&&!range?.[2]))return;
 if(!loadingMovies.has(url))loadingMovies.set(url,readMovie(url,movies.get(url)));
 const loading=loadingMovies.get(url);
 ev.waitUntil(loading.then(result=>result.write).catch(()=>{}).finally(()=>{
  if(loadingMovies.get(url)===loading)loadingMovies.delete(url);
 }));
 ev.respondWith(loading.then(({bytes})=>movieResponse(bytes,range)).catch(()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})));
}
let repair;
self.addEventListener('fetch',ev=>{
 const req=ev.request,u=new URL(req.url),scope=new URL(self.registration.scope);
 if(req.method!=='GET'||u.origin!==scope.origin)return;
 if(movies.has(u.href)&&req.mode!=='navigate'&&(req.destination==='video'||req.destination===''))return serveMovie(ev,u.href);
 const nav=req.mode==='navigate'&&[scope.pathname,scope.pathname+'index.html'].includes(u.pathname);
 const rescue=req.mode==='navigate'&&u.pathname===scope.pathname+'rescue.html';
 if(!nav&&!rescue&&!resources.has(u.href))return;
 if(nav)ev.waitUntil(complete().catch(()=>false).then(ok=>{
  if(!ok)return repair??=stage().catch(()=>{}).finally(()=>{repair=null;});
 }));
 let write;
 const result=(async()=>{
  const key=nav?rootURL:u.href;
  try{
   if(rescue){
    const r=await fetch(req,{signal:AbortSignal.timeout(9000)});
    if(!r.ok||r.redirected||!r.headers.get('content-type')?.includes('text/html')||
       !(await r.clone().text()).includes('id="app"'))throw Error('Invalid rescue page');
    return r;
   }
   const hit=await saved(key,true).catch(()=>null);
   if(hit)return hit;
   const row=await recoverAsset(key);
   // Persist only the verified public bytes. Never block a successful
   // response on local space, a pending write, or a failed database.
   write=storeAssets([[key,row]]).catch(()=>{});
   return new Response(row.bytes,{headers:{'Content-Type':row.type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
  }catch(e){
   if(!nav&&!rescue)throw e;
   return new Response('<meta charset=utf-8><meta name="viewport" content="width=device-width"><p>本机启动资料不完整，请联网后重试。请勿清除草稿。</p><a href="./">重新打开</a><p>备用站需另行登录，未同步输入保留在本机原入口。</p><a rel="noreferrer noopener" target="_blank" href="https://ccx-standby-414994573.pages.dev/ordering/">打开独立备用站</a>',{headers:{'Content-Type':'text/html;charset=utf-8'}});
  }
 })();
 ev.waitUntil(result.then(()=>write).catch(()=>{}));
 ev.respondWith(result);
});

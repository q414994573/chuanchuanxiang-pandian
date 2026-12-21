// Serialize push events even if the browser wakes this worker for two at once.
let showing=Promise.resolve();
// Retain only tags not yet saved while this worker is running.
const unsavedTags = new Map();
const orderTag=tag=>typeof tag==='string'&&/^count-[\w-]{1,150}\/[\w-]{1,128}$/.test(tag);
const orderLifetime=8*3600000;
function orderDeadline(message){
  if(!orderTag(message.tag))return 0;
  const raw=message.finalizedAt;
  const at=typeof raw==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:?\d\d)$/i.test(raw)?Date.parse(raw):raw;
  // Older payloads do not carry the timestamp. Their exact revision is
  // checked on the signed-in page, never guessed from delivery time.
  return Number.isSafeInteger(at)&&at>0&&at<=8640000000000000-orderLifetime?at+orderLifetime:0;
}
function expiredOrder(message,deadline){
  return deadline>0&&(Date.now()>=deadline||Number.isSafeInteger(message.serverNow)&&message.serverNow>=deadline);
}
async function showOnce(message,tracking,diagnostics){
  if(typeof message.tag!=='string'||!message.tag)return;
  const deadline=orderDeadline(message);
  if(expiredOrder(message,deadline))return;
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
    if(expiredOrder(message,deadline))return;
    const {title,body}=groupPreview(message);
    if (!await displayNotice(title, body, message.tag, tracking, diagnostics, deadline)) return;
    if(deadline&&tracking)diagnostics.push(rescanVisibleTray());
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
// Only restyle the known scanner format. Never derive the revision from the
// delivery order: duplicate retries and delayed notifications can be out of
// sequence. The unchanged tag identifies the exact saved message on tap.
function groupPreview(message){
  if(!orderTag(message.tag)||typeof message.title!=='string'||typeof message.body!=='string')return message;
  const date=/^(\d{4}年\d{1,2}月\d{1,2}日)（星期([日一二三四五六])）订单已(定稿|重新定稿|修改)$/.exec(message.title);
  const line=/^([^，。\s]{1,24}?)(已确认整单，|重新定稿，|定稿，|改了 \d+ 项：)(.+)$/.exec(message.body);
  if(!date||!line)return message;
  const status=date[3]==='重新定稿'?'已重新定稿，'+(line[2].startsWith('改了')?line[2]:''):
    line[2]==='定稿，'?'已定稿，':line[2];
  const version=Number.isSafeInteger(message.revision)&&message.revision>0?'第 '+message.revision+' 版 · ':'';
  return {title:line[1]+' · '+date[1]+'订货群（周'+date[2]+'）',body:version+status+line[3]};
}
// A late delivery can arrive after the page has already read the latest
// revision. Ask its authenticated cleanup controller to schedule expiry;
// this signal carries no order data and cannot navigate or mark a read.
async function rescanVisibleTray(){
  try{
    const scope=new URL(self.registration.scope);
    for(const page of await clients.matchAll({type:'window'})){
      const url=new URL(page.url);
      if(page.visibilityState==='visible'&&page.frameType!=='nested'&&url.origin===scope.origin&&
         (url.pathname===scope.pathname||url.pathname===scope.pathname+'index.html')){
        page.postMessage({type:'ccx-notice-tray'});
      }
    }
  }catch{}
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
async function displayNotice(title,body,tag,tracking,diagnostics,deadline=0){
  const options={body,tag,icon:new URL('./assets/icons/apple-touch-v67.png',self.registration.scope).href};
  if(tracking)options.data=tracking.order?{orderReceipt:tracking}:{ccxTest:tracking};
  if(deadline)options.data={...options.data,ccxOrderExpires:deadline};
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
async function openNotice(tag,expired=false){
  const scope=new URL(self.registration.scope);
  const isOrder=orderTag(tag);
  if(isOrder&&expired)tag='expired';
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
  const until=event.notification.data?.ccxOrderExpires;
  const expired=Number.isSafeInteger(until)&&until>0&&Date.now()>=until;
  event.waitUntil(Promise.all([openNotice(event.notification.tag,expired),tracking?receipt(tracking,'seen'):Promise.resolve()]));
});

// One build per worker. Only a verified, sole client can request an early switch.
const shellManifest={"version":"9c136ac712bf7a39","build":"9d8ec650f251dbc0","digests":{"index.html":"df2fa38e0cdc1e52dc082754a13768e94908f1419ccca49d2da966dd4a4abf47","./assets/emblem-small.png":"d899927fb1c7427c56ad8c12f98374d0700076cd146e6e2a3e1be877d321e184","./assets/overlay-relief-aligned.png":"2ea20565e4ce6754dc63ff0bbf114c32d0c2431f3ddd7d4252f3587d07b81048","./firebase-config.json":"0e46722031bf78dbba7f138106d26c3298b9df0073c560efa9df865920a1d56a","../current-order.json":"937dccf4a01eb5f2aae6d788f64f928891c9c2bad91129671eceb5a87f6b840c","../redesign-preview/aliases.json":"ff42c59ef6185c45328bbecd2576fb8848230533512d2db3f7d95d92ac742b0c","../redesign-preview/preview.bundle.js?v=929fffbb69d4353b":"929fffbb69d4353ba84142c3e120e5cc4194d8dfd32b4d2cd11a6e87229b9a4e","../redesign-preview/preview.css?v=613d8b6e8adca4f7":"613d8b6e8adca4f76e0efd6d3830b8d69e1c822c9679f49be426183e8c5d3719","./install.js?v=a3cc696959b760a1":"a3cc696959b760a15e53a11c32de3de82c28f298a1a9bc68886cfafa74cc61c2","./notice-navigation.js?v=20261221-thread1":"5b15f576412cf4c8a1e2eeecc5c45ab9bec9af94b267c11aa8c83ba7fa38fe7a","../count-core.js?v=fde87db75ecfa3e9":"fde87db75ecfa3e94f2ca9a9fe1a31037ab3a096b7babbe3aaa544fc9ac393b9","./phone-push.js?v=eb295305862103c2":"eb295305862103c2239039f4a36924cd33c1f0c154133b582ea6ce7fe084ff8a","../redesign-preview/keyboard-fit.js?v=20261212-safe1":"aa3ac8d623b2340f9304d9b28c1d666ec9b0bc5c6e8c0e8977a195f8cb42305c"}};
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
 if(!(await complete(true)))throw Error('离线资源不完整');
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
 // Diagnostics and release transitions verify every byte. Normal navigation
 // keeps its cheap presence check and validates each asset as it is served.
 return (await Promise.all([...resources.keys()].map(url=>saved(url,verify)))).every(Boolean);
}
self.addEventListener('install',ev=>ev.waitUntil(stage().catch(async err=>{
 // Keep push available on a first installation even if the network drops.
 if(self.registration.active)throw err;
})));
let switching=false,previousShell;
async function siteWindows(){
 const scope=new URL(self.registration.scope);
 return (await clients.matchAll({type:'window',includeUncontrolled:true})).filter(page=>{
  const url=new URL(page.url);
  return url.origin===scope.origin&&url.pathname.startsWith(scope.pathname);
 });
}
async function pruneShells(){
 // Keep the previous generation through a requested switch. If the worker
 // restarted and lost its handshake, defer pruning until a safe activation.
 if(!await complete(true)||(!previousShell&&(await siteWindows()).length))return;
 const stale=key=>key?.startsWith(prefix)&&key!==nameOfShell&&key!==previousShell;
 for(const key of await caches.keys().catch(()=>[]))if(stale(key))await caches.delete(key).catch(()=>{});
 if(typeof indexedDB.databases==='function')for(const x of await indexedDB.databases().catch(()=>[])){
  if(stale(x.name))indexedDB.deleteDatabase(x.name);
 }
}
self.addEventListener('activate',ev=>ev.waitUntil(pruneShells().catch(()=>{})));
function eligible(page){
 if(!page?.id||page.type!=='window'||page.visibilityState!=='visible'||
   !['top-level','auxiliary'].includes(page.frameType))return false;
 const url=new URL(page.url),scope=new URL(self.registration.scope);
 return url.origin===scope.origin&&[scope.pathname,scope.pathname+'index.html'].includes(url.pathname);
}
async function alone(id){
 const pages=await siteWindows();
 return pages.length===1&&pages[0].id===id&&eligible(pages[0]);
}
function askWorkerOrPage(to,port){
 return new Promise(resolve=>{
  const finish=reply=>{clearTimeout(timer);port.onmessage=port.onmessageerror=null;resolve(reply);};
  const timer=setTimeout(()=>finish(null),1500);
  port.onmessage=e=>finish(e.data);
  port.onmessageerror=()=>finish(null);
  to();
 });
}
// A waiting worker has no controlled clients. Ask the active worker to
// independently identify its only controlled window, using a private port.
async function ownedPage(source,id,port){
 const reg=self.registration;
 if(!source||reg.waiting!==source||reg.active!==self.serviceWorker)return;
 const pages=await clients.matchAll({type:'window'});
 port.postMessage({ok:pages.length===1&&pages[0].id===id&&eligible(pages[0]),version:shellManifest.version});
}
async function switchBuild(source,version,port){
 const reg=self.registration,active=reg.active,waiting=self.serviceWorker;
 const current=()=>version===shellManifest.version&&waiting?.state==='installed'&&
  waiting===reg.waiting&&!reg.installing&&active?.state==='activated'&&active===reg.active;
 if(!current())return 'changed';
 if(!eligible(source)||!await alone(source.id))return 'windows';
 const {port1,port2}=new MessageChannel();
 let owner;
 try{
  owner=await askWorkerOrPage(()=>active.postMessage({type:'ccx-owned',id:source.id},[port2]),port1);
 }finally{port1.close();}
 if(owner?.ok!==true||!owner.version||owner.version===version)return 'windows';
 if(!await complete(true))return 'integrity';
 if(!current())return 'changed';
 if(!await alone(source.id))return 'windows';
 const reply=await askWorkerOrPage(()=>port.postMessage({type:'ccx-confirm',version}),port);
 if(reply?.type!=='ccx-confirm'||reply.version!==version||reply.ok!==true)return 'cancelled';
 if(!await alone(source.id))return 'windows';
 if(!current())return 'changed';
 previousShell=prefix+owner.version;
 await self.skipWaiting();
 return '';
}
async function requestSwitch(ev,port){
 const version=shellManifest.version;
 let reason='busy';
 if(!switching){
  switching=true;
  try{reason=await switchBuild(ev.source,ev.data.version,port);}
  catch{reason='failed';}
  finally{switching=false;}
 }
 port.postMessage({type:'ccx-result',version,ok:!reason,reason});
 port.close();
}
function shellVersion(){
 const {version,build,digests}=shellManifest;
 return build?{version,build,entry:digests['index.html']}:{version};
}
self.addEventListener('message',ev=>{
 const port=ev.ports?.[0];
 if(!port)return;
 if(ev.data==='ccx-shell-status')ev.waitUntil(complete(true).catch(()=>false).then(ok=>port.postMessage({ok,...shellVersion()})));
 if(ev.data==='ccx-shell-version')port.postMessage(shellVersion());
 if(ev.data?.type==='ccx-owned')ev.waitUntil(ownedPage(ev.source,ev.data.id,port).catch(()=>{}));
 if(ev.data?.type==='ccx-activate')ev.waitUntil(requestSwitch(ev,port));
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

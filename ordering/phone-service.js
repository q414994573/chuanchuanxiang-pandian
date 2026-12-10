// Serialize push events even if the browser wakes this worker for two at once.
let showing=Promise.resolve();
// Retain only tags not yet saved while this worker is running.
const unsavedTags = new Map();
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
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

// Provide a retry page for an offline launch without storing any order responses.
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== scope.origin ||
      (url.pathname !== scope.pathname && url.pathname !== scope.pathname + 'index.html')) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>川川香盘货</title><h1>暂时无法连接川川香</h1><p>请检查网络后重试。</p><a href="">重新打开</a></html>',
    {headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}}
  )));
});

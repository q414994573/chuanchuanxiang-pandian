// Serialize push events even if the browser wakes this worker for two at once.
let showing=Promise.resolve();
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
async function showOnce(message){
  if(typeof message.tag!=='string'||!message.tag)return;
  const key=new URL('./recent-notifications',self.registration.scope).href;
  let cache,recent=[];
  try{
    cache=await caches.open('ccx-notification-receipts-v1');
    const saved=await cache.match(key);
    if(saved)recent=(await saved.json()).filter(item=>item.at>Date.now()-7*86400000);
    if(recent.some(item=>item.tag===message.tag))return;
  }catch{/* A device without writable cache can still display the notification. */}
  await self.registration.showNotification(message.title,{body:message.body,tag:message.tag,
    icon:new URL('./assets/icons/apple-touch-v67.png',self.registration.scope).href});
  if(cache){
    recent.push({tag:message.tag,at:Date.now()});
    await cache.put(key,new Response(JSON.stringify(recent)));
  }
}
self.addEventListener('push',event=>{
  const message=event.data?.json();
  if(!message?.title)return;
  const task=showing.then(()=>showOnce(message));
  showing=task.catch(()=>{});
  event.waitUntil(task);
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
  event.waitUntil(openNotice(event.notification.tag));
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

// Serialize push events even if the browser wakes this worker for two at once.
let showing=Promise.resolve();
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
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL('./?view=order',self.registration.scope).href));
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

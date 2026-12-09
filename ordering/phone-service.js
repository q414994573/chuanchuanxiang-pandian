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

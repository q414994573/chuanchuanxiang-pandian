self.addEventListener('push',event=>{
  const message=event.data?.json();
  if(!message?.title)return;
  event.waitUntil(self.registration.showNotification(message.title,{body:message.body,tag:message.tag,
    icon:new URL('./assets/icons/apple-touch-v67.png',self.registration.scope).href}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL('./?view=order',self.registration.scope).href));
});

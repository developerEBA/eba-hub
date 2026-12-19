/* EBA Hub push only. Deliberately has no fetch handler or private response cache. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  if(!event.data)return;
  let data;try{data=event.data.json();}catch{return;}
  const safePath=typeof data.path==="string"&&data.path.startsWith("/dashboard/")&&!data.path.startsWith("//")?data.path:"/dashboard";
  const body=typeof data.body==="string"?data.body.slice(0,140):"You have a new Hub notification";
  const unreadMessages=Math.max(0,Number(data.unreadMessages)||0);
  const hasUnreadNotificationCount=data.kind!=="good_vibes"&&Number.isSafeInteger(data.unreadNotifications)&&data.unreadNotifications>=0;
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const foreground=clients.find(client=>client.visibilityState==="visible"&&"focus" in client);
    for(const client of clients)client.postMessage({type:"eba-push-refresh",unreadMessages,unreadNotifications:hasUnreadNotificationCount?data.unreadNotifications:undefined});
    if(hasUnreadNotificationCount){
      if(data.unreadNotifications>0&&self.registration.setAppBadge)await self.registration.setAppBadge(data.unreadNotifications).catch(()=>{});
      else if(data.unreadNotifications===0&&self.registration.clearAppBadge)await self.registration.clearAppBadge().catch(()=>{});
    }
    if(data.kind==="badge")return;
    if(foreground&&data.kind!=="good_vibes")return;
    const eventId=Number.isSafeInteger(data.id)&&data.id>0?String(data.id):`${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const category=data.kind==="good_vibes"?"good-vibes":String(data.kind??"work").replace(/[^a-z0-9_-]/gi,"").slice(0,32)||"work";
    const tag=`eba-hub-${category}-${eventId}`;
    const existing=await self.registration.getNotifications({tag});if(existing.length)return;
    const title=data.kind==="good_vibes"?"EBA Good Vibes":"EBA Hub";
    await self.registration.showNotification(title,{body,tag,renotify:false,icon:"/eba-hub-icon-192-20261219.png",badge:"/eba-hub-icon-192-20261219.png",data:{path:safePath,unreadMessages,unreadNotifications:hasUnreadNotificationCount?data.unreadNotifications:undefined}});
  })());
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const raw=event.notification.data&&event.notification.data.path;
  const path=typeof raw==="string"&&raw.startsWith("/dashboard/")&&!raw.startsWith("//")?raw:"/dashboard";
  event.waitUntil((async()=>{
    const target=new URL(path,self.location.origin);if(target.origin!==self.location.origin)return;
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of clients){if(new URL(client.url).origin!==self.location.origin)continue;
      if("navigate" in client)await client.navigate(target.href);await client.focus();return;
    }
    await self.clients.openWindow(target.href);
  })());
});
self.addEventListener("message",event=>{if(event.data?.type==="eba-clear-badge"&&self.registration.clearAppBadge)event.waitUntil(self.registration.clearAppBadge().catch(()=>{}));});

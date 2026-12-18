/* EBA Hub push only. Deliberately has no fetch handler or private response cache. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith("eba-hub-static-")&&key!=="eba-hub-static-v1")await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.pathname.startsWith("/api/")||url.pathname.startsWith("/dashboard/")||url.pathname==="/dashboard")return;
  const safeStatic=url.pathname.startsWith("/_next/static/")||/^\/(?:eba-hub-icon-(?:192|512)\.png|apple-touch-icon\.png|images\/[^/]+\.(?:png|webp|jpg|svg)|games\/[^/]+\.webp)$/.test(url.pathname);
  if(!safeStatic)return;
  event.respondWith((async()=>{
    const cache=await caches.open("eba-hub-static-v1");
    const cached=await cache.match(request);
    if(cached)return cached;
    const response=await fetch(request);
    if(response.ok&&response.type==="basic")await cache.put(request,response.clone());
    return response;
  })());
});
self.addEventListener("push",event=>{
  if(!event.data)return;
  let data;try{data=event.data.json();}catch{return;}
  const safePath=typeof data.path==="string"&&data.path.startsWith("/dashboard/")&&!data.path.startsWith("//")?data.path:"/dashboard";
  const body=typeof data.body==="string"?data.body.slice(0,140):"You have a new Hub notification";
  const unread=Math.max(0,Number(data.unreadMessages)||0);
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of clients)client.postMessage({type:"eba-push-refresh",unreadMessages:unread});
    if(unread&&self.registration.setAppBadge)await self.registration.setAppBadge(unread).catch(()=>{});else if(!unread&&self.registration.clearAppBadge)await self.registration.clearAppBadge().catch(()=>{});
    if(data.kind==="badge")return;
    const notificationKind=data.kind==="good_vibes"?"good-vibes":"hub";
    const tag=`eba-${notificationKind}-${String(data.id??"").slice(0,100)}`;
    const existing=await self.registration.getNotifications({tag});if(existing.length)return;
    const title=data.kind==="good_vibes"?"EBA Good Vibes":"EBA Hub";
    await self.registration.showNotification(title,{body,tag,renotify:false,icon:"/eba-hub-icon-192.png",badge:"/eba-hub-icon-192.png",data:{path:safePath,unreadMessages:unread}});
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

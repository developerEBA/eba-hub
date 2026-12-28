/* EBA Hub push only. Deliberately has no fetch handler or private response cache. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));

function requestSoundReceipt(client,data,allowSound){
  return new Promise(resolve=>{
    if(typeof MessageChannel==="undefined"){resolve(false);return;}
    const channel=new MessageChannel();
    let finished=false;
    const finish=handled=>{if(finished)return;finished=true;clearTimeout(timeout);channel.port1.close();resolve(handled);};
    const timeout=setTimeout(()=>finish(false),450);
    channel.port1.onmessage=event=>finish(event.data?.handled===true);
    try{client.postMessage({type:"eba-notification-sound-query",notificationId:data.notificationId,recipientId:data.recipientId,allowSound,deadline:Date.now()+400},[channel.port2]);}
    catch{finish(false);}
  });
}
async function updateBadge(){
  try {
    const response=await fetch("/dashboard/notifications/api",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}});
    if(response.status===401&&self.registration.clearAppBadge)await self.registration.clearAppBadge().catch(()=>{});
    else if(response.ok){
      const result=await response.json();
      if(Number.isSafeInteger(result.unreadCount)&&result.unreadCount>=0){
        if(result.unreadCount>0&&self.registration.setAppBadge)await self.registration.setAppBadge(result.unreadCount).catch(()=>{});
        else if(result.unreadCount===0&&self.registration.clearAppBadge)await self.registration.clearAppBadge().catch(()=>{});
      }
    }
  } catch { /* Keep the last confirmed badge while offline; a later push or app open will resync it. */ }
}
// A real installed-app push can retrieve the authorized message envelope and
// acknowledge it on this device, even when no dashboard window is open.
async function acknowledgeConnectPush(notificationId,recipientId){
  if(!Number.isSafeInteger(notificationId)||notificationId<1||typeof recipientId!=="string"||!recipientId)return;
  try{
    const response=await fetch("/dashboard/connect/delivery?notifications="+notificationId+"&recipient="+encodeURIComponent(recipientId),{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}});
    if(!response.ok)return;
    const {messages,userId}=await response.json();
    if(userId!==recipientId||!Array.isArray(messages))return;
    const messageIds=[...new Set(messages.map(message=>message.id))].filter(id=>Number.isSafeInteger(id)&&id>0);
    if(!messageIds.length)return;
    await fetch("/dashboard/connect/receipts",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({kind:"delivered",messageIds,expectedUserId:recipientId})});
  }catch{/* A later signed-in app sync can retry; never assume delivery. */}
}
self.addEventListener("push",event=>{
  if(!event.data)return;
  let data;try{data=event.data.json();}catch{return;}
  const safePath=typeof data.path==="string"&&data.path.startsWith("/dashboard/")&&!data.path.startsWith("//")?data.path:"/dashboard";
  const goodVibes=data.kind==="good_vibes";
  const body=typeof data.body==="string"?data.body.slice(0,goodVibes?400:140):"You have a new Hub notification";
  const unreadMessages=Math.max(0,Number(data.unreadMessages)||0);
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const badgeUpdate=goodVibes?Promise.resolve():updateBadge();
    const refresh=()=>{for(const client of clients)client.postMessage({type:"eba-push-refresh",unreadMessages});};
    if(data.kind==="badge"){refresh();await badgeUpdate;return;}
    const eventId=Number.isSafeInteger(data.id)&&data.id>0?String(data.id):`${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const category=goodVibes?"good-vibes":String(data.kind??"work").replace(/[^a-z0-9_-]/gi,"").slice(0,32)||"work";
    const tag=`eba-hub-${category}-${eventId}`;
    const notificationId=Number.isSafeInteger(data.notificationId)&&data.notificationId>0?data.notificationId:null;
    const confirmDelivery=()=>data.kind==="message"||data.kind==="mention"?acknowledgeConnectPush(notificationId,data.recipientId):Promise.resolve();
    const existing=await self.registration.getNotifications({tag});if(existing.length){refresh();await Promise.all([badgeUpdate,confirmDelivery()]);return;}
    let alreadySounded=false;
    if(!goodVibes&&notificationId!==null){
      const foreground=clients.find(client=>client.visibilityState==="visible"&&client.focused===true);
      const prior=await Promise.all(clients.filter(client=>client!==foreground).map(client=>requestSoundReceipt(client,data,false)));
      alreadySounded=prior.some(Boolean)||(foreground?await requestSoundReceipt(foreground,data,true):false);
    }
    const title=goodVibes?"EBA Good Vibes":"EBA Hub";
    // Always emit a real system notification for delivery to the installed app.
    // Only silence it when a foreground Hub client actually handled the sound.
    // OS permissions, volume, Focus and Do Not Disturb remain authoritative.
    try{
      await self.registration.showNotification(title,{body,tag,renotify:false,silent:alreadySounded,icon:"/eba-hub-icon-192-20261219.png",badge:"/eba-hub-icon-192-20261219.png",data:{path:safePath,unreadMessages}});
      if(!goodVibes&&notificationId!==null){
        for(const client of clients)client.postMessage({type:"eba-notification-native",notificationId,recipientId:data.recipientId});
      }
    }finally{refresh();await Promise.all([badgeUpdate,confirmDelivery()]);}
  })());
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const raw=event.notification.data&&event.notification.data.path;
  const path=typeof raw==="string"&&raw.startsWith("/dashboard/")&&!raw.startsWith("//")?raw:"/dashboard";
  event.waitUntil((async()=>{
    const target=new URL(path,self.location.origin);if(target.origin!==self.location.origin)return;
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    // Prefer the installed/focused window where available rather than navigating
    // an unrelated open tab first.
    clients.sort((a,b)=>Number(b.focused===true)-Number(a.focused===true)||Number(b.visibilityState==="visible")-Number(a.visibilityState==="visible"));
    for(const client of clients){if(new URL(client.url).origin!==self.location.origin)continue;
      if("navigate" in client)await client.navigate(target.href);await client.focus();return;
    }
    await self.clients.openWindow(target.href);
  })());
});
self.addEventListener("message",event=>{if(event.data?.type==="eba-clear-badge"&&self.registration.clearAppBadge)event.waitUntil(self.registration.clearAppBadge().catch(()=>{}));});

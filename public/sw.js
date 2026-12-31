/* EBA Hub push + public navigation recovery. NEVER store dashboard, API,
   attachment, RSC or authentication responses. Online navigation is network-only. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  // Start GET navigation while a stopped worker wakes on cold app launch.
  // Feature detection keeps this safe on older Android/iPhone browsers.
  try{await self.registration.navigationPreload?.enable();}catch{/* Network-only fallback remains available. */}
  await self.clients.claim();
})()));

const recoveryPages=new Set(["/","/sign-in","/dashboard","/dashboard/announcements","/dashboard/announcements/history","/dashboard/approvals","/dashboard/calendar","/dashboard/clients","/dashboard/connect","/dashboard/games","/dashboard/insights","/dashboard/my-tasks","/dashboard/notifications/history","/dashboard/projects","/dashboard/requests","/dashboard/settings"]);
function sameOriginGetNavigation(request){
  if(request.method!=="GET"||request.mode!=="navigate")return false;
  return new URL(request.url).origin===self.location.origin;
}
function recoverableNavigation(request){
  if(!sameOriginGetNavigation(request)||request.destination!=="document")return false;
  const url=new URL(request.url);
  return recoveryPages.has(url.pathname)||/^\/dashboard\/clients\/[a-zA-Z0-9-]{1,80}$/.test(url.pathname)||/^\/dashboard\/announcements\/[a-zA-Z0-9-]{1,80}\/recipients$/.test(url.pathname);
}
function reconnectResponse(){
  // The document contains no record, identity, token, cached page or dynamic
  // request data. Its original URL remains the destination for Retry.
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#052d24"><title>EBA Hub · Reconnecting</title><style>
*{box-sizing:border-box}html{background:#052d24;color:#f7f1df;color-scheme:dark}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{width:min(100%,340px);text-align:center}strong{display:grid;place-items:center;margin:0 auto 22px;width:76px;height:76px;border:1px solid #e9c574;border-radius:24px;color:#e9c574;font-size:42px;box-shadow:0 0 30px #e9c57420}
h1{font-size:24px;margin:0 0 8px}p{color:#d2e1d8;margin:0 0 20px}button{min-height:48px;border:0;border-radius:12px;background:#e9c574;color:#123b2e;font:700 15px system-ui;padding:0 26px;cursor:pointer}button:focus-visible{outline:3px solid white;outline-offset:4px}small{display:block;color:#a4c6b7;margin-top:14px;font-size:13px}
</style></head><body><main><strong aria-hidden="true">E</strong><h1>Connection interrupted</h1><p>EBA Hub will reconnect when your network is available. Your account is unchanged.</p><button id="retry" type="button">Try again</button><small id="status" role="status">Waiting for a connection…</small><noscript><p>Reload this page when you're connected.</p></noscript></main><script>
(()=>{let timer=0,busy=false,stopped=false,attempts=0;const status=document.getElementById('status');const key='eba-recovery-auto-v1';const reload=()=>{if(stopped)return;stopped=true;clearTimeout(timer);location.reload()};document.getElementById('retry').addEventListener('click',()=>{try{sessionStorage.removeItem(key)}catch{}reload()});
const schedule=()=>{if(stopped||timer||attempts>=8||document.hidden)return;timer=setTimeout(()=>{timer=0;probe()},5000)};
const probe=async()=>{if(stopped||busy||document.hidden||attempts>=8)return;if(navigator.onLine===false){status.textContent='You are offline. Waiting for a connection…';return}
let prior={at:0,count:0};try{prior=JSON.parse(sessionStorage.getItem(key)||'{"at":0,"count":0}')}catch{status.textContent='Tap Try again when connected.';return}if(!prior||!Number.isFinite(prior.at)||!Number.isFinite(prior.count))prior={at:0,count:0};if(prior.count>=3){status.textContent='Tap Try again when connected.';return}if(Date.now()-prior.at<30000){schedule();return}busy=true;attempts++;status.textContent='Checking your connection…';
try{const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),4000);try{const response=await fetch('/manifest.webmanifest',{method:'HEAD',cache:'no-store',credentials:'omit',signal:controller.signal});if(response.ok&&!document.hidden){try{sessionStorage.setItem(key,JSON.stringify({at:Date.now(),count:prior.count+1}))}catch{status.textContent='Tap Try again when connected.';return}reload();return}}finally{clearTimeout(timeout)}}catch{}finally{busy=false}
if(!stopped){status.textContent=attempts>=8?'Tap Try again when you are ready.':'Waiting for a connection…';schedule()}};
const visible=()=>{if(!document.hidden){attempts=0;probe()}else{clearTimeout(timer);timer=0}};window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer)},{once:true});schedule()})();
</script></body></html>`;
  return new Response(html,{status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
}
const navigationDeadlineMs=12000;
async function networkNavigation(event,signal){
  // A preload is the browser's original network navigation; do not fetch a
  // second copy. If it rejects, let recovery handle the error rather than
  // replay a request which may already have reached the server.
  const preloaded=await event.preloadResponse;
  if(preloaded)return preloaded;
  if(signal?.aborted)throw new Error("Navigation expired");
  return signal?fetch(event.request,{signal}):fetch(event.request);
}
async function recoverNavigation(event){
  const controller=new AbortController();
  let timeout;
  try{
    // Return normal responses (including streaming, redirects, and server
    // errors) immediately. Only a stalled initial response hits the deadline.
    const deadline=new Promise(resolve=>{
      timeout=setTimeout(()=>{controller.abort();resolve(reconnectResponse());},navigationDeadlineMs);
    });
    return await Promise.race([networkNavigation(event,controller.signal),deadline]);
  }catch{return reconnectResponse();}
  finally{clearTimeout(timeout);}
}
self.addEventListener("fetch",event=>{
  if(recoverableNavigation(event.request)){
    event.respondWith(recoverNavigation(event));
    return;
  }
  // Navigation preload is registration-wide. Forward an existing preload
  // for other same-origin GET documents unchanged, including OAuth redirects
  // and file/join URLs. Never replace errors with the app's recovery HTML or
  // retry such a navigation. All non-navigation requests and POSTs pass through.
  if(self.registration.navigationPreload&&sameOriginGetNavigation(event.request)){
    event.respondWith(networkNavigation(event));
  }
});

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

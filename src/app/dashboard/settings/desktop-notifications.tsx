"use client";
import { useEffect, useState } from "react";
import { clearNotificationBadge } from "../notifications/badge";
import { WorkNotificationSoundPreference } from "../notifications/notification-chime";

type SetupState="checking"|"ready"|"enabled"|"pending"|"unsupported"|"failed";
type State={permission:NotificationPermission|"unsupported";setup:SetupState;busy:boolean};
const accountKey="eba-web-push-account";
let reconciliationQueue: Promise<unknown> = Promise.resolve();
let lastRegistration:{userId:string;endpoint:string;at:number}|null=null;

function installedMode(){
  return window.matchMedia("(display-mode: standalone)").matches||
    (navigator as Navigator&{standalone?:boolean}).standalone===true;
}
function dismissalKey(userId:string){return `eba-push-onboarding-dismissed:${userId}${installedMode()?":installed":""}`;}
function appleMobile(){return /iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1;}
function supported(){return (!appleMobile()||installedMode())&&"serviceWorker" in navigator&&"PushManager" in window&&typeof Notification!=="undefined";}
function owner(){try{return localStorage.getItem(accountKey)??"";}catch{return "";}}
function serialize<T>(action:()=>Promise<T>):Promise<T>{
  const run=reconciliationQueue.then(async()=>{if(navigator.locks)return await navigator.locks.request("eba-web-push-device",action);return await action();});
  reconciliationQueue=run.catch(()=>undefined);
  return run;
}
async function activeRegistration(){
  const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"});
  if(registration.active)return registration;
  // register() can resolve before the first service worker has activated.
  // PushManager.subscribe() requires an active worker (especially on mobile).
  let timer:number|undefined;
  try{
    return await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error("service_worker_not_ready")),10000);})]);
  }finally{if(timer!==undefined)window.clearTimeout(timer);}
}
function vapidBytes(publicKey:string){
  const base64=publicKey.replace(/-/g,"+").replace(/_/g,"/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length/4)*4,"=")),c=>c.charCodeAt(0));
}
async function removeSubscription(subscription:PushSubscription,previous:string){
  if(previous)await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId:previous}),credentials:"same-origin"}).catch(()=>undefined);
  await subscription.unsubscribe().catch(()=>false);
}
function reconcileDeviceSubscription(userId:string,publicKey:string,force=false){
  return serialize(async()=>{
    if(!supported()||Notification.permission!=="granted")throw Error("permission");
    const registration=await activeRegistration();
    if(!registration.pushManager)throw Error("unsupported");
    const previous=owner();
    let subscription=await registration.pushManager.getSubscription();
    if(previous&&previous!==userId&&subscription){
      await removeSubscription(subscription,previous);subscription=null;lastRegistration=null;
      try{localStorage.removeItem(accountKey);}catch{}
    }
    const key=vapidBytes(publicKey);
    if(subscription?.options.applicationServerKey){
      const subscribedKey=new Uint8Array(subscription.options.applicationServerKey);
      if(subscribedKey.length!==key.length||!subscribedKey.every((byte,index)=>byte===key[index])){
        await removeSubscription(subscription,previous||userId);subscription=null;lastRegistration=null;
      }
    }
    if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    // Never skip registration for a changed device endpoint or account. Avoid
    // repeated writes on routine dashboard refreshes, but repair on reopen.
    if(!force&&previous===userId&&lastRegistration?.userId===userId&&lastRegistration.endpoint===subscription.endpoint&&Date.now()-lastRegistration.at<300000)return;
    const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"});
    if(response?.ok){
      try{localStorage.setItem(accountKey,userId);}catch{}
      lastRegistration={userId,endpoint:subscription.endpoint,at:Date.now()};return;
    }
    lastRegistration=null;throw Error("subscription_reconcile");
  });
}
async function clearCurrentSubscription(){
  await serialize(async()=>{
    const previous=owner();
    try{const registration=await navigator.serviceWorker.getRegistration("/");const subscription=await registration?.pushManager.getSubscription();
      if(subscription&&previous)await removeSubscription(subscription,previous);
    }catch{/* best effort local device cleanup */}
    lastRegistration=null;
    try{localStorage.removeItem(accountKey);}catch{}
    await clearNotificationBadge();
  });
}
export function BrowserAlertsPreference({userId,publicKey,setupAvailable}:{userId:string;publicKey:string;setupAvailable:boolean}){
  // Keep first render identical on server and client.
  const [state,setState]=useState<State>({permission:"default",setup:"checking",busy:false});
  const [manageOpen,setManageOpen]=useState(false);
  const [standalone,setStandalone]=useState(false);
  const [apple,setApple]=useState(false);
  const [testNotice,setTestNotice]=useState("");
  useEffect(()=>{
    let cancelled=false;
    const check=async()=>{
      if(cancelled)return;
      setStandalone(installedMode());setApple(appleMobile());
      if(!supported()){setState(s=>({...s,permission:"unsupported",setup:"unsupported"}));return;}
      if(!setupAvailable){setState(s=>({...s,permission:Notification.permission,setup:"pending"}));return;}
      if(Notification.permission!=="granted"){setState(s=>({...s,permission:Notification.permission,setup:"ready"}));return;}
      try{
        await reconcileDeviceSubscription(userId,publicKey);
        if(!cancelled)setState(s=>({...s,permission:"granted",setup:"enabled"}));
      }catch{if(!cancelled)setState(s=>({...s,permission:Notification.permission,setup:"failed"}));}
    };
    const recover=()=>{if(!document.hidden)void check();};
    void Promise.resolve().then(check);
    window.addEventListener("focus",recover);window.addEventListener("pageshow",recover);
    document.addEventListener("visibilitychange",recover);
    return()=>{cancelled=true;window.removeEventListener("focus",recover);window.removeEventListener("pageshow",recover);document.removeEventListener("visibilitychange",recover);};
  },[userId,publicKey,setupAvailable]);

  async function enable(){
    if(state.busy||!setupAvailable||!['default','granted'].includes(state.permission)||state.permission==="unsupported")return;
    setState(s=>({...s,busy:true}));
    try{
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){setState(s=>({...s,permission,busy:false,setup:"ready"}));return;}
      if(!publicKey)throw Error("setup");
      await reconcileDeviceSubscription(userId,publicKey,true);
      setState({permission:"granted",busy:false,setup:"enabled"});
    }catch{
      setState(s=>({...s,busy:false,permission:typeof Notification==="undefined"?"unsupported":Notification.permission,setup:"failed"}));
    }
  }

  async function testDeviceAlert(){
    setTestNotice("");
    try{
      if(Notification.permission!=="granted")throw Error("permission");
      const registration=await activeRegistration();
      await registration.showNotification("EBA Hub",{body:"This is your device notification sound test.",silent:false,tag:"eba-hub-device-alert-test",icon:"/eba-hub-icon-192-20261219.png",data:{path:"/dashboard/settings"}});
      setTestNotice("Test alert displayed. If you did not hear a sound, check your device notification settings and volume.");
    }catch{setTestNotice("This device could not display a test alert. Check its notification permissions.");}
  }

  const status=state.setup==="checking"?"Checking":state.setup==="enabled"&&state.permission==="granted"?"On":
    state.permission==="denied"?"Blocked":state.setup==="unsupported"?"Unsupported":state.setup==="failed"?"Setup failed":state.setup==="pending"?"Setup unavailable":"Off";
  const permissionLabel=state.permission==="unsupported"?(apple&&!standalone?"Install app first":"Not supported"):state.permission==="granted"?"Allowed":state.permission==="denied"?"Blocked in browser":"Not requested";
  const subscriptionLabel=state.setup==="enabled"?"Active":state.setup==="unsupported"?"Not supported":state.setup==="checking"?"Checking":state.setup==="failed"?"Unavailable":state.setup==="pending"?"Not configured":"Not active";

  return <section className="eba-notification-control" aria-labelledby="browser-alerts-title">
    <header className="eba-notification-control__header"><span className="eba-notification-control__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span><h2 id="browser-alerts-title">{standalone?"Phone & device alerts":"Browser alerts"}</h2><span className="eba-notification-control__status" data-state={state.permission==="denied"?"blocked":state.setup} role="status">{status}</span>
    {state.setup==="enabled"||state.permission==="denied"?<button type="button" aria-expanded={manageOpen} aria-controls="browser-alerts-manage" onClick={()=>setManageOpen(value=>!value)}>Manage</button>:state.setup!=="unsupported"&&<button type="button" disabled={state.busy||state.setup==="checking"||!setupAvailable} onClick={enable}>{state.busy?"Enabling…":state.setup==="failed"?"Repair":"Enable"}</button>}</header>
    <dl className="eba-notification-control__details"><div><dt>Browser permission</dt><dd>{permissionLabel}</dd></div><div><dt>Push subscription</dt><dd>{subscriptionLabel}</dd></div></dl>
    <p className="eba-notification-control__help">Enable alerts on each device you use, including the installed phone app. Good Vibes quotes and work alerts arrive as device notifications.</p>
    {(state.permission==="denied"||state.setup==="unsupported"||state.setup==="pending"||state.setup==="failed")&&<p className="eba-notification-control__help" role="status">{state.permission==="denied"?(apple&&standalone?"Open iPhone or iPad Settings → Notifications → EBA Hub. Enable Allow Notifications, then reopen EBA Hub. Also check Focus and silent mode.":"Allow EBA Hub notifications in your browser or device notification settings, then reopen this app."):state.setup==="unsupported"?(apple&&!standalone?"On iPhone or iPad (iOS/iPadOS 16.4 or later), open EBA Hub in Safari, tap Share → Add to Home Screen, turn on Open as Web App if shown, then Add. Open the new EBA Hub icon, sign in and tap Enable in Settings. Notifications cannot be enabled from an ordinary browser tab.":"Push alerts are not available in this browser. Install EBA Hub on a supported device and enable notifications there."):state.setup==="pending"?"Push notifications are not configured for this workspace.":"This device could not be registered. Tap Repair to finish setting up alerts."}</p>}
    {apple&&standalone&&state.setup==="unsupported"&&<p className="eba-notification-control__help">Web Push requires iOS/iPadOS 16.4 or later. Update your device if needed, and reopen EBA Hub from its Home Screen icon.</p>}
    {manageOpen&&<div id="browser-alerts-manage" className="eba-notification-control__help"><p>Allow alert sounds in this device’s notification settings. A device can silence alerts in Focus, Do Not Disturb or silent mode.</p>{state.setup==="enabled"&&<button type="button" disabled={state.busy} onClick={enable}>{state.busy?"Checking…":"Refresh device registration"}</button>}</div>}
    {state.setup==="enabled"&&<div className="eba-notification-control__help"><button type="button" onClick={()=>void testDeviceAlert()}>Test device alert</button>{testNotice&&<p role="status">{testNotice}</p>}</div>}
    <WorkNotificationSoundPreference userId={userId}/>
  </section>;
}

export async function cleanupPushBeforeLogout(){await clearCurrentSubscription();}

export function PushAccountGuard({userId}:{userId:string}){
  useEffect(()=>{
    if(!("serviceWorker" in navigator))return;
    void serialize(async()=>{
      const previous=owner();
      if(!previous||previous===userId)return;
      const registration=await navigator.serviceWorker.getRegistration("/");
      const subscription=await registration?.pushManager?.getSubscription();
      if(subscription)await removeSubscription(subscription,previous);
      lastRegistration=null;
      try{localStorage.removeItem(accountKey);}catch{}
    }).catch(()=>undefined);
  },[userId]);
  return null;
}

export function AutomaticNotificationSetup({userId,publicKey,setupAvailable,offer=true}:{userId:string;publicKey:string;setupAvailable:boolean;offer?:boolean}){
  const [showPrompt,setShowPrompt]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    if(!supported())return;
    const reconcile=async()=>{
      try{
        if(!setupAvailable||cancelled){await activeRegistration();return;}
        if(Notification.permission==="denied"){setBlocked(true);setShowPrompt(false);return;}
        setBlocked(false);
        if(Notification.permission!=="granted"){
          await activeRegistration();
          let dismissed=false;try{dismissed=localStorage.getItem(dismissalKey(userId))==="true";}catch{}
          if(!cancelled){setFailed(false);setShowPrompt(!dismissed);}return;
        }
        await reconcileDeviceSubscription(userId,publicKey);
        if(!cancelled){setFailed(false);setShowPrompt(false);}
      }catch{if(!cancelled&&setupAvailable){setFailed(Notification.permission==="granted");setShowPrompt(Notification.permission!=="denied");}}
    };
    const recover=()=>{if(!document.hidden)void reconcile();};
    void reconcile();
    window.addEventListener("focus",recover);window.addEventListener("pageshow",recover);
    document.addEventListener("visibilitychange",recover);
    return()=>{cancelled=true;window.removeEventListener("focus",recover);window.removeEventListener("pageshow",recover);document.removeEventListener("visibilitychange",recover);};
  },[userId,publicKey,setupAvailable]);
  async function enable(){
    if(!setupAvailable||!supported()||busy)return;
    setBusy(true);
    try{
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission==="granted"){await reconcileDeviceSubscription(userId,publicKey,true);setFailed(false);setShowPrompt(false);}
      else if(permission==="denied"){setBlocked(true);setShowPrompt(false);}
      else{try{localStorage.setItem(dismissalKey(userId),"true");}catch{};setShowPrompt(false);}
    }catch{setFailed(true);setShowPrompt(true);}
    finally{setBusy(false);}
  }
  // Reconcile subscriptions on reopen/focus, but keep prompts away from work controls.
  if(!offer)return null;
  if(blocked)return <aside className="eba-push-onboarding" role="status"><strong>Notifications are blocked</strong><span>Allow notifications for EBA Hub in your browser or device settings, then reopen the app.</span><div className="eba-push-onboarding__actions"><button type="button" onClick={()=>setBlocked(false)} aria-label="Dismiss notification setup">Dismiss</button></div></aside>;
  if(!showPrompt)return null;
  return <aside className="eba-push-onboarding" aria-label="Enable EBA Hub notifications"><strong>{failed?"Finish setting up device alerts":"Stay up to date"}</strong><span>{failed?"Notification permission was granted, but this device could not be registered.":"Enable notifications for messages, approvals, tasks, meeting reminders and Good Vibes quotes on this device."}</span><div className="eba-push-onboarding__actions"><button type="button" disabled={busy} onClick={()=>void enable()}>{busy?"Enabling…":failed?"Repair":"Enable"}</button><button type="button" onClick={()=>{setShowPrompt(false);try{localStorage.setItem(dismissalKey(userId),"true");}catch{}}}>Later</button></div></aside>;
}

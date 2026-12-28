"use client";
import { useEffect, useState } from "react";
import { clearNotificationBadge } from "../notifications/badge";

type SetupState="checking"|"ready"|"enabled"|"pending"|"unsupported"|"failed";
type State={permission:NotificationPermission|"unsupported";setup:SetupState;busy:boolean};
const accountKey="eba-web-push-account";
let activeReconciliation: Promise<void> | null = null;

async function reconcileDeviceSubscription(userId:string,publicKey:string){
  if(activeReconciliation){await activeReconciliation;return;}
  activeReconciliation=(async()=>{
    const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"});
    let owner="";try{owner=localStorage.getItem(accountKey)??"";}catch{}
    let subscription=await registration.pushManager.getSubscription();
    if(owner&&owner!==userId&&subscription){
      await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId:owner}),credentials:"same-origin"}).catch(()=>undefined);
      await subscription.unsubscribe().catch(()=>false);subscription=null;
    }
    if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))});
    const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"});
    if(!response.ok)throw Error("subscription_reconcile");
    try{localStorage.setItem(accountKey,userId);}catch{}
  })();
  try{await activeReconciliation;}finally{activeReconciliation=null;}
}
async function clearCurrentSubscription(){
  let ownerId="";try{ownerId=localStorage.getItem(accountKey)??"";}catch{}
  try{const registration=await navigator.serviceWorker.getRegistration("/");const subscription=await registration?.pushManager.getSubscription();
    if(subscription&&ownerId){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId}),credentials:"same-origin"}).catch(()=>undefined);await subscription.unsubscribe().catch(()=>false);}
  }catch{/* best effort local device cleanup */}
  try{localStorage.removeItem(accountKey);}catch{}
  await clearNotificationBadge();
}

export function BrowserAlertsPreference({userId,publicKey,setupAvailable}:{userId:string;publicKey:string;setupAvailable:boolean}){
  // Keep the first render identical on the server and browser. Browser APIs are
  // read only in the effect after hydration, so permission-dependent controls
  // cannot change the initial HTML tree.
  const [state,setState]=useState<State>({permission:"default",setup:"checking",busy:false});
  const [manageOpen,setManageOpen]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||typeof Notification==="undefined"){
      void Promise.resolve().then(()=>{if(!cancelled)setState(s=>({...s,permission:"unsupported",setup:"unsupported"}));});
      return()=>{cancelled=true;};
    }
    if(!setupAvailable){
      void Promise.resolve().then(()=>{if(!cancelled)setState(s=>({...s,permission:Notification.permission,setup:"pending"}));});
      return()=>{cancelled=true;};
    }
    void navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"}).then(async registration=>{
      let previous="";try{previous=localStorage.getItem(accountKey)??"";}catch{}
      if(previous&&previous!==userId){
        const old=await registration.pushManager.getSubscription();
        if(old){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:old.endpoint,ownerId:previous}),credentials:"same-origin"}).catch(()=>undefined);await old.unsubscribe().catch(()=>false);}
        await clearNotificationBadge();
        try{localStorage.removeItem(accountKey);}catch{}
        if(!cancelled)setState(s=>({...s,permission:Notification.permission,setup:"pending"}));
        return;
      }
      if(previous===userId&&Notification.permission==="granted"){
        const subscription=await registration.pushManager.getSubscription();
        if(subscription){
          const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"}).catch(()=>null);
          if(response?.ok){if(!cancelled)setState(s=>({...s,permission:"granted",setup:"enabled"}));return;}
        }
      }
      if(!cancelled)setState(s=>({...s,permission:Notification.permission,setup:"ready"}));
    }).catch(()=>{if(!cancelled)setState(s=>({...s,permission:typeof Notification==="undefined"?"unsupported":Notification.permission,setup:"failed"}));});
    return()=>{cancelled=true;};
  },[userId,publicKey,setupAvailable]);

  async function enable(){
    if(state.busy||!setupAvailable||!['default','granted'].includes(state.permission)||state.permission==="unsupported"||state.setup==="enabled")return;
    setState(s=>({...s,busy:true}));
    try{
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){
        setState(s=>({...s,permission,busy:false,setup:"ready"}));return;
      }
      if(!publicKey)throw Error("setup");
      const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"});
      let subscription=await registration.pushManager.getSubscription();
      subscription??=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))});
      const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"});
      if(!response.ok)throw Error("setup");
      try{localStorage.setItem(accountKey,userId);}catch{}
      setState({permission:"granted",busy:false,setup:"enabled"});
    }catch{
      setState(s=>({...s,busy:false,permission:typeof Notification==="undefined"?"unsupported":Notification.permission,setup:"failed"}));
    }
  }

  const status=state.setup==="checking"?"Checking":state.setup==="enabled"&&state.permission==="granted"?"On":
    state.permission==="denied"?"Blocked":state.setup==="unsupported"?"Unsupported":state.setup==="failed"?"Setup failed":state.setup==="pending"?"Setup unavailable":"Off";
  const permissionLabel=state.permission==="unsupported"?"Not supported":state.permission==="granted"?"Allowed":state.permission==="denied"?"Blocked in browser":"Not requested";
  const subscriptionLabel=state.setup==="enabled"?"Active":state.setup==="unsupported"?"Not supported":state.setup==="checking"?"Checking":state.setup==="failed"?"Unavailable":state.setup==="pending"?"Not configured":"Not active";

  return <section className="eba-notification-control" aria-labelledby="browser-alerts-title">
    <header className="eba-notification-control__header"><span className="eba-notification-control__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span><h2 id="browser-alerts-title">Browser alerts</h2><span className="eba-notification-control__status" data-state={state.permission==="denied"?"blocked":state.setup} role="status">{status}</span>
    {state.setup==="enabled"||state.permission==="denied"?<button type="button" aria-expanded={manageOpen} aria-controls="browser-alerts-manage" onClick={()=>setManageOpen(value=>!value)}>Manage</button>:state.setup!=="unsupported"&&<button type="button" disabled={state.busy||state.setup==="checking"||!setupAvailable} onClick={enable}>{state.busy?"Enabling…":"Enable"}</button>}</header>
    <dl className="eba-notification-control__details"><div><dt>Browser permission</dt><dd>{permissionLabel}</dd></div><div><dt>Push subscription</dt><dd>{subscriptionLabel}</dd></div></dl>
    {(state.permission==="denied"||state.setup==="unsupported"||state.setup==="pending"||state.setup==="failed")&&<p className="eba-notification-control__help" role="status">{state.permission==="denied"?"Allow notifications for this site in your browser settings, then reload this page.":state.setup==="unsupported"?"This browser does not support push notifications.":state.setup==="pending"?"Push notifications are not configured for this workspace.":"Browser alerts could not be set up. Check your connection and try again."}</p>}
    {manageOpen&&<p id="browser-alerts-manage" className="eba-notification-control__help">To change browser permission, open this site’s notification settings in your browser, then reload EBA Hub.</p>}
  </section>;
}

export async function cleanupPushBeforeLogout(){await clearCurrentSubscription();}

export function PushAccountGuard({userId}:{userId:string}){
  useEffect(()=>{
    if(!("serviceWorker" in navigator))return;
    void navigator.serviceWorker.getRegistration("/").then(async registration=>{
      registration??=await navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"});
      let previous="";try{previous=localStorage.getItem(accountKey)??"";}catch{}
      const subscription=await registration.pushManager.getSubscription();
      if(previous&&previous!==userId&&subscription){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId:previous}),credentials:"same-origin"}).catch(()=>undefined);await subscription.unsubscribe().catch(()=>false);}
      if(previous!==userId)try{localStorage.removeItem(accountKey);}catch{}
    }).catch(()=>undefined);
  },[userId]);
  return null;
}

export function AutomaticNotificationSetup({userId,publicKey,setupAvailable,offer=true}:{userId:string;publicKey:string;setupAvailable:boolean;offer?:boolean}){
  const [showPrompt,setShowPrompt]=useState(false);
  const [blocked,setBlocked]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||typeof Notification==="undefined")return;
    void (async()=>{
      try{
        await navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"});
        if(!setupAvailable)return;
        if(Notification.permission==="denied"){if(!cancelled)setBlocked(true);return;}
        if(Notification.permission!=="granted"){
          if(!cancelled){let dismissed=false;try{dismissed=localStorage.getItem(`eba-push-onboarding-dismissed:${userId}`)==="true";}catch{};setShowPrompt(!dismissed);}
          return;
        }
        await reconcileDeviceSubscription(userId,publicKey);
      }catch{if(!cancelled&&typeof Notification!=="undefined"&&Notification.permission==="default")setShowPrompt(true);}
    })();
    return()=>{cancelled=true;};
  },[userId,publicKey,setupAvailable]);
  async function enable(){
    if(!setupAvailable||typeof Notification==="undefined")return;
    try{
      const permission=await Notification.requestPermission();
      if(permission==="granted"){await reconcileDeviceSubscription(userId,publicKey);setShowPrompt(false);}
      else if(permission==="denied"){setBlocked(true);setShowPrompt(false);}
      else{try{localStorage.setItem(`eba-push-onboarding-dismissed:${userId}`,"true");}catch{};setShowPrompt(false);}
    }catch{setShowPrompt(false);}
  }
  // Reconcile already permitted subscriptions on every page, but keep the
  // optional invitation on Overview, away from working controls.
  if(!offer)return null;
  if(blocked)return <aside className="eba-push-onboarding" role="status"><strong>Notifications are blocked</strong><span>Allow notifications for EBA Hub in your browser or device settings, then reopen the app.</span><div className="eba-push-onboarding__actions"><button type="button" onClick={()=>setBlocked(false)} aria-label="Dismiss notification setup">Dismiss</button></div></aside>;
  if(!showPrompt)return null;
  return <aside className="eba-push-onboarding" aria-label="Enable EBA Hub notifications"><strong>Stay up to date</strong><span>Enable notifications for messages, tasks and meeting reminders.</span><div className="eba-push-onboarding__actions"><button type="button" onClick={()=>void enable()}>Enable</button><button type="button" onClick={()=>{setShowPrompt(false);try{localStorage.setItem(`eba-push-onboarding-dismissed:${userId}`,"true");}catch{}}}>Later</button></div></aside>;
}

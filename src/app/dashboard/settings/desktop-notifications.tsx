"use client";
import { useEffect, useState } from "react";

type SetupState="checking"|"ready"|"enabled"|"pending"|"unsupported";
type HelpReason="permission-blocked"|"permission-not-granted"|"setup-pending"|null;
type State={permission:NotificationPermission|"unsupported";setup:SetupState;busy:boolean;helpReason:HelpReason};
const accountKey="eba-web-push-account";

async function clearCurrentSubscription(){
  let ownerId="";try{ownerId=localStorage.getItem(accountKey)??"";}catch{}
  try{const registration=await navigator.serviceWorker.getRegistration("/");const subscription=await registration?.pushManager.getSubscription();
    if(subscription&&ownerId){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId}),credentials:"same-origin"}).catch(()=>undefined);await subscription.unsubscribe().catch(()=>false);}
  }catch{/* best effort local device cleanup */}
  try{localStorage.removeItem(accountKey);}catch{}
  try{const registration=await navigator.serviceWorker.getRegistration("/");registration?.active?.postMessage({type:"eba-clear-badge"});if("clearAppBadge" in navigator)await navigator.clearAppBadge();}catch{}
}

export function DesktopNotifications({userId,publicKey,setupAvailable}:{userId:string;publicKey:string;setupAvailable:boolean}){
  // Keep the first render identical on the server and browser. Browser APIs are
  // read only in the effect after hydration, so permission-dependent controls
  // cannot change the initial HTML tree.
  const [state,setState]=useState<State>({permission:"default",setup:"checking",busy:false,helpReason:null});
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
    void navigator.serviceWorker.register("/sw.js",{scope:"/"}).then(async registration=>{
      let previous="";try{previous=localStorage.getItem(accountKey)??"";}catch{}
      if(previous&&previous!==userId){
        const old=await registration.pushManager.getSubscription();
        if(old){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:old.endpoint,ownerId:previous}),credentials:"same-origin"}).catch(()=>undefined);await old.unsubscribe().catch(()=>false);}
        if("clearAppBadge" in navigator)await navigator.clearAppBadge().catch(()=>{});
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
    }).catch(()=>{if(!cancelled)setState(s=>({...s,setup:"pending",helpReason:"setup-pending"}));});
    return()=>{cancelled=true;};
  },[userId,publicKey,setupAvailable]);

  async function enable(){
    if(state.busy||!setupAvailable||!['default','granted'].includes(state.permission)||state.permission==="unsupported"||state.setup==="enabled")return;
    setState(s=>({...s,busy:true,helpReason:null}));
    try{
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){
        setState(s=>({...s,permission,busy:false,setup:"ready",helpReason:permission==="denied"?"permission-blocked":"permission-not-granted"}));return;
      }
      if(!publicKey)throw Error("setup");
      const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
      let subscription=await registration.pushManager.getSubscription();
      subscription??=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))});
      const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"});
      if(!response.ok)throw Error("setup");
      try{localStorage.setItem(accountKey,userId);}catch{}
      setState({permission:"granted",busy:false,setup:"enabled",helpReason:null});
    }catch{
      setState(s=>({...s,busy:false,permission:typeof Notification==="undefined"?"unsupported":Notification.permission,setup:"pending",helpReason:"setup-pending"}));
    }
  }

  const status=state.setup==="checking"?"Checking…":state.setup==="enabled"&&state.permission==="granted"?"Enabled":
    state.permission==="denied"?"Permission blocked":state.setup==="pending"?"Setup pending":state.setup==="unsupported"||state.permission==="granted"?"Unavailable":"Not enabled";
  const helpText=state.helpReason==="permission-blocked"||state.permission==="denied"
    ?"Notifications are blocked by your browser. Open EBA Hub’s site permissions, allow notifications, then reload this page. Hub inbox notifications remain available."
    :state.helpReason==="permission-not-granted"
      ?"Browser permission was not granted. You can allow it later from EBA Hub’s site permissions. Hub inbox notifications remain available."
      :status==="Setup pending"
        ?"Desktop notification setup is not available yet. Try again later or contact an Admin. Hub inbox notifications remain available."
      :status==="Unavailable"
        ?"Desktop alerts are unavailable on this device. Try reloading Settings later or contact an Admin. Hub inbox notifications remain available."
        :"Enable asks your browser to allow desktop alerts on this device. Browser and operating-system settings, Do Not Disturb, volume, sleep and network availability can still affect delivery. Hub inbox notifications remain available.";

  return <section className="eba-push-settings" aria-labelledby="desktop-push-title">
    <div className="eba-push-settings__row">
      <span className="eba-push-settings__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
      <h2 id="desktop-push-title">Desktop notifications</h2>
      <span className="eba-push-settings__status" data-enabled={status==="Enabled"}>{status}</span>
      {state.setup!=="checking"&&state.setup!=="enabled"&&['default','granted'].includes(state.permission)&&<button className="eba-push-settings__enable" type="button" disabled={state.busy} onClick={setupAvailable?enable:()=>window.location.reload()}>{state.busy?(state.permission==="granted"?"Retrying…":"Enabling…"):setupAvailable&&state.permission==="default"?"Enable":"Retry"}</button>}
      <details className="eba-push-settings__help"><summary>Help</summary><p>{helpText}</p></details>
    </div>
  </section>;
}

export async function cleanupPushBeforeLogout(){await clearCurrentSubscription();}

export function PushAccountGuard({userId}:{userId:string}){
  useEffect(()=>{
    if(!("serviceWorker" in navigator))return;
    void navigator.serviceWorker.getRegistration("/").then(async registration=>{
      if(!registration)return;
      let previous="";try{previous=localStorage.getItem(accountKey)??"";}catch{}
      if(previous===userId)return;
      const subscription=await registration.pushManager.getSubscription();
      if(subscription&&previous){await fetch("/api/web-push/subscriptions",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({endpoint:subscription.endpoint,ownerId:previous}),credentials:"same-origin"}).catch(()=>undefined);await subscription.unsubscribe().catch(()=>false);}
      if("clearAppBadge" in navigator)await navigator.clearAppBadge().catch(()=>{});
      try{localStorage.setItem(accountKey,userId);}catch{}
    }).catch(()=>undefined);
  },[userId]);
  return null;
}

"use client";
import { useEffect, useState } from "react";
import { clearNotificationBadge } from "../notifications/badge";

type SetupState="checking"|"ready"|"enabled"|"pending"|"unsupported";
type State={permission:NotificationPermission|"unsupported";setup:SetupState;busy:boolean};
const accountKey="eba-web-push-account";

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
    }).catch(()=>{if(!cancelled)setState(s=>({...s,setup:"pending"}));});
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
      const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
      let subscription=await registration.pushManager.getSubscription();
      subscription??=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))});
      const response=await fetch("/api/web-push/subscriptions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(subscription),credentials:"same-origin"});
      if(!response.ok)throw Error("setup");
      try{localStorage.setItem(accountKey,userId);}catch{}
      setState({permission:"granted",busy:false,setup:"enabled"});
    }catch{
      setState(s=>({...s,busy:false,permission:typeof Notification==="undefined"?"unsupported":Notification.permission,setup:"pending"}));
    }
  }

  const status=state.setup==="checking"?"Checking…":state.setup==="enabled"&&state.permission==="granted"?"On":
    state.permission==="denied"?"Blocked in browser":state.setup==="unsupported"||state.setup==="pending"?"Unavailable":"Off";

  return <div className="eba-notification-control" role="group" aria-labelledby="browser-alerts-title">
    <h2 id="browser-alerts-title">Browser alerts</h2>
    <span className="eba-notification-control__status" role="status">{status}</span>
    {setupAvailable&&state.setup!=="checking"&&state.setup!=="enabled"&&['default','granted'].includes(state.permission)&&<button type="button" disabled={state.busy} onClick={enable}>{state.busy?"Enabling…":"Enable"}</button>}
  </div>;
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
      await clearNotificationBadge();
      try{localStorage.setItem(accountKey,userId);}catch{}
    }).catch(()=>undefined);
  },[userId]);
  return null;
}

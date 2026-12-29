"use client";
import { useEffect, useState } from "react";

let checkedAt=0, pending=false;
// Connectivity protection must not depend on notification permission or VAPID
// configuration. We reuse the same scope/worker; no permission prompt or cache.
export function AppRecovery(){
  const [offline,setOffline]=useState(false);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const sync=()=>{
      const disconnected=navigator.onLine===false;
      setOffline(disconnected);
      if(disconnected||document.hidden||pending||!("serviceWorker" in navigator)||Date.now()-checkedAt<300_000)return;
      if(timer!==undefined)return;
      timer=setTimeout(()=>{
        timer=undefined;
        if(document.hidden||navigator.onLine===false||pending)return;
        pending=true;checkedAt=Date.now();
        void navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"}).catch(()=>{checkedAt=Date.now()-270_000;}).finally(()=>{pending=false;});
      },1000);
    };
    sync();
    window.addEventListener("online",sync);window.addEventListener("offline",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{clearTimeout(timer);window.removeEventListener("online",sync);window.removeEventListener("offline",sync);document.removeEventListener("visibilitychange",sync);};
  },[]);
  return offline?<div className="eba-connection-status" role="status">Offline · Reconnect to update</div>:null;
}

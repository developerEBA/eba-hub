"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { markNotification } from "./actions";
import { NotificationChime } from "./notification-chime";

export function NotificationUpdates({latestUnreadId,unreadNotifications,userId,unreadMessageCount=0}:{latestUnreadId?:number;unreadNotifications?:{id:number;conversationId:string|null}[];userId?:string;unreadMessageCount?:number}={}) {
  const router = useRouter();
  useEffect(() => {
    const source = new EventSource("/dashboard/connect/events");
    let connected=false;
    let initialHandshake=true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (event?: MessageEvent<string>) => {
      if (event && event.data !== "ready" && event.data !== "changed") return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => router.refresh(), 150);
    };
    const onRealtime=(event:MessageEvent<string>)=>{
      if(event.data==="ready"){
        connected=true;
        if(initialHandshake){initialHandshake=false;return;}
      }
      refresh(event);
    };
    const onError=()=>{connected=false;refresh()};
    const onAccessRevoked=()=>{source.close();router.refresh()};
    source.addEventListener("refresh", onRealtime);
    source.addEventListener("access-revoked",onAccessRevoked);
    source.addEventListener("error", onError);
    const poll=(force=false)=>{if(document.hidden||(!force&&connected))return;router.refresh()};
    const timer=setInterval(()=>poll(),20000);
    const recover=()=>poll(true);
    const recoverVisible=()=>{if(!document.hidden)poll(true)};
    const pushMessage=()=>{router.refresh();};
    navigator.serviceWorker?.addEventListener("message",pushMessage);
    window.addEventListener("focus",recover);
    document.addEventListener("visibilitychange",recoverVisible);
    return () => {
      clearTimeout(refreshTimer);
      clearInterval(timer);
      window.removeEventListener("focus",recover);
      document.removeEventListener("visibilitychange",recoverVisible);
      navigator.serviceWorker?.removeEventListener("message",pushMessage);
      source.removeEventListener("refresh",onRealtime);
      source.removeEventListener("access-revoked",onAccessRevoked);
      source.removeEventListener("error",onError);
      source.close();
    };
  }, [router,userId]);
  useEffect(()=>{
    const title=unreadMessageCount?`(${unreadMessageCount}) EBA Hub`:"EBA Hub";document.title=title;
    if(!("serviceWorker" in navigator))return;
    void navigator.serviceWorker.getRegistration("/").then(reg=>{
      if(!reg)return;
      const badge=reg as ServiceWorkerRegistration&{setAppBadge?:(count?:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
      if(unreadMessageCount&&badge.setAppBadge)void badge.setAppBadge(unreadMessageCount).catch(()=>{});
      if(!unreadMessageCount&&badge.clearAppBadge)void badge.clearAppBadge().catch(()=>{});
    }).catch(()=>{});
  },[unreadMessageCount,userId]);
  return <NotificationChime latestUnreadId={latestUnreadId} unreadNotifications={unreadNotifications} userId={userId}/>;
}

export function MarkRead({ id, label }: { id: number | "all"; label: string }) {
  const [error, action, pending] = useActionState(markNotification, null);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

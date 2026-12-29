"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markNotification } from "./actions";
import { NotificationChime } from "./notification-chime";
import { acknowledgeNotificationDelivery } from "../connect/notification-delivery";
import type { NotificationSnapshot } from "./snapshot";

export function NotificationUpdates({latestUnreadId,unreadNotifications,userId,unreadCount,unreadMessageCount=0}:{latestUnreadId?:number;unreadNotifications?:{id:number;conversationId:string|null}[];userId?:string;unreadCount?:number;unreadMessageCount?:number}={}) {
  const router = useRouter();
  const expected = useRef<NotificationSnapshot | null>(null);
  useEffect(()=>{
    expected.current=unreadCount===undefined?null:{ids:(unreadNotifications??[]).map(item=>item.id),unreadCount,unreadMessageCount};
  },[unreadNotifications,unreadCount,unreadMessageCount]);
  const received = useRef<{ userId?: string; ids: Set<number> }>({ ids: new Set() });
  useEffect(() => {
    if (!userId) return;
    if (received.current.userId !== userId) received.current = { userId, ids: new Set() };
    const completed = received.current.ids;
    let stopped = false;
    let pending = false;
    const deliver = async () => {
      if (pending || stopped || document.hidden || navigator.onLine===false) return;
      const ids = (unreadNotifications ?? []).filter(item => item.conversationId && !completed.has(item.id)).map(item => item.id);
      if (!ids.length) return;
      pending = true;
      try {
        if (await acknowledgeNotificationDelivery(fetch, ids, userId) && !stopped) {
          ids.forEach(id => completed.add(id));
          // Bound per-tab memory across a long-running Hub session.
          while (completed.size > 1000) completed.delete(completed.values().next().value!);
        }
      } catch { /* Retry on the next visible notification snapshot or reconnect. */ }
      finally { pending = false; }
    };
    void deliver();
    window.addEventListener("online", deliver);
    window.addEventListener("focus", deliver);
    document.addEventListener("visibilitychange", deliver);
    const timer = setInterval(deliver, 30000);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", deliver);
      window.removeEventListener("focus", deliver);
      document.removeEventListener("visibilitychange", deliver);
    };
  }, [userId, unreadNotifications]);
  useEffect(() => {
    let source:EventSource|undefined;
    let connected=false;
    let initialHandshake=true;
    let snapshotReceived=false;
    let stopped=false;
    let lastFullRefresh=Date.now();
    const dashboardStale=()=>Date.now()-lastFullRefresh>=300000;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (event?: MessageEvent<string>) => {
      if (stopped || document.hidden || navigator.onLine===false || (event && event.data !== "ready" && event.data !== "changed")) return;
      // Coalesce notification updates, focus, visibility and push signals without
      // postponing the refresh indefinitely during a burst of notifications.
      if (refreshTimer !== undefined) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        if(!stopped&&!document.hidden&&navigator.onLine!==false){lastFullRefresh=Date.now();router.refresh();}
      }, 150);
    };
    const onSnapshot=(event:MessageEvent<string>)=>{
      try {
        const next=JSON.parse(event.data) as NotificationSnapshot;
        if(!Array.isArray(next.ids)||!Number.isSafeInteger(next.unreadCount)||!Number.isSafeInteger(next.unreadMessageCount))return;
        snapshotReceived=true;
        const current=expected.current;
        if(!current||next.unreadCount!==current.unreadCount||next.unreadMessageCount!==current.unreadMessageCount||next.ids.join(",")!==current.ids.join(",")){window.dispatchEvent(new Event("eba-notifications-changed"));refresh();}
      } catch { /* Legacy/error fallback refreshes on ready. */ }
    };
    const onRealtime=(event:MessageEvent<string>)=>{
      if(event.data==="ready"){
        const alreadyConnected=connected;
        connected=true;
        clearTimeout(reconnectTimer);
        reconnectTimer=undefined;
        const hasSnapshot=snapshotReceived;snapshotReceived=false;
        if(initialHandshake){initialHandshake=false;return;}
        if(alreadyConnected||hasSnapshot)return;
      }
      if(event.data==="changed")window.dispatchEvent(new Event("eba-notifications-changed"));
      refresh(event);
    };
    const onError=()=>{
      if(stopped||(!connected&&!initialHandshake))return;
      connected=false;
      initialHandshake=false;
      // The server intentionally closes streams after 50s and the client
      // reconnects after 2s. Let the ready event catch up once instead of
      // refreshing the whole dashboard on both error and ready.
      reconnectTimer=setTimeout(()=>{
        reconnectTimer=undefined;
        if(!connected&&!document.hidden)refresh();
      },4000);
    };
    const onAccessRevoked=()=>{
      stopped=true;
      clearTimeout(refreshTimer);
      clearTimeout(reconnectTimer);
      source?.close();
      router.refresh();
    };
    const connect=()=>{
      if(stopped||document.hidden||navigator.onLine===false||source)return;
      source=new EventSource("/dashboard/connect/events");
      source.addEventListener("notification-snapshot",onSnapshot);
      source.addEventListener("refresh",onRealtime);
      source.addEventListener("access-revoked",onAccessRevoked);
      source.addEventListener("error",onError);
    };
    const pause=()=>{
      source?.removeEventListener("notification-snapshot",onSnapshot);
      source?.removeEventListener("refresh",onRealtime);
      source?.removeEventListener("access-revoked",onAccessRevoked);
      source?.removeEventListener("error",onError);
      source?.close();source=undefined;connected=false;snapshotReceived=false;
      clearTimeout(refreshTimer);refreshTimer=undefined;
      clearTimeout(reconnectTimer);reconnectTimer=undefined;
    };
    connect();
    const poll=(force=false)=>{
      if(document.hidden||stopped||navigator.onLine===false)return;
      // Other dashboard totals may change without a notification. A visible
      // dashboard gets bounded eventual freshness, no idle hidden traffic.
      if(dashboardStale()||force||(!connected&&reconnectTimer===undefined))refresh();
    };
    const timer=setInterval(()=>poll(),20000);
    const recover=()=>{
      if(document.hidden||stopped||navigator.onLine===false)return;
      if(!source){connect();if(dashboardStale())refresh();return;}
      if(dashboardStale())refresh();
    };
    const recoverVisible=()=>{
      if(document.hidden){pause();initialHandshake=false;}
      else recover();
    };
    const pushMessage=(event:MessageEvent)=>{if(event.data?.type==="eba-push-refresh"){window.dispatchEvent(new Event("eba-notifications-changed"));refresh();}};
    navigator.serviceWorker?.addEventListener("message",pushMessage);
    window.addEventListener("focus",recover);
    window.addEventListener("online",recover);
    document.addEventListener("visibilitychange",recoverVisible);
    return () => {
      stopped=true;
      clearTimeout(refreshTimer);
      clearTimeout(reconnectTimer);
      clearInterval(timer);
      window.removeEventListener("focus",recover);
      window.removeEventListener("online",recover);
      document.removeEventListener("visibilitychange",recoverVisible);
      navigator.serviceWorker?.removeEventListener("message",pushMessage);
      pause();
    };
  }, [router,userId]);
  useEffect(()=>{
    const title=unreadMessageCount?`(${unreadMessageCount}) EBA Hub`:"EBA Hub";document.title=title;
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

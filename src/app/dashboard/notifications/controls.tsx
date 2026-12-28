"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markNotification } from "./actions";
import { NotificationChime } from "./notification-chime";
import { acknowledgeNotificationDelivery } from "../connect/notification-delivery";

export function NotificationUpdates({latestUnreadId,unreadNotifications,userId,unreadMessageCount=0}:{latestUnreadId?:number;unreadNotifications?:{id:number;conversationId:string|null}[];userId?:string;unreadMessageCount?:number}={}) {
  const router = useRouter();
  const received = useRef<{ userId?: string; ids: Set<number> }>({ ids: new Set() });
  useEffect(() => {
    if (!userId) return;
    if (received.current.userId !== userId) received.current = { userId, ids: new Set() };
    const completed = received.current.ids;
    let stopped = false;
    let pending = false;
    const deliver = async () => {
      if (pending || stopped || document.hidden) return;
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
    const source = new EventSource("/dashboard/connect/events");
    let connected=false;
    let initialHandshake=true;
    let stopped=false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (event?: MessageEvent<string>) => {
      if (stopped || (event && event.data !== "ready" && event.data !== "changed")) return;
      // Coalesce notification updates, focus, visibility and push signals without
      // postponing the refresh indefinitely during a burst of notifications.
      if (refreshTimer !== undefined) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        if(!stopped) router.refresh();
      }, 150);
    };
    const onRealtime=(event:MessageEvent<string>)=>{
      if(event.data==="ready"){
        const alreadyConnected=connected;
        connected=true;
        clearTimeout(reconnectTimer);
        reconnectTimer=undefined;
        if(initialHandshake){initialHandshake=false;return;}
        if(alreadyConnected)return;
      }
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
      source.close();
      router.refresh();
    };
    source.addEventListener("refresh", onRealtime);
    source.addEventListener("access-revoked",onAccessRevoked);
    source.addEventListener("error", onError);
    const poll=(force=false)=>{if(document.hidden||stopped||(!force&&(connected||reconnectTimer!==undefined)))return;refresh()};
    const timer=setInterval(()=>poll(),20000);
    const recover=()=>poll(true);
    const recoverVisible=()=>{if(!document.hidden)poll(true)};
    const pushMessage=(event:MessageEvent)=>{if(event.data?.type==="eba-push-refresh")refresh();};
    navigator.serviceWorker?.addEventListener("message",pushMessage);
    window.addEventListener("focus",recover);
    document.addEventListener("visibilitychange",recoverVisible);
    return () => {
      stopped=true;
      clearTimeout(refreshTimer);
      clearTimeout(reconnectTimer);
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

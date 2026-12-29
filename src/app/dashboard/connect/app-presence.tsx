"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createActiveChatPresence } from "./active-chat-presence";
import { isConversationId } from "./model";

const endpoint = "/dashboard/connect/app-presence";
const onlinePeople = createContext<ReadonlySet<string> | null>(null);
export type AppPresence = "online" | "offline" | "unknown";
export const presenceLabel = (presence: AppPresence) => presence === "online" ? "Online" : presence === "offline" ? "Offline" : "Checking status";

/** One foreground lease per mounted authenticated dashboard tab; group-room
 * read presence is independent. An unclean exit is bounded by server expiry. */
export function AppPresenceHeartbeat({ userId }: { userId: string }) {
  useEffect(() => {
    const session = crypto.randomUUID();
    let denied = false;
    let everActive = false;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const send = async (active: boolean) => {
      if (denied||(!active&&!everActive)) return;
      if(active && navigator.onLine === false) return;
      if(active)everActive=true;
      clearTimeout(retry);
      const request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 8000);
      try {
        const response = await fetch(endpoint, {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ session, active, expectedUserId: userId }),
          keepalive: !active,
          signal: request.signal,
        });
        if (response.status === 403 || response.status === 401 || response.redirected) denied = true;
        if (!response.ok || response.redirected) throw Error("Presence heartbeat failed");
      } catch {
        // A slow or interrupted request is not a permanent account denial.
        // Retry promptly while visible, without polling during network loss.
        if (active && !stopped && !denied && !document.hidden && navigator.onLine !== false)
          retry = setTimeout(() => controller.update(true, true), 5000);
      } finally { clearTimeout(timeout); }
    };
    const controller = createActiveChatPresence(send);
    const refresh = () => controller.update(!document.hidden);
    const heartbeat = setInterval(() => {
      if (!document.hidden) controller.update(true, true);
    }, 20000);
    const leave = () => controller.update(false);
    const reopen = () => controller.update(!document.hidden, true);
    controller.update(!document.hidden, true);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", reopen);
    window.addEventListener("online", reopen);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", reopen);
      window.removeEventListener("online", reopen);
      controller.dispose();
    };
  }, [userId]);
  return null;
}

/** One bounded live-status request per Connect view, never a request per
 * avatar. No presence timestamps, room activity, or page paths are returned. */
export function AppPresenceProvider({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: AbortController | undefined;
    let generation = 0;
    const check = async () => {
      if (stopped || document.hidden || pending || navigator.onLine === false) return;
      const request = new AbortController();
      pending = request;
      const version = ++generation;
      const timeout = setTimeout(() => request.abort(), 5000);
      try {
        const response = await fetch(endpoint, { credentials: "same-origin", cache: "no-store", signal: request.signal });
        if (!response.ok || response.redirected) throw Error("Presence unavailable");
        const result = await response.json() as { online?: unknown };
        if (!Array.isArray(result.online) || !result.online.every(isConversationId)) throw Error("Presence unavailable");
        if (!stopped && version === generation && !document.hidden)
          setOnline(new Set(result.online));
      } catch {
        if (!stopped && version === generation) setOnline(null);
      } finally {
        clearTimeout(timeout);
        if (pending === request) pending = undefined;
        if (!stopped && version === generation && !document.hidden) timer = setTimeout(check, 8000);
      }
    };
    const refresh = () => {
      clearTimeout(timer);
      generation++;
      pending?.abort();
      pending = undefined;
      if (document.hidden || navigator.onLine === false) setOnline(null);
      else void check();
    };
    void check();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      stopped = true;
      clearTimeout(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  return <onlinePeople.Provider value={online}>{children}</onlinePeople.Provider>;
}

export function useAppPresence(userId?: string): AppPresence {
  const online = useContext(onlinePeople);
  return !online || !userId ? "unknown" : online.has(userId) ? "online" : "offline";
}

export function PresenceAvatar({ userId, children }: { userId?: string; children: ReactNode }) {
  const presence = useAppPresence(userId);
  const label = presenceLabel(presence);
  return <span className="eba-connect__presence-avatar">
    {children}
    {userId && <span className="eba-connect__presence-dot" data-online={presence === "unknown" ? undefined : presence === "online"} data-presence={presence} role="img" aria-label={label} title={label}/>}
  </span>;
}

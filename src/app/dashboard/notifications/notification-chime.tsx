"use client";
import { useEffect } from "react";
import { hasUnviewedNotification } from "./notification-chime-model";
let context: AudioContext | null = null;

export function playNotificationTone(audio: AudioContext) {
  [659.25, 880, 659.25, 1046.5].forEach((frequency, index) => {
    const oscillator = audio.createOscillator(),
      gain = audio.createGain(),
      at = audio.currentTime + index * 0.16;
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.48, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.48);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(at);
    oscillator.stop(at + 0.5);
  });
}
export function NotificationChime({ latestUnreadId, unreadNotifications, userId }: { latestUnreadId?: number; unreadNotifications?: { id: number; conversationId: string | null }[]; userId?: string }) {
  useEffect(() => {
    const unlock = () => {
      try {
        context ??= new AudioContext();
        void context.resume().catch(() => undefined);
      } catch {
        context = null;
      }
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);
  useEffect(() => {
    if (latestUnreadId === undefined) return;
    try {
      const key = `eba-notification-last-sound:${userId ?? "current-user"}`;
      const first = localStorage.getItem(key);
      const prior = Number(first ?? latestUnreadId);
      const incoming = unreadNotifications ? unreadNotifications.filter(item => item.id > prior) : latestUnreadId > prior ? [{ id: latestUnreadId, conversationId: null }] : [];
      if (first === null) localStorage.setItem(key,String(latestUnreadId));
      if (incoming.length > 0) {
        const visible = document.visibilityState === undefined || document.visibilityState === "visible";
        const focused = typeof document.hasFocus !== "function" || document.hasFocus();
        const activeChat = typeof window !== "undefined" && window.location.pathname === "/dashboard/connect" && visible && focused
          ? new URLSearchParams(window.location.search).get("chat")
          : null;
        const hasUnviewedAlert = hasUnviewedNotification(incoming, activeChat, visible, focused);
        if (hasUnviewedAlert) {
          const playOnce=()=>{
            const shared=Number(localStorage.getItem(key)??latestUnreadId);
            if(latestUnreadId<=shared)return;
            localStorage.setItem(key,String(latestUnreadId));
            if(context?.state==="running")playNotificationTone(context);
            if("vibrate" in navigator)navigator.vibrate([220,100,220]);
          };
          const locks=navigator as Navigator&{locks?:{request:(name:string,callback:()=>void)=>Promise<void>}};
          if(locks.locks)void locks.locks.request("eba-hub-notification-sound",playOnce).catch(()=>{});else playOnce();
        }
      }
    } catch {
      return;
    }
  }, [latestUnreadId,unreadNotifications,userId]);
  return null;
}

"use client";
import { useEffect, useRef, useState } from "react";
import { notificationSoundCandidates, parseSoundReceipts, recordSoundReceipts } from "./notification-chime-model";
let context: AudioContext | null = null;
let toneEnd = 0;
const memoryReceipts = new Map<string, ReturnType<typeof parseSoundReceipts>>();

export function playNotificationTone(audio: AudioContext) {
  // Keep separate new alerts audible even when several arrive in one refresh.
  const first = Math.max(audio.currentTime, toneEnd);
  toneEnd = first + 1;
  [659.25, 880, 659.25, 1046.5].forEach((frequency, index) => {
    const oscillator = audio.createOscillator(),
      gain = audio.createGain(),
      at = first + index * 0.16;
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

function foreground() {
  return document.visibilityState !== "hidden" && (typeof document.hasFocus !== "function" || document.hasFocus());
}
const preferenceKey=(userId:string)=>`eba-notification-sound-enabled:${userId}`;
function soundEnabled(userId: string) {
  try { return localStorage.getItem(preferenceKey(userId)) !== "false"; } catch { return true; }
}
function soundLock<T>(userId: string, action: () => T): Promise<T> {
  const locks = navigator.locks;
  if (locks) return locks.request(`eba-hub-notification-sound:${userId}`, action);
  return Promise.resolve(action());
}
function readReceipts(userId: string, latestId: number) {
  const key = `eba-notification-sound-receipts:${userId}`;
  try {
    const stored=localStorage.getItem(key);
    if(stored!==null)return parseSoundReceipts(stored,latestId);
    const old=localStorage.getItem(`eba-notification-last-sound:${userId}`);
    const initial=parseSoundReceipts(null,old===null?latestId:Number(old)||0);
    localStorage.setItem(key,JSON.stringify(initial));return initial;
  } catch {
    const memory=memoryReceipts.get(userId)??parseSoundReceipts(null,latestId);
    memoryReceipts.set(userId,memory);return memory;
  }
}
function saveReceipts(userId: string, receipts: ReturnType<typeof parseSoundReceipts>) {
  const key=`eba-notification-sound-receipts:${userId}`;
  memoryReceipts.set(userId,receipts);
  try{localStorage.setItem(key,JSON.stringify(receipts));}catch{}
}
function unlockAudio() {
  const AudioCtor=window.AudioContext??(window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return Promise.resolve(false);
  try {
    if (!context || context.state === "closed") { context = new AudioCtor();toneEnd=0; }
    return context.resume().then(()=>context?.state==="running").catch(()=>false);
  } catch { return Promise.resolve(false); }
}

export function NotificationChime({ latestUnreadId, unreadNotifications, userId }: { latestUnreadId?: number; unreadNotifications?: { id: number; conversationId: string | null }[]; userId?: string }) {
  const latest = useRef({ latestUnreadId, unreadNotifications });
  const retry = useRef<(() => void) | undefined>(undefined);
  const account=userId??"current-user";
  useEffect(()=>{
    latest.current={latestUnreadId,unreadNotifications};
    retry.current?.();
  },[latestUnreadId,unreadNotifications]);
  useEffect(() => {
    let stopped=false;
    const flush=()=> {
      const snapshot=latest.current;
      if(snapshot.latestUnreadId===undefined)return;
      void soundLock(account,()=>{
        const receipts=readReceipts(account,snapshot.latestUnreadId!);
        // Leave unheard alerts eligible if autoplay is still locked.
        if(stopped||!foreground()||!soundEnabled(account)||context?.state!=="running")return;
        const candidates=notificationSoundCandidates(receipts,snapshot.unreadNotifications??[{id:snapshot.latestUnreadId!}]);
        const audio=context;
        candidates.forEach(()=>playNotificationTone(audio));
        if(candidates.length)saveReceipts(account,recordSoundReceipts(receipts,candidates));
      }).catch(()=>{});
    };
    retry.current=flush;flush();
    const unlock = () => {
      if(soundEnabled(account))void unlockAudio().then(ready=>{if(ready)flush();});
    };
    const workerSound=(event:MessageEvent)=>{
      const data=event.data;
      if(!data||data.recipientId&&data.recipientId!==account||!Number.isSafeInteger(data.notificationId)||data.notificationId<1)return;
      const id=Number(data.notificationId);
      if(data.type==="eba-notification-native"){
        void soundLock(account,()=>saveReceipts(account,recordSoundReceipts(readReceipts(account,latest.current.latestUnreadId??0),[id]))).catch(()=>{});
        return;
      }
      if(data.type!=="eba-notification-sound-query"||!event.ports[0])return;
      const port=event.ports[0];
      void soundLock(account,()=>{
        const receipts=readReceipts(account,latest.current.latestUnreadId??0);
        if(receipts.handled.includes(id))return true;
        if(stopped||!data.allowSound||Date.now()>Number(data.deadline)||!foreground()||!soundEnabled(account)||context?.state!=="running")return false;
        playNotificationTone(context);
        saveReceipts(account,recordSoundReceipts(receipts,[id]));
        return true;
      }).then(handled=>port.postMessage({handled}),()=>port.postMessage({handled:false})).finally(()=>port.close());
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    window.addEventListener("focus",flush);
    document.addEventListener("visibilitychange",flush);
    navigator.serviceWorker?.addEventListener("message",workerSound);
    return () => {
      stopped=true;retry.current=undefined;
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      window.removeEventListener("focus",flush);
      document.removeEventListener("visibilitychange",flush);
      navigator.serviceWorker?.removeEventListener("message",workerSound);
    };
  }, [account]);
  return null;
}

export function WorkNotificationSoundPreference({userId}:{userId:string}) {
  const [enabled,setEnabled]=useState(true);
  useEffect(()=>{void Promise.resolve().then(()=>setEnabled(soundEnabled(userId)));},[userId]);
  function toggle(){
    const next=!enabled;
    try{localStorage.setItem(preferenceKey(userId),String(next));}catch{}
    setEnabled(next);
    if(next)void unlockAudio();
  }
  return <div className="eba-notification-control__help">
    <label><input type="checkbox" checked={enabled} onChange={toggle}/> In-app notification sounds</label>
    <p>Each new work alert can play a sound while Hub is open, using your media volume. Device notification sounds follow system notification settings, including Focus or Do Not Disturb.</p>
    {enabled&&<button type="button" onClick={()=>void unlockAudio().then(ready=>{if(ready&&context)playNotificationTone(context);})}>Test sound</button>}
  </div>;
}

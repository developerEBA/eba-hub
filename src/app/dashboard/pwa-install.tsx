"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }> };
const reminderKey = (userId: string) => `eba-pwa-reminders:${userId}`;
const sessionKey = (userId: string) => `eba-pwa-session:${userId}`;
const installedKey = "eba-pwa-installed";

function isInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches
    || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
    || localStorage.getItem(installedKey) === "true";
}

export function PwaInstallExperience({ userId }: { userId: string }) {
  const [visible, setVisible] = useState(false);
  const [showNotificationOffer, setShowNotificationOffer] = useState(false);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const ios = typeof navigator !== "undefined"
    && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
    && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || (location.protocol !== "https:" && location.hostname !== "localhost")) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);

    const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    const tryShow = (manual = false) => {
      if (isInstalled()) { setVisible(false); return; }
      if (manual) { setVisible(true); return; }
      try {
        if (sessionStorage.getItem(sessionKey(userId))) return;
        const count = Number(localStorage.getItem(reminderKey(userId)) || 0);
        if (count >= 3) return;
        sessionStorage.setItem(sessionKey(userId), "shown");
        localStorage.setItem(reminderKey(userId), String(count + 1));
        setVisible(true);
      } catch { /* Storage restrictions disable automatic reminders. */ }
    };
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
      tryShow();
    };
    const onAppInstalled = () => {
      try { localStorage.setItem(installedKey, "true"); } catch { /* standalone detection remains available */ }
      setVisible(false);
      setShowNotificationOffer(true);
      setPromptEvent(null);
    };
    const onManual = () => tryShow(true);
    const onDisplayMode = () => { if (isInstalled()) setVisible(false); };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("eba-open-install", onManual);
    window.matchMedia("(display-mode: standalone)").addEventListener("change", onDisplayMode);
    // Safari on iOS has no beforeinstallprompt event; its manual Add to Home Screen path is shown after dashboard entry.
    if (isAppleMobile && ios) tryShow();
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("eba-open-install", onManual);
      window.matchMedia("(display-mode: standalone)").removeEventListener("change", onDisplayMode);
    };
  }, [userId, ios]);

  async function install() {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "dismissed") setVisible(false);
    // The appinstalled event is the success signal; a prompt choice alone is not.
    setPromptEvent(null);
  }

  if (showNotificationOffer && typeof Notification !== "undefined" && Notification.permission !== "granted") return <aside className="eba-install" role="status">
    <Image src="/eba-hub-icon-192.png" width={38} height={38} alt="" />
    <div className="eba-install__copy"><h2>EBA Hub is installed</h2><p>Enable device notifications in Settings.</p></div>
    <div className="eba-install__actions"><Link href="/dashboard/settings">Enable Notifications</Link><button type="button" className="eba-install__later" onClick={() => setShowNotificationOffer(false)}>Later</button></div>
  </aside>;
  if (!visible) return null;
  return <aside className="eba-install" role="dialog" aria-labelledby="eba-install-title" aria-describedby="eba-install-description">
    <button className="eba-install__close" type="button" aria-label="Close install prompt" onClick={() => setVisible(false)}>×</button>
    <Image src="/eba-hub-icon-192.png" width={38} height={38} alt="" />
    <div className="eba-install__copy"><h2 id="eba-install-title">Install EBA Hub</h2>
      <p id="eba-install-description">{ios ? "Tap Share, then Add to Home Screen." : promptEvent ? "Keep your workspace one tap away." : "Choose Install App in your browser menu."}</p>
    </div>
    <div className="eba-install__actions">
      {ios || !promptEvent ? <button type="button" onClick={() => setVisible(false)}>Got it</button> : <button type="button" onClick={() => void install()}>Install</button>}
      <button type="button" className="eba-install__later" onClick={() => setVisible(false)}>Maybe Later</button>
    </div>
  </aside>;
}

export function ManualInstallButton() {
  return <button className="eba-install-manual" type="button" onClick={() => window.dispatchEvent(new Event("eba-open-install"))}>Install EBA Hub</button>;
}

"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }> };
type PwaWindow = Window & { __ebaHubInstallPrompt?: InstallPromptEvent };
// A fresh prompt revision restores the offer for browsers hidden by the old 14-day snooze.
const snoozeKey = "eba-pwa-install-snoozed-until:v2";
const sessionSnoozeKey = "eba-pwa-install-snoozed-session:v2";
const snoozeDuration = 24 * 60 * 60 * 1000;

function isInstalled() {
  return (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches)
    || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
}

function platformInstructions() {
  const agent = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return "Tap Share, then choose Add to Home Screen. Confirm by tapping Add.";
  if (/Android/i.test(agent)) return "Open the ⋮ menu in Chrome or Edge, then tap Install app or Add to Home screen.";
  if (/Edg\//.test(agent)) return "Choose Install EBA Hub from the address bar or the Edge menu.";
  if (/Chrome\//.test(agent)) return "Choose Install EBA Hub from the address bar or Chrome menu.";
  return "Open your browser menu and choose Install this site as an app or Add to Home Screen.";
}

export function PwaInstallExperience({ userId, settings = false, offer = true }: { userId: string; settings?: boolean; offer?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const standalone = isInstalled();
    if (standalone) {
      queueMicrotask(() => { if (active) { setReady(true); setInstalled(true); setVisible(false); } });
      return () => { active = false; };
    }
    queueMicrotask(() => { if (active) setReady(true); });

    // Registration helps Chrome determine installability, but a transient
    // registration failure must never suppress the manual install path.
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }

    const canShowPrompt = () => {
      if (!active || !offer || settings || isInstalled()) return;
      let snoozedUntil = 0;
      try { if (sessionStorage.getItem(sessionSnoozeKey) === "true") return; } catch { /* Session storage can be unavailable in private browsing. */ }
      try { snoozedUntil = Number(localStorage.getItem(snoozeKey) ?? 0); } catch { /* Persistent storage can be unavailable in private browsing. */ }
      if (snoozedUntil > Date.now()) return;
      setVisible(true);
    };
    const onPromptReady = () => {
      const deferred = (window as PwaWindow).__ebaHubInstallPrompt;
      if (!deferred) return;
      setPromptEvent(deferred);
      canShowPrompt();
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setVisible(false);
      setPromptEvent(null);
      setShowInstructions(false);
      try { localStorage.removeItem(snoozeKey); } catch { /* Installation state still updates in memory. */ }
    };
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const onDisplayMode = () => {
      if (isInstalled()) { setInstalled(true); setVisible(false); }
      else { setInstalled(false); canShowPrompt(); }
    };

    window.addEventListener("eba-hub-install-prompt", onPromptReady);
    window.addEventListener("appinstalled", onAppInstalled);
    displayMode.addEventListener("change", onDisplayMode);
    queueMicrotask(() => { if (active) { onPromptReady(); canShowPrompt(); } });
    return () => {
      active = false;
      window.removeEventListener("eba-hub-install-prompt", onPromptReady);
      window.removeEventListener("appinstalled", onAppInstalled);
      displayMode.removeEventListener("change", onDisplayMode);
    };
  }, [userId, settings, offer]);

  async function install() {
    if (installed || isInstalled()) { setInstalled(true); setVisible(false); return; }
    if (!promptEvent) { setShowInstructions(true); return; }
    const event = promptEvent;
    (window as PwaWindow).__ebaHubInstallPrompt = undefined;
    setPromptEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") {
        setNotice("EBA Hub is installing. Open it from your apps when it is ready.");
        setVisible(false);
      } else {
        setShowInstructions(true);
      }
    } catch {
      setShowInstructions(true);
    }
  }

  function maybeLater() {
    setVisible(false);
    setShowInstructions(false);
    try { sessionStorage.setItem(sessionSnoozeKey, "true"); } catch { /* The persistent snooze below is preferred. */ }
    try { localStorage.setItem(snoozeKey, String(Date.now() + snoozeDuration)); } catch { /* Current session stays dismissed. */ }
  }

  if (!ready) return null;
  if (!offer && !settings) return null;
  if (installed) return settings ? <p className="eba-install-settings__installed" role="status">EBA Hub is installed on this device.</p> : null;

  if (settings) return <section className="eba-install-settings" aria-labelledby="eba-install-settings-title">
    <Image src="/eba-hub-icon-192-20261219.png" width={42} height={42} alt="" />
    <div className="eba-install-settings__copy"><h2 id="eba-install-settings-title">Install EBA Hub</h2><p>Add your workspace to your home screen or desktop for quick access.</p>
      {showInstructions && <p className="eba-install-settings__instructions" role="status">{platformInstructions()}</p>}
    </div>
    <button type="button" className="eba-install-settings__button" onClick={() => void install()}>{promptEvent ? "Install EBA Hub" : showInstructions ? "Show install option" : "Install EBA Hub"}</button>
  </section>;

  if (!visible) return notice ? <p className="eba-install__notice" role="status">{notice}</p> : <div className="eba-install__compact">
    <button type="button" onClick={() => { setVisible(true); void install(); }}>Install EBA Hub</button>
  </div>;
  if (userId === "public") return <aside className="eba-web-install__banner" aria-labelledby="eba-web-install-title">
    <Image src="/eba-hub-icon-192-20261219.png" width={34} height={34} alt="" />
    <div className="eba-web-install__text"><h2 id="eba-web-install-title">EBA Hub</h2><p>Quick access on your device.</p></div>
    <button type="button" className="eba-web-install__action" aria-label="Install EBA Hub" onClick={() => void install()}>Install</button>
    <button type="button" className="eba-web-install__dismiss" aria-label="Maybe later" title="Maybe later" onClick={maybeLater}>×</button>
    {showInstructions && <p className="eba-web-install__instructions" role="status">{platformInstructions()}</p>}
  </aside>;
  return <aside className="eba-install" aria-labelledby="eba-install-title" aria-describedby="eba-install-description">
    <button className="eba-install__close" type="button" aria-label="Maybe later" onClick={maybeLater}>×</button>
    <Image src="/eba-hub-icon-192-20261219.png" width={42} height={42} alt="" />
    <div className="eba-install__copy"><h2 id="eba-install-title">Install EBA Hub</h2>
      <p id="eba-install-description">Add the app to your home screen for one-tap access.</p>
      {showInstructions && <p className="eba-install__instructions" role="status">{platformInstructions()}</p>}
    </div>
    <div className="eba-install__actions">
      <button type="button" onClick={() => void install()}>Install EBA Hub</button>
      <button type="button" className="eba-install__later" onClick={maybeLater}>Maybe later</button>
    </div>
  </aside>;
}

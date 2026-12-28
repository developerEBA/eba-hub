"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }> };
type PwaWindow = Window & { __ebaHubInstallPrompt?: InstallPromptEvent };
const installedKey = "eba-pwa-install-confirmed:v1";
const dismissedKey = "eba-pwa-install-offer-dismissed:v1";
const legacySnoozeKey = "eba-pwa-install-snoozed-until:v2";
const legacySessionSnoozeKey = "eba-pwa-install-snoozed-session:v2";
type RelatedApp = { platform?: string; url?: string; id?: string };

function readFlag(key: string) {
  try { if (localStorage.getItem(key) === "true") return true; } catch {}
  try { return sessionStorage.getItem(key) === "true"; } catch { return false; }
}
function writeFlag(key: string) {
  try { localStorage.setItem(key, "true"); } catch {}
  try { sessionStorage.setItem(key, "true"); } catch {}
}
function clearFlag(key: string) {
  try { localStorage.removeItem(key); } catch {}
  try { sessionStorage.removeItem(key); } catch {}
}
function isInstalled() {
  return (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches)
    || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
}
function confirmedInstalled() { return isInstalled() || readFlag(installedKey); }
function rememberInstalled() { writeFlag(installedKey); writeFlag(dismissedKey); }
function offerDismissed() {
  if (readFlag(dismissedKey)) return true;
  // Keep earlier explicit dismissals when updating this UI.
  try { if (localStorage.getItem(legacySnoozeKey)) return true; } catch {}
  try { return sessionStorage.getItem(legacySessionSnoozeKey) === "true"; } catch { return false; }
}
async function browserReportsInstalled() {
  const browser = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<RelatedApp[]> };
  if (!browser.getInstalledRelatedApps) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const apps = await Promise.race([browser.getInstalledRelatedApps(), new Promise<RelatedApp[]>(resolve => { timer = setTimeout(() => resolve([]), 900); })]);
    return apps.some(app => {
      if (app.platform !== "webapp") return false;
      try { return (app.url && new URL(app.url, location.origin).href === new URL("/manifest.webmanifest", location.origin).href) || (app.id && new URL(app.id, location.origin).href === new URL("/dashboard", location.origin).href); } catch { return false; }
    });
  } catch { return false; }
  finally { clearTimeout(timer); }
}

function platformInstructions() {
  const agent = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return "Tap Share, then choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.";
  if (/Android/i.test(agent)) return "Open the ⋮ menu in Chrome or Edge, then tap Install app or Add to Home screen.";
  if (/Edg\//.test(agent)) return "Choose Install EBA Hub from the address bar or the Edge menu.";
  if (/Chrome\//.test(agent)) return "Choose Install EBA Hub from the address bar or Chrome menu.";
  return "Open your browser menu and choose Install this site as an app or Add to Home Screen.";
}

// The welcome page has the one-time offer; Settings has the only manual fallback.
export function PwaInstallExperience({ settings = false }: { settings?: boolean } = {}) {
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    let checked = false;
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }

    const sync = () => {
      if (!active || !checked) return;
      const present = confirmedInstalled();
      setInstalled(present);
      setReady(true);
      setVisible(!settings && !present && !offerDismissed());
    };
    const onPromptReady = () => {
      const deferred = (window as PwaWindow).__ebaHubInstallPrompt;
      if (!deferred) return;
      // A new native eligibility event enables a Settings reinstall if the
      // browser knows the previous app was removed. Never repeat the offer.
      if (!isInstalled()) clearFlag(installedKey);
      setPromptEvent(deferred);
      sync();
    };
    const onAppInstalled = () => {
      rememberInstalled();
      (window as PwaWindow).__ebaHubInstallPrompt = undefined;
      setInstalled(true);
      setVisible(false);
      setPromptEvent(null);
      setShowInstructions(false);
    };
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const onDisplayMode = () => { if (isInstalled()) onAppInstalled(); else sync(); };

    window.addEventListener("eba-hub-install-prompt", onPromptReady);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("storage", sync);
    displayMode.addEventListener("change", onDisplayMode);
    void (async () => {
      if (isInstalled() || await browserReportsInstalled()) {
        if (!active) return;
        onAppInstalled();
      } else if (active) {
        onPromptReady();
      }
      if (active) { checked = true; sync(); }
    })();
    return () => {
      active = false;
      window.removeEventListener("eba-hub-install-prompt", onPromptReady);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("storage", sync);
      displayMode.removeEventListener("change", onDisplayMode);
    };
  }, [settings]);

  async function install() {
    if (installed || confirmedInstalled()) { setInstalled(true); setVisible(false); return; }
    if (!promptEvent) {
      // Safari and other manual installers may never emit appinstalled. Keep
      // instructions visible now, but do not repeat this welcome-page offer.
      if (!settings) writeFlag(dismissedKey);
      setShowInstructions(true); return;
    }
    const event = promptEvent;
    (window as PwaWindow).__ebaHubInstallPrompt = undefined;
    setPromptEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") {
        writeFlag(dismissedKey);
        setNotice("EBA Hub is installing. Open it from your apps when it is ready.");
        setVisible(false);
      } else {
        if (!settings) writeFlag(dismissedKey);
        setShowInstructions(true);
      }
    } catch {
      if (!settings) writeFlag(dismissedKey);
      setShowInstructions(true);
    }
  }

  function maybeLater() {
    setVisible(false);
    setShowInstructions(false);
    writeFlag(dismissedKey);
  }

  if (!ready) return null;
  if (installed) return null;

  if (settings) return <section className="eba-install-settings" aria-labelledby="eba-install-settings-title">
    <Image src="/eba-hub-launch-192-20261228.png" width={42} height={42} alt="" />
    <div className="eba-install-settings__copy"><h2 id="eba-install-settings-title">Install EBA Hub</h2><p>Add your workspace to your home screen or desktop.</p>
      {notice && <p role="status">{notice}</p>}
      {showInstructions && <p className="eba-install-settings__instructions" role="status">{platformInstructions()}</p>}
    </div>
    <button type="button" className="eba-install-settings__button" disabled={Boolean(notice)} onClick={() => void install()}>{promptEvent ? "Install" : showInstructions ? "Show install instructions" : "Install"}</button>
  </section>;

  if (!visible) return notice ? <p className="eba-install__notice" role="status">{notice}</p> : null;
  return <aside className="eba-web-install__banner" aria-labelledby="eba-web-install-title">
    <Image src="/eba-hub-launch-192-20261228.png" width={34} height={34} alt="" />
    <div className="eba-web-install__text"><h2 id="eba-web-install-title">EBA Hub</h2><p>Quick access on your device.</p></div>
    <button type="button" className="eba-web-install__action" aria-label="Install EBA Hub" onClick={() => void install()}>Install</button>
    <button type="button" className="eba-web-install__dismiss" aria-label="Maybe later" title="Maybe later" onClick={maybeLater}>×</button>
    {showInstructions && <p className="eba-web-install__instructions" role="status">{platformInstructions()}</p>}
  </aside>;
}

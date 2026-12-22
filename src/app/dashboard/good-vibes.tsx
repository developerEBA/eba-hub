"use client";

import { useEffect, useState, type FormEvent } from "react";

type DailyVibe = { message?: string | null; category?: string; date?: string; show?: boolean };
function lagosDate() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

export function MessageOfTheDayEntry({ userId }: { userId: string }) {
  const [vibe, setVibe] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const date = lagosDate(), key = `eba-message-of-the-day:${userId}:${date}`;
    try { if (localStorage.getItem(key)) return; }
    catch { /* The database still guarantees one message per user and Lagos date. */ }
    void fetch("/api/message-of-the-day/entry", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" })
      .then(async response => response.ok ? await response.json() as DailyVibe : null)
      .then(result => {
        if (cancelled || !result?.show || !result.message || result.date !== date) return;
        try { localStorage.setItem(key, "shown"); } catch { /* Server RPC remains the cross-device guard. */ }
        setVibe(result.message);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (!vibe) return;
    const timeout = window.setTimeout(() => setVibe(null), 10_000);
    return () => window.clearTimeout(timeout);
  }, [vibe]);

  if (!vibe) return null;
  return <aside className="eba-good-vibes" role="status" aria-live="polite">
    <button type="button" aria-label="Dismiss message of the day" onClick={() => setVibe(null)}>×</button>
    <p>Message of the day</p><span>{vibe}</span>
  </aside>;
}

export function GoodVibesPreference() {
  const [muted, setMuted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { void fetch("/api/good-vibes/preferences", { credentials: "same-origin" }).then(async response => {
    if (!response.ok) throw Error(); const result = await response.json() as { muted: boolean }; setMuted(result.muted);
  }).catch(() => setError("Preference is unavailable.")); }, []);
  async function update(value: boolean) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/good-vibes/preferences", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ muted: value }) });
      if (!response.ok) throw Error(); setMuted(value);
    } catch { setError("Could not save your preference. Try again."); }
    finally { setBusy(false); }
  }
  return <section className="eba-good-vibes-preference" aria-labelledby="good-vibes-preference-title">
    <div><h2 id="good-vibes-preference-title">Good Vibes notifications</h2>{error && <p role="status">{error}</p>}</div>
    <button className="eba-good-vibes-switch" type="button" role="switch" aria-label="Good Vibes notifications" aria-checked={muted === false} aria-busy={busy || muted === null} disabled={busy || muted === null} onClick={() => void update(!muted)}>
      <span className="eba-good-vibes-switch__track" aria-hidden="true"><span /></span>
      <span>{muted === null ? "Loading…" : muted ? "Off" : "On"}</span>
    </button>
  </section>;
}

type Timing = { firstDelay: number; secondDelay: number; followupMin: number; followupMax: number; workStart: string; workEnd: string };
export function GoodVibesTimingSettings() {
  const [timing, setTiming] = useState<Timing | null>(null);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  useEffect(() => { void fetch("/api/good-vibes/settings", { credentials: "same-origin" }).then(async response => {
    if (!response.ok) throw Error(); setTiming(await response.json() as Timing);
  }).catch(() => setNotice("Timing settings are unavailable.")); }, []);
  function change<K extends keyof Timing>(key: K, value: Timing[K]) { setTiming(current => current ? { ...current, [key]: value } : current); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!timing) return; setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/good-vibes/settings", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(timing) });
      if (!response.ok) throw Error(); setTiming(await response.json() as Timing); setNotice("Saved. New schedules use these timings.");
    } catch { setNotice("Could not save the timing settings."); }
    finally { setBusy(false); }
  }
  return <form className="eba-good-vibes-timing" aria-labelledby="good-vibes-timing-title" onSubmit={event => void save(event)}>
      <header><div><h2 id="good-vibes-timing-title">Notification Schedule</h2><p>Africa/Lagos time</p></div></header>
      {timing ? <div className="eba-good-vibes-timing__fields">
        <label>First notification (minutes)<input type="number" min={1} max={240} value={timing.firstDelay} onChange={event => change("firstDelay", Number(event.target.value))}/></label>
        <label>Second notification after first (minutes)<input type="number" min={10} max={360} value={timing.secondDelay} onChange={event => change("secondDelay", Number(event.target.value))}/></label>
        <label>Follow-up minimum (minutes)<input type="number" min={30} max={360} value={timing.followupMin} onChange={event => change("followupMin", Number(event.target.value))}/></label>
        <label>Follow-up maximum (minutes)<input type="number" min={timing.followupMin} max={720} value={timing.followupMax} onChange={event => change("followupMax", Number(event.target.value))}/></label>
        <label>Workday starts<input type="time" value={timing.workStart} onChange={event => change("workStart", event.target.value)}/></label>
        <label>Workday ends<input type="time" value={timing.workEnd} onChange={event => change("workEnd", event.target.value)}/></label>
      </div> : <p>{notice || "Loading timing settings…"}</p>}
      {notice && timing && <p role="status">{notice}</p>}
      <button type="submit" disabled={!timing || busy}>{busy ? "Saving…" : "Save timings"}</button>
  </form>;
}

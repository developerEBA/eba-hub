"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { departmentNames } from "../connect/model";
import { useAnnouncementViewTracking } from "./view-tracking";

export type AnnouncementHistoryEntry = {
  id: string;
  revision: number;
  title: string;
  body: string;
  audience_type: "company" | "departments";
  departments: string[];
  published_at: string;
  expires_at: string | null;
  acknowledged_at: string | null;
};

const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });
const audience = (entry: AnnouncementHistoryEntry) => entry.audience_type === "company" ? "Company-wide" : entry.departments.map((d) => departmentNames[d] ?? d).join(", ");
const excerpt = (body: string) => body.length > 150 ? `${body.slice(0, 150).trimEnd()}…` : body;

export function AnnouncementHistoryPreview({ entries, error }: { entries: AnnouncementHistoryEntry[]; error: boolean }) {
  const listRef = useRef<HTMLUListElement>(null);
  useAnnouncementViewTracking(listRef, entries.map((entry) => `${entry.id}:${entry.revision}`).join("|"));
  return <section aria-label="Announcements for me">
    {error ? <p role="status">Authorized announcements could not be loaded.</p> : !entries.length ? <p>No current announcements for your account.</p> :
      <ul className="eba-overview__records" ref={listRef}>{entries.slice(0, 3).map((entry) => <li key={`${entry.id}:${entry.revision}`} data-announcement-view data-announcement-id={entry.id} data-announcement-revision={entry.revision}>
        <strong>{entry.title}</strong><span>{audience(entry)} · {time.format(new Date(entry.published_at))}</span>
      </li>)}</ul>}
  </section>;
}

export function AnnouncementHistoryList({ entries, error, errorMessage, heading = true, showBack = false }: { entries: AnnouncementHistoryEntry[]; error: boolean; errorMessage?: string; heading?: boolean; showBack?: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<AnnouncementHistoryEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filtered = useMemo(() => entries.filter((entry) => {
    const needle = search.trim().toLocaleLowerCase();
    return (!needle || `${entry.title} ${entry.body}`.toLocaleLowerCase().includes(needle)) && (filter === "all" || (filter === "unread" ? !entry.acknowledged_at : Boolean(entry.acknowledged_at)));
  }), [entries, search, filter]);
  useAnnouncementViewTracking(listRef, filtered.map((entry) => `${entry.id}:${entry.revision}`).join("|"));
  function open(entry: AnnouncementHistoryEntry, button: HTMLButtonElement) {
    trigger.current = button; setSelected(entry); setMessage(""); dialog.current?.showModal();
  }
  function close() { dialog.current?.close(); setSelected(null); requestAnimationFrame(() => trigger.current?.focus()); }
  async function acknowledge() {
    if (!selected || saving) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch("/dashboard/announcements/api/acknowledge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: selected.id, revision: selected.revision }) });
      if (!response.ok) throw new Error();
      setMessage("Acknowledgement saved.");
      setSelected({ ...selected, acknowledged_at: new Date().toISOString() });
    } catch { setMessage("Acknowledgement could not be saved. Please retry."); }
    finally { setSaving(false); }
  }
  return <section className="eba-announcements" aria-labelledby="announcement-history-heading">
    <header className="eba-announcements__heading">
      {showBack && <Link className="eba-announcements__back-button" href="/dashboard/announcements" aria-label="Back to Announcements" title="Back to Announcements">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 10H4m0 0 5-5m-5 5 5 5" /></svg>
      </Link>}
      <div className="eba-announcements__heading-title">{heading ? <h1 id="announcement-history-heading">Announcements</h1> : <h2 id="announcement-history-heading">Announcements</h2>}</div>
    </header>
    {!error && <div className="eba-announcements__toolbar" data-filter-open={filtersOpen}>
      <label className="eba-announcements__search"><span className="sr-only">Search announcements</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search announcements" /></label>
      <button className="eba-announcements__filter-toggle" type="button" aria-label="Toggle announcement filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 5h14M5 10h10M7 15h6"/></svg></button>
      <label className="eba-announcements__audience">Read status<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All announcements</option><option value="unread">Needs acknowledgement</option><option value="read">Acknowledged</option></select></label>
    </div>}
    {error ? <div className="eba-announcements__empty" role="alert"><strong>Announcements couldn’t be loaded.</strong><p>{errorMessage ?? "Refresh the page to retry."}</p></div> : !filtered.length ? <p className="eba-announcements__empty">{entries.length ? "No announcements match these filters." : "No current announcements for your account."}</p> :
      <div className="eba-announcements__list" aria-live="polite" ref={listRef}>{filtered.map((entry) => <article id={`announcement-${entry.id}`} data-announcement-view data-announcement-id={entry.id} data-announcement-revision={entry.revision} className="eba-announcements__record eba-announcements__recipient-row" key={`${entry.id}:${entry.revision}`}>
        <div className="eba-announcements__row-title-group"><span className={`eba-announcements__badge ${entry.acknowledged_at ? "eba-announcements__badge--read" : "eba-announcements__badge--unread"}`}>{entry.acknowledged_at ? "Acknowledged" : "To acknowledge"}</span><h2>{entry.title}</h2></div>
        <p className="eba-announcements__excerpt">{excerpt(entry.body)}</p>
        <div className="eba-announcements__row-meta-group"><span className="eba-announcements__row-audience">{audience(entry)}</span><span className="eba-announcements__row-date">{time.format(new Date(entry.published_at))}</span></div>
        <span className="eba-announcements__row-mobile-meta">{audience(entry)} · {time.format(new Date(entry.published_at))}</span>
        <div className="eba-announcements__row-actions"><button type="button" className="eba-announcements__row-control" onClick={(event) => open(entry, event.currentTarget)}>View</button></div>
      </article>)}</div>}
    <dialog ref={dialog} className="eba-announcements__detail-dialog" aria-labelledby="announcement-detail-title" onClick={(event) => { if (event.target === dialog.current) close(); }} onCancel={(event) => { event.preventDefault(); close(); }}>
      {selected && <><header className="eba-announcements__panel-header"><div><span className="eba-announcements__eyebrow">{audience(selected)} · Published {time.format(new Date(selected.published_at))}</span><h2 id="announcement-detail-title">{selected.title}</h2></div><button type="button" className="eba-announcements__close" aria-label="Close announcement" onClick={close}>×</button></header>
        <div className="eba-announcements__detail-body">{selected.body}</div>{message && <p role="status" className={message.includes("could not") ? "eba-announcements__error" : "eba-announcements__success"}>{message}</p>}
        <footer className="eba-announcements__detail-actions"><span className={`eba-announcements__badge ${selected.acknowledged_at ? "eba-announcements__badge--read" : "eba-announcements__badge--unread"}`}>{selected.acknowledged_at ? "Acknowledged" : "Needs acknowledgement"}</span>{!selected.acknowledged_at && <button type="button" className="eba-announcements__primary" disabled={saving} onClick={acknowledge}>{saving ? "Saving…" : "Acknowledge"}</button>}</footer>
      </>}
    </dialog>
  </section>;
}

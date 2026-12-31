"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { NotificationJoin } from "../../calendar/notification-join";
import type { NotificationView } from "../data";
import { requestNotificationRead } from "../inbox-model";
import { notificationCategory } from "../category-model";
import { NotificationCategoryIcon } from "../presentation";

export function NotificationHistoryClient({ initialItems, initialNextBefore, loadError }: { initialItems: NotificationView[]; initialNextBefore: number | null; loadError: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems), [nextBefore, setNextBefore] = useState(initialNextBefore);
  const [loading, setLoading] = useState(false), [error, setError] = useState(loadError ? "Notification history could not be loaded." : "");
  const [busyId, setBusyId] = useState<number | null>(null), [retryItemId, setRetryItemId] = useState<number | null>(null), busy = useRef(false);
  async function open(item: NotificationView) {
    if (!item.readAt) {
      if (busy.current) return;
      busy.current = true; setBusyId(item.id); setRetryItemId(null); setError("");
      try {
        await requestNotificationRead(fetch, item.id);
        setItems((current) => current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not mark notification as read.");
        setRetryItemId(item.id);
        busy.current = false; setBusyId(null); return;
      }
      busy.current = false; setBusyId(null);
    }
    router.push(item.href);
  }
  async function loadMore() {
    if (loading || nextBefore === null) return;
    setLoading(true); setError("");
    try {
      const response = await fetch(`/dashboard/notifications/history/api?before=${nextBefore}`, { cache: "no-store" });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error ?? "Notification history could not be loaded.");
      setItems((current) => {
        const merged = new Map(current.map((item) => [item.id, item]));
        for (const item of value.items as NotificationView[]) if (!merged.has(item.id)) merged.set(item.id, item);
        return [...merged.values()].sort((a, b) => b.id - a.id);
      });
      setNextBefore(value.nextBefore ?? null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Notification history could not be loaded."); }
    finally { setLoading(false); }
  }
  const historyError = loadError ? "Notification history could not be loaded." : error;
  return <section className="eba-notification-history" aria-labelledby="notification-history-title">
    <Link className="eba-notification-history__back" href="/dashboard" aria-label="Back to dashboard">← <span>Back to dashboard</span></Link>
    <header><div><p>YOUR INBOX</p><h1 id="notification-history-title">Notification history</h1></div></header>
    {historyError && <div className="eba-notification-history__error" role="alert">{historyError}{!retryItemId && (loadError || nextBefore !== null) && <button type="button" onClick={() => loadError ? router.refresh() : void loadMore()}>Retry</button>}</div>}
    {items.length === 0 && !historyError ? <p className="eba-notification-history__empty">No notifications yet. New updates for you will appear here.</p> : <ul className="eba-notification-history__list">
        {items.map((item) => <li className="eba-notification-row" key={item.id} data-unread={!item.readAt} data-category={notificationCategory(item.href)}>
        <span className="eba-notification-history__category-icon" aria-hidden="true"><NotificationCategoryIcon category={notificationCategory(item.href)}/></span>
        <div className="eba-notification-row__copy">
        <Link className="eba-notification-row__link" href={item.href} prefetch={false} onClick={(event) => { if (!item.readAt) { event.preventDefault(); void open(item); } }}>
          <span className="eba-notifications__title">{item.title}</span><span className="eba-notification-row__meta"><time dateTime={item.createdAt}>{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(item.createdAt))}</time>{!item.readAt && <span className="eba-notification-history__unread-label">Unread</span>}</span>
        </Link>
        {(item.meeting || busyId === item.id || retryItemId === item.id) && <div className="eba-notification-row__actions">
        {item.meeting && <NotificationJoin meeting={item.meeting}/>}
        {busyId === item.id && <span role="status">Opening…</span>}
        {retryItemId === item.id && <button type="button" onClick={() => void open(item)} disabled={busyId !== null}>Retry</button>}
        </div>}
        </div>
        <span className="eba-notification-history__indicator" aria-label={item.readAt ? "Read" : "Unread"} title={item.readAt ? "Read" : "Unread"}/>
      </li>)}
    </ul>}
    {nextBefore !== null && <button className="eba-notification-history__more" type="button" onClick={() => void loadMore()} disabled={loading}>{loading ? "Loading…" : "Load more"}</button>}
  </section>;
}

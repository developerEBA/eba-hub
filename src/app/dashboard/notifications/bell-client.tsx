"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardIcon } from "../navigation";
import { NotificationJoin } from "../calendar/notification-join";
import { NotificationUpdates } from "./controls";
import type { NotificationView } from "./data";
import { clearNotificationBadge, prepareNotificationBadgeAccount, syncNotificationBadge } from "./badge";
import { notificationCategory } from "./category-model";
import { NotificationCategoryIcon } from "./presentation";
import { closesForKey, closesForOutsidePointer, matchesNotificationFilter, mergeUnreadSnapshot, removeConfirmedUnread, requestNotificationRead, type NotificationFilter } from "./inbox-model";
import { GameInvitationActions } from "./game-invitation-actions";

export function NotificationBellClient({ userId, initialItems, initialCount, initialLatestId, initialUnreadNotifications, unreadCountError, loadError, unreadMessageCount }: {
  userId: string; initialItems: NotificationView[]; initialCount: number; initialLatestId: number;
  initialUnreadNotifications: { id: number; conversationId: string | null }[]; unreadCountError: boolean; loadError: boolean; unreadMessageCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [items, setItems] = useState(initialItems), [count, setCount] = useState(initialCount);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [listError, setListError] = useState(loadError ? "Notifications could not be loaded." : "");
  const [actionError, setActionError] = useState(""), [retryId, setRetryId] = useState<number | "all" | null>(null), [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null);
  const locallyRead = useRef(new Set<number>()), busyRef = useRef(false);
  useEffect(() => {
    setItems((current) => mergeUnreadSnapshot(current, initialItems, locallyRead.current, initialLatestId));
    setCount(initialCount);
    if (!loadError) setListError("");
  }, [initialItems, initialCount, initialLatestId, loadError]);
  useEffect(() => {
    void prepareNotificationBadgeAccount(userId);
  }, [userId]);
  useEffect(() => {
    if (unreadCountError) void clearNotificationBadge();
    else void syncNotificationBadge(userId, count);
  }, [userId, count, unreadCountError]);
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>("button:not(:disabled), a")?.focus();
  }, [open]);
  useEffect(() => {
    const pointer = (event: PointerEvent) => {
      if (closesForOutsidePointer(root.current?.contains(event.target as Node) ?? false)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (closesForKey(event.key, open)) { setOpen(false); button.current?.focus(); }
    };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", key); };
  }, [open]);
  const mark = useCallback(async (id: number | "all", navigate?: string) => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setActionError(""); setRetryId(null);
    try {
      const result = await requestNotificationRead(fetch, id);
      const removedIds = id === "all" ? result.markedIds : [id];
      removedIds.forEach((markedId) => locallyRead.current.add(markedId));
      setItems((current) => removeConfirmedUnread(current, removedIds));
      if (result.unreadCount !== null) {
        setCount(result.unreadCount);
        void syncNotificationBadge(userId, result.unreadCount);
      }
      else router.refresh();
      if (navigate) { setOpen(false); router.push(navigate); }
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not mark notifications as read.");
      setRetryId(id);
      return false;
    } finally { busyRef.current = false; setBusy(false); }
  }, [router, userId]);
  const retry = () => { if (retryId !== null) void mark(retryId); };
  const latestUnreadId = Math.max(initialLatestId, ...initialUnreadNotifications.map((item) => item.id), 0);
  const visibleItems = items.filter((item) => matchesNotificationFilter(item, filter));
  return <div className="eba-notifications" ref={root}>
    {!unreadCountError && <NotificationUpdates userId={userId} latestUnreadId={latestUnreadId} unreadCount={initialCount} unreadNotifications={initialUnreadNotifications} unreadMessageCount={unreadMessageCount}/>}
    <button ref={button} type="button" className="eba-notifications__trigger" aria-label={unreadCountError ? "Notifications, count unavailable" : `Notifications, ${count} unread`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
      <DashboardIcon path="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>
      {!unreadCountError && count > 0 && <span aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </button>
    {open && <section ref={panel} role="dialog" aria-label="Notification inbox" className="eba-notifications__inbox">
      <header className="eba-notifications__header">
        <strong>Notifications</strong>
        <div>
          <button type="button" onClick={() => void mark("all")} disabled={busy || count === 0 && items.length === 0} aria-label="Mark all as read">Mark all read</button>
          <button type="button" onClick={() => { setOpen(false); router.push("/dashboard/notifications/history"); }}>History</button>
          <button type="button" className="eba-notifications__close" aria-label="Close notifications" onClick={() => { setOpen(false); button.current?.focus(); }}><span aria-hidden="true">×</span></button>
        </div>
      </header>
      <nav className="eba-notifications__filters" aria-label="Filter notifications">{(["all", "needs-action", "message", "approval", "task", "meeting", "game", "mentions"] as const).map((key) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{key === "all" ? "All" : key === "needs-action" ? "Needs action" : key === "message" ? "Messages" : key === "approval" ? "Approvals" : key === "task" ? "Tasks" : key === "meeting" ? "Meetings" : key === "game" ? "Games" : "Mentions"}</button>)}</nav>
      <label className="eba-notifications__category-select">Filter<select aria-label="Notification category" value={filter} onChange={event => setFilter(event.target.value as NotificationFilter)}>{(["all", "needs-action", "message", "approval", "task", "meeting", "game", "mentions"] as const).map(key=><option key={key} value={key}>{key === "all" ? "All" : key === "needs-action" ? "Needs action" : key === "message" ? "Messages" : key === "approval" ? "Approvals" : key === "task" ? "Tasks" : key === "meeting" ? "Meetings" : key === "game" ? "Games" : "Mentions"}</option>)}</select></label>
      <div className="eba-notifications__body" aria-live="polite">
        {unreadCountError && <p className="eba-notifications__caught-up" role="status">Unread count is unavailable. Retry the page to check it again.</p>}
        {listError ? <div className="eba-notifications__state" role="alert">{listError}<button type="button" onClick={() => router.refresh()}>Retry</button></div>
          : <>
          {actionError && <div className="eba-notifications__state" role="alert">{actionError}<button type="button" onClick={retry} disabled={busy}>Retry</button></div>}
          {visibleItems.length === 0 ? <p className="eba-notifications__caught-up" role="status">{filter === "needs-action" ? "No notifications need action" : items.length ? "No notifications in this category" : "You’re all caught up"}</p>
          : <ul>{visibleItems.map((item) => <li className="eba-notification-row" key={item.id} data-unread="true" data-category={item.category ?? notificationCategory(item.href)}>
            <span className="eba-notification__category-icon" aria-hidden="true"><NotificationCategoryIcon category={item.category ?? notificationCategory(item.href)}/></span>
            <div className="eba-notification-row__copy">
            <Link className="eba-notification-row__link" href={item.href} prefetch={false} onClick={(event) => { event.preventDefault(); void mark(item.id, item.href); }}>
              <span className="eba-notifications__title">{item.title}</span><time dateTime={item.createdAt}>{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(item.createdAt))}</time>
            </Link>
            {(item.meeting || item.workflowStatus && item.workflowStatus !== "pending" || item.gameRoomId && item.actionable) && <div className="eba-notification-row__actions">
            {item.gameRoomId&&item.actionable&&<GameInvitationActions roomId={item.gameRoomId}/>}
            {item.workflowStatus&&item.workflowStatus!=="pending"&&<span className="eba-notifications__workflow-status" role="status">{item.workflowStatus === "accepted" ? "Accepted" : item.workflowStatus === "declined" ? "Declined" : item.workflowStatus === "expired" ? "Expired" : item.workflowStatus === "cancelled" ? "Cancelled" : item.workflowStatus === "completed" ? "Completed" : item.workflowStatus}</span>}
            {item.meeting && <NotificationJoin meeting={item.meeting}/>}
            </div>}
            </div>
            <span className="eba-notifications__unread-dot" aria-label="Unread" title="Unread"/>
          </li>)}</ul>}
          </>}
      </div>
    </section>}
  </div>;
}



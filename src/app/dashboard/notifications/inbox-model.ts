import { notificationCategory } from "./category-model";

export type InboxViewItem = { id: number; createdAt: string; readAt: string | null; title: string; href: string; meeting?: { id: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled"; joining_closed_at?: string | null } };
export type NotificationFilter = "all" | "needs-action" | "message" | "approval" | "task" | "meeting" | "game" | "mentions";
export function matchesNotificationFilter(item: { href: string; category?: string; actionable?: boolean; isMention?: boolean }, filter: NotificationFilter) {
  if (filter === "all") return true;
  if (filter === "needs-action") return item.actionable === true;
  if (filter === "mentions") return item.isMention === true;
  return (item.category ?? notificationCategory(item.href)) === filter;
}
export function mergeUnreadSnapshot(current: InboxViewItem[], incoming: InboxViewItem[], locallyRead: ReadonlySet<number>, latestUnreadId: number) {
  const keepNewerThanSnapshot = current.filter((item) => item.id > latestUnreadId && !locallyRead.has(item.id));
  const merged = new Map<number, InboxViewItem>();
  for (const item of [...keepNewerThanSnapshot, ...incoming]) if (!locallyRead.has(item.id)) merged.set(item.id, item);
  return [...merged.values()].sort((a, b) => b.id - a.id);
}
export function removeConfirmedUnread(items: InboxViewItem[], confirmedIds: number[]) {
  const removed = new Set(confirmedIds);
  return items.filter((item) => !removed.has(item.id));
}
export function closesForOutsidePointer(isInside: boolean) { return !isInside; }
export function closesForKey(key: string, open: boolean) { return open && key === "Escape"; }

export async function requestNotificationRead(fetcher: typeof fetch, id: number | "all") {
  const response = await fetcher("/dashboard/notifications/api", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
  });
  const result = await response.json() as { error?: string; markedIds?: number[]; unreadCount?: number | null };
  if (!response.ok) throw new Error(result.error ?? "Could not mark notifications as read.");
  return { markedIds: result.markedIds ?? [], unreadCount: result.unreadCount ?? null };
}

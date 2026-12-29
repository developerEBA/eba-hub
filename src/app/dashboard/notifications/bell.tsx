import type { accountActor } from "../../../lib/account-profile/server";
import { loadNotificationRows, notificationViews, type NotificationRole } from "./data";
import { NotificationBellClient } from "./bell-client";

type Actor = NonNullable<Awaited<ReturnType<typeof accountActor>>>;

export async function NotificationBell({ role, unreadMessageCount = 0, actor, unreadMessageCountPromise }: { role: NotificationRole; unreadMessageCount?: number; unreadMessageCountPromise?: Promise<number>; actor: Actor | null }) {
  if (!actor || actor.role !== role) return null;
  const { client, user } = actor;
  const [rows, currentMessages] = await Promise.all([loadNotificationRows(client, user.id, { unreadOnly: true, limit: 25, count: true }), unreadMessageCountPromise ?? unreadMessageCount]);
  const items = rows.data ? await notificationViews(client, role, user.id, rows.data) : [];
  const unreadNotifications = (rows.data ?? []).map((item) => ({ id: item.id, conversationId: item.conversation_id }));
  const latestUnreadId = Math.max(0, ...unreadNotifications.map((item) => item.id));
  return <NotificationBellClient key={user.id} userId={user.id} initialItems={items} initialCount={rows.count ?? 0}
    initialLatestId={latestUnreadId} initialUnreadNotifications={unreadNotifications}
    unreadCountError={Boolean(rows.error)} loadError={Boolean(rows.error)} unreadMessageCount={currentMessages}/>;
}

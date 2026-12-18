import { createStaffClient } from "../../../lib/staff-auth";
import { loadNotificationRows, notificationViews, type NotificationRole } from "./data";
import { NotificationBellClient } from "./bell-client";

export async function NotificationBell({ role, unreadMessageCount = 0 }: { role: NotificationRole; unreadMessageCount?: number }) {
  const client = await createStaffClient();
  if (!client) return null;
  const { data: identity, error: identityError } = await client.auth.getUser();
  if (identityError || !identity.user) return null;
  const user = identity.user;
  const [rows, count] = await Promise.all([
    loadNotificationRows(client, user.id, { unreadOnly: true, limit: 25 }),
    client.from("hub_notifications").select("id", { count: "exact", head: true }).eq("recipient_id", user.id).is("read_at", null),
  ]);
  const items = rows.data ? await notificationViews(client, role, user.id, rows.data) : [];
  const unreadNotifications = (rows.data ?? []).map((item) => ({ id: item.id, conversationId: item.conversation_id }));
  const latestUnreadId = Math.max(0, ...unreadNotifications.map((item) => item.id));
  return <NotificationBellClient userId={user.id} initialItems={items} initialCount={count.count ?? 0}
    initialLatestId={latestUnreadId} initialUnreadNotifications={unreadNotifications}
    unreadCountError={Boolean(count.error)} loadError={Boolean(rows.error)} unreadMessageCount={unreadMessageCount}/>;
}

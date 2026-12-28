import type { createStaffClient } from "../../../lib/staff-auth";

export type NotificationSnapshot = { ids: number[]; unreadCount: number; unreadMessageCount: number };

/** A bounded, RLS-scoped status check: no content joins or dashboard rendering. */
export async function notificationSnapshot(client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>, userId: string): Promise<NotificationSnapshot | null> {
  const [rows, messages] = await Promise.all([
    client.from("hub_notifications").select("id", { count: "exact" }).eq("recipient_id", userId).is("read_at", null).order("id", { ascending: false }).limit(25),
    client.rpc("connect_unread_counts"),
  ]);
  if (rows.error || messages.error || rows.count === null) return null;
  return {
    ids: (rows.data ?? []).map(row => Number(row.id)),
    unreadCount: rows.count,
    unreadMessageCount: ((messages.data ?? []) as { unread_count: number }[]).reduce((sum,row)=>sum+Number(row.unread_count||0),0),
  };
}

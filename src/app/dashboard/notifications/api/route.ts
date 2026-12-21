import { requireOverviewAccess } from "../../access";

const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  try {
    const { client, user } = await requireOverviewAccess();
    const unread = await client.from("hub_notifications").select("id", { count: "exact", head: true })
      .eq("recipient_id", user.id).is("read_at", null);
    if (unread.error) return Response.json({ error: "Unread count is unavailable." }, { status: 503, headers });
    return Response.json({ unreadCount: unread.count ?? 0 }, { headers });
  } catch {
    return Response.json({ error: "Sign in again." }, { status: 401, headers });
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ error: "Request origin rejected." }, { status: 403, headers });
  try {
    const { client, user } = await requireOverviewAccess();
    const payload = (await request.json()) as { id?: unknown };
    const all = payload.id === "all";
    if (!all && (!Number.isSafeInteger(payload.id) || Number(payload.id) < 1))
      return Response.json({ error: "Notification unavailable." }, { status: 400, headers });
    let query = client.from("hub_notifications").update({ read_at: new Date().toISOString() })
      .eq("recipient_id", user.id).is("read_at", null);
    if (!all) query = query.eq("id", payload.id as number);
    const result = await query.select("id");
    if (result.error) return Response.json({ error: "Could not mark notifications as read." }, { status: 503, headers });
    const markedIds = result.data.map((row) => row.id);
    const unread = await client.from("hub_notifications").select("id", { count: "exact", head: true })
      .eq("recipient_id", user.id).is("read_at", null);
    return Response.json({ ok: true, markedIds, unreadCount: unread.error ? null : unread.count ?? 0 }, { headers });
  } catch {
    return Response.json({ error: "Sign in again." }, { status: 401, headers });
  }
}

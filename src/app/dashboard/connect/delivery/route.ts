import { requireOverviewAccess } from "../../access";
import type { ConnectMessage } from "../model";
import { messageFields } from "../history-data";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("notifications") ?? "";
  const parts = raw.split(",");
  if (parts.length > 200 || parts.some(part => !/^[1-9]\d{0,14}$/.test(part)))
    return Response.json({ error: "Invalid notifications." }, { status: 400, headers });
  const ids = [...new Set(parts.map(Number))];
  try {
    const { client, user } = await requireOverviewAccess();
    const expected = new URL(request.url).searchParams.get("recipient");
    if (expected && expected !== user.id) return Response.json({ error: "Account changed." }, { status: 403, headers });
    // The authenticated device must retrieve an actual authorized message
    // envelope before acknowledging it. A push-provider success or generic
    // notification ID by itself is not evidence of message delivery.
    const alerts = await client.from("hub_notifications").select("message_id,conversation_id")
      .eq("recipient_id", user.id).in("id", ids).not("message_id", "is", null).not("conversation_id", "is", null);
    if (alerts.error) return Response.json({ error: "Delivery unavailable." }, { status: 503, headers });
    const pairs = new Set((alerts.data ?? []).map(row => `${row.message_id}:${row.conversation_id}`));
    const messageIds = [...new Set((alerts.data ?? []).map(row => Number(row.message_id)).filter(id => Number.isSafeInteger(id) && id > 0))];
    if (!messageIds.length) return Response.json({ userId: user.id, messages: [] }, { headers });
    const messages = await client.from("connect_messages").select(messageFields + ",conversation_id")
      .in("id", messageIds).neq("sender_id", user.id).is("deleted_at", null).returns<(ConnectMessage & { conversation_id: string })[]>();
    if (messages.error) return Response.json({ error: "Delivery unavailable." }, { status: 503, headers });
    return Response.json({ userId: user.id, messages: (messages.data ?? []).filter(row => pairs.has(`${row.id}:${row.conversation_id}`)) }, { headers });
  } catch {
    return Response.json({ error: "Sign in again." }, { status: 401, headers });
  }
}

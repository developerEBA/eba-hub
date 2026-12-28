import { requireOverviewAccess } from "../../access";
import { loadChatHistory, messageFields } from "../history-data";
import { isConversationId, type ConnectMessage } from "../model";
import type { MessageReceipt } from "../message-receipts";

type ReceiptConversation = { id: string; room_type?: string | null; member_low?: string | null; member_high?: string | null };
async function receiptsFor(client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"], room: string, ids: number[]) {
  if (!ids.length) return [];
  const { data, error } = await client.rpc("connect_outgoing_receipts", { p_room: room, p_message_ids: ids });
  return error ? null : (data ?? []) as MessageReceipt[];
}

export async function GET(request: Request) {
  const { client, user } = await requireOverviewAccess();
  const params = new URL(request.url).searchParams;
  const room = params.get("chat");
  const cursor = params.get("before");
  const message = params.get("message");
  const receiptsOnly = params.get("receipts") === "1";
  const headers = { "Cache-Control": "private, no-store" };
  if (!isConversationId(room)
    || (message !== null && !/^[1-9]\d{0,14}$/.test(message))
    || (cursor !== null && !/^[1-9]\d{0,14}$/.test(cursor))
    || (receiptsOnly && message !== null)) {
    return new Response(null, { status: 400, headers });
  }

  const { data: conversation } = await client.from("connect_conversations")
    .select("id,room_type,member_low,member_high").eq("id", room).maybeSingle<ReceiptConversation>();
  if (!conversation) return new Response(null, { status: 404, headers });

  if (message) {
    const { data } = await client.from("connect_messages").select(messageFields)
      .eq("conversation_id", room).eq("id", message).maybeSingle<ConnectMessage>();
    return data ? Response.json(data, { headers }) : new Response(null, { status: 404, headers });
  }

  if (receiptsOnly) {
    const rawIds = params.get("ids") ?? "";
    const messageIds = rawIds ? rawIds.split(",").map(Number) : [];
    if (messageIds.length > 200 || messageIds.some((id) => !Number.isSafeInteger(id) || id < 1)) return new Response(null, { status: 400, headers });
    const receipts = await receiptsFor(client, room, messageIds);
    return receipts ? Response.json({ receipts }, { headers }) : new Response(null, { status: 503, headers });
  }

  const result = await loadChatHistory(client, room, cursor ? Number(cursor) : undefined);
  if (result.error) return new Response(null, { status: 503, headers });
  const ownIds = result.messages.filter((item) => item.sender_id === user.id && !item.deleted_at).map((item) => item.id);
  const receipts = await receiptsFor(client, room, ownIds);
  return Response.json({ messages: result.messages, hasOlder: result.hasOlder, ...(receipts ? { receipts } : {}) }, { headers });
}

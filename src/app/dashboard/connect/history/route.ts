import { requireOverviewAccess } from "../../access";
import { loadChatHistory, messageFields } from "../history-data";
import { isConversationId, type ConnectMessage } from "../model";
import { messagesReadByEveryRecipient, type ConnectReadReceipt } from "../read-receipts";

type ReceiptConversation = {
  id: string;
  room_type?: string | null;
  member_low?: string | null;
  member_high?: string | null;
};

async function authorizedRecipients(
  client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"],
  conversation: ReceiptConversation,
  userId: string,
) {
  if (conversation.room_type === "dm") {
    if (conversation.member_low === userId) return conversation.member_high ? [conversation.member_high] : [];
    if (conversation.member_high === userId) return conversation.member_low ? [conversation.member_low] : [];
    return [];
  }
  if (conversation.room_type === "general") {
    const { data, error } = await client.from("connect_profiles").select("user_id").returns<{ user_id: string }[]>();
    return error ? [] : (data ?? []).map((row) => row.user_id).filter((id) => id !== userId);
  }
  if (conversation.room_type === "department") {
    const { data, error } = await client.rpc("connect_department_members", { room: conversation.id });
    return error ? [] : ((data ?? []) as { user_id: string }[]).map((row) => row.user_id).filter((id) => id !== userId);
  }
  // Archived conversations have an historical audience that cannot be derived
  // from current membership. Leave their outgoing messages at one saved tick.
  return [];
}

async function readIdsFor(
  client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"],
  conversation: ReceiptConversation,
  userId: string,
  messageIds: number[],
) {
  if (!messageIds.length) return [];
  const recipientIds = await authorizedRecipients(client, conversation, userId);
  if (!recipientIds.length) return [];
  const { data, error } = await client.rpc("connect_outgoing_read_receipts", { room: conversation.id, message_ids: messageIds });
  if (error) return null;
  return messagesReadByEveryRecipient(messageIds, recipientIds, (data ?? []) as ConnectReadReceipt[]);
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
    const readIds = await readIdsFor(client, conversation, user.id, messageIds);
    return readIds ? Response.json({ readIds }, { headers }) : new Response(null, { status: 503, headers });
  }

  const result = await loadChatHistory(client, room, cursor ? Number(cursor) : undefined);
  if (result.error) return new Response(null, { status: 503, headers });
  const ownIds = result.messages.filter((item) => item.sender_id === user.id && !item.deleted_at).map((item) => item.id);
  const readIds = await readIdsFor(client, conversation, user.id, ownIds);
  return Response.json({ messages: result.messages, hasOlder: result.hasOlder, ...(readIds ? { readIds } : {}) }, { headers });
}

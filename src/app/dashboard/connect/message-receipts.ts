export type ReceiptKind = "delivered" | "read" | "listened";
export type MessageReceipt = {
  message_id: number;
  recipient_id: string | null;
  recipient_name: string | null;
  delivered_at: string | null;
  read_at: string | null;
  listened_at: string | null;
  available: boolean;
};
export function receiptState(rows: MessageReceipt[]) {
  if (!rows.length) return "sent" as const;
  if (rows.every(row => row.available && row.read_at)) return "read" as const;
  if (rows.every(row => row.available && row.delivered_at)) return "delivered" as const;
  return "sent" as const;
}
export function allListened(rows: MessageReceipt[]) {
  return rows.length > 0 && rows.every(row => row.available && row.listened_at);
}
export async function acknowledgeReceipts(kind: ReceiptKind, messageIds: number[], expectedUserId: string) {
  const ids = [...new Set(messageIds)];
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/dashboard/connect/receipts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, messageIds: ids.slice(i, i + 200), expectedUserId }),
    });
    if (!response.ok || response.redirected) return false;
  }
  return true;
}
export function audioPlayedFraction(audio: Pick<HTMLAudioElement, "played" | "duration">) {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return 0;
  let seconds = 0;
  for (let i = 0; i < audio.played.length; i++) seconds += Math.max(0, audio.played.end(i) - audio.played.start(i));
  return Math.min(1, seconds / audio.duration);
}

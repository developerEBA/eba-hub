export async function acknowledgeNotificationDelivery(fetcher: typeof fetch, notifications: number[], expectedUserId: string) {
  const ids = [...new Set(notifications)].filter(id => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return true;
  const response = await fetcher("/dashboard/connect/delivery?notifications=" + ids.join(",") + "&recipient=" + encodeURIComponent(expectedUserId), {
    credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
  });
  if (!response.ok) return false;
  const payload = await response.json();
  if (payload.userId !== expectedUserId || !Array.isArray(payload.messages)) return false;
  const messageIds = [...new Set<number>(payload.messages.map((message: { id: number }) => message.id))]
    .filter(id => Number.isSafeInteger(id) && id > 0);
  if (!messageIds.length) return true;
  // The response has reached this device. Acknowledging delivery here does not
  // mark a chat as read, mark a notification read, or claim voice playback.
  const ack = await fetcher("/dashboard/connect/receipts", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ kind: "delivered", messageIds, expectedUserId }),
  });
  if (!ack.ok) return false;
  return (await ack.json()).ok === true;
}

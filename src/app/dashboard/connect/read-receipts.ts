export type ConnectReadReceipt = { message_id: number; reader_id: string };

/** Return only messages read by every authorized recipient supplied by the server. */
export function messagesReadByEveryRecipient(
  messageIds: number[],
  recipientIds: string[],
  receipts: ConnectReadReceipt[],
) {
  const recipients = [...new Set(recipientIds)];
  if (!recipients.length) return [];

  const readersByMessage = new Map<number, Set<string>>();
  for (const receipt of receipts) {
    const readers = readersByMessage.get(Number(receipt.message_id)) ?? new Set<string>();
    readers.add(receipt.reader_id);
    readersByMessage.set(Number(receipt.message_id), readers);
  }

  return messageIds.filter((messageId) => {
    const readers = readersByMessage.get(messageId);
    return Boolean(readers && recipients.every((recipientId) => readers.has(recipientId)));
  });
}

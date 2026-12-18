export function isActivelyViewingNotifiedConversation(
  notificationConversationId: string | null | undefined,
  activeConversationId: string | null,
  visible: boolean,
  focused: boolean,
) {
  return Boolean(
    notificationConversationId &&
    activeConversationId === notificationConversationId &&
    visible &&
    focused,
  );
}

export function hasUnviewedNotification(
  notifications: { conversationId: string | null }[],
  activeConversationId: string | null,
  visible: boolean,
  focused: boolean,
) {
  return notifications.some((item) => !isActivelyViewingNotifiedConversation(
    item.conversationId,
    activeConversationId,
    visible,
    focused,
  ));
}

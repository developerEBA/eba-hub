export type NotificationCategory = "message" | "approval" | "task" | "meeting" | "game" | "announcement" | "recognition" | "client" | "hub";

/** Presentation-only classification from the already-authorized destination. */
export function notificationCategory(href: string): NotificationCategory {
  const path = href.split(/[?#]/, 1)[0];
  if (path.startsWith("/dashboard/connect")) return "message";
  if (path.startsWith("/dashboard/approvals") || path.startsWith("/dashboard/requests")) return "approval";
  if (path.startsWith("/dashboard/projects") || path.startsWith("/dashboard/my-tasks")) return "task";
  if (path.startsWith("/dashboard/calendar")) return "meeting";
  if (path.startsWith("/dashboard/games")) return "game";
  if (path.startsWith("/dashboard/announcements")) return "announcement";
  if (path.startsWith("/dashboard/insights")) return "recognition";
  if (path.startsWith("/dashboard/clients")) return "client";
  return "hub";
}

/** Classify from notification identity before considering a destination path. */
export function notificationRecordCategory(item: { employee_task_completion_event_id?: number | null; department_task_completion_event_id?: number | null; workflow_notification_events?: { event_type: string } | null; task_reminder_id?: number | null; game_room_id?: string | null; calendar_occurrence_id?: string | null; client_message_id?: number | null; approval_id?: string | null; conversation_id?: string | null; is_mention?: boolean }, href: string): NotificationCategory {
  if (item.employee_task_completion_event_id || item.department_task_completion_event_id || item.task_reminder_id) return "task";
  const eventType = item.workflow_notification_events?.event_type;
  if (eventType === "plan_submitted" || eventType === "task_assigned") return "task";
  if (eventType === "announcement_published") return "announcement";
  if (eventType === "meeting_changed" || eventType === "meeting_withdrawn") return "meeting";
  if (eventType === "game_response" || item.game_room_id) return "game";
  if (item.calendar_occurrence_id) return "meeting";
  if (item.approval_id) return "approval";
  if (item.client_message_id) return "client";
  if (item.conversation_id) return "message";
  return eventType ? "hub" : notificationCategory(href);
}

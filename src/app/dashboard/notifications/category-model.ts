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

export type OverviewCalendarEvent = { id: string; title: string; starts_at: string; ends_at: string; kind: "meeting" | "private"; meeting?: unknown };
export type OverviewMeetingShape = { id: string; title: string; starts_at: string; ends_at: string; status: string };
export type OverviewPrivateEntry = { id: string; title: string; starts_at: string; ends_at: string };

export function mergeOverviewUpcomingEvents<T extends OverviewMeetingShape>(meetings: T[], privateEntries: OverviewPrivateEntry[], now = Date.now()): OverviewCalendarEvent[] {
  const authorizedMeetings = meetings
    .filter((meeting) => meeting.status === "scheduled" && Date.parse(meeting.ends_at) > now)
    .map((meeting) => ({ id: meeting.id, title: meeting.title, starts_at: meeting.starts_at, ends_at: meeting.ends_at, kind: "meeting" as const, meeting }));
  const activePrivate = privateEntries
    .filter((entry) => Date.parse(entry.ends_at) > now)
    .map((entry) => ({ id: entry.id, title: entry.title, starts_at: entry.starts_at, ends_at: entry.ends_at, kind: "private" as const }));
  return [...authorizedMeetings, ...activePrivate].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
}

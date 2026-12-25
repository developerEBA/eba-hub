import { createStaffClient } from "../../../lib/staff-auth";
import { departmentNames, generalId } from "../connect/model";
import { clientDirectoryPath } from "../clients/directory";
import { reminderLabel, type ReminderStage } from "../../../lib/calendar-reminders/model";
import { validMeetUrl } from "../calendar/meet-model";
import { notificationDestination } from "./destination-model";
import { notificationRecordCategory, type NotificationCategory } from "./category-model";

type InboxItem = {
  id: number; approval_id: string | null; conversation_id: string | null; created_at: string; read_at: string | null;
  is_mention: boolean; client_message_id: number | null; client_conversation_messages: { client_id: string } | null;
  calendar_occurrence_id?: string | null; calendar_lead_minutes?: ReminderStage;
  task_reminder_id?: number | null; employee_task_completion_event_id?: number | null; department_task_completion_event_id?: number | null;
  workflow_event_id?: number | null;
  workflow_notification_events?: { event_type: string; record_id: string; revision: number; target_path: string } | null;
  game_room_id?: string | null;
  task_deadline_reminders?: { id: number; task_kind: string; task_id: string; due_date: string; status: string } | null;
  calendar_occurrences?: { id: string; title: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled"; join_url: string | null; joining_closed_at?: string | null } | null;
};
export type NotificationView = {
  id: number; createdAt: string; readAt: string | null; title: string; href: string; category?: NotificationCategory;
  gameRoomId?: string;
  workflowStatus?: string;
  actionable?: boolean;
  isMention?: boolean;
  meeting?: { id: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled"; joining_closed_at?: string | null };
};
export type NotificationRole = "CEO" | "Admin" | "HOD" | "Employee";
type NotificationClient = NonNullable<Awaited<ReturnType<typeof createStaffClient>>>;

const legacy = "id,approval_id,conversation_id,created_at,read_at,is_mention,client_message_id,client_conversation_messages(client_id)";
const calendar = legacy + ",calendar_occurrence_id,calendar_lead_minutes,calendar_occurrences(id,title,starts_at,ends_at,status,join_url,joining_closed_at)";
const task = legacy + ",task_reminder_id,task_deadline_reminders(id,task_kind,task_id,due_date,status)";
const variants = [
  calendar + ",game_room_id,task_reminder_id,employee_task_completion_event_id,department_task_completion_event_id,workflow_event_id,workflow_notification_events(event_type,record_id,revision,target_path),task_deadline_reminders(id,task_kind,task_id,due_date,status)",
  calendar + ",game_room_id,task_reminder_id,task_deadline_reminders(id,task_kind,task_id,due_date,status)",
  task,
  calendar + ",game_room_id",
  calendar,
  legacy,
];
const missingColumnCodes = new Set(["42703", "PGRST204", "PGRST200"]);

export async function loadNotificationRows(client: NotificationClient, userId: string, options: { unreadOnly?: boolean; before?: number; limit?: number; count?: boolean } = {}) {
  let result: { data: InboxItem[] | null; error: { code?: string; message: string } | null; count: number | null } | undefined;
  for (const columns of variants) {
    let query = client.from("hub_notifications").select(columns, options.count ? { count: "exact" } : undefined).eq("recipient_id", userId);
    if (options.unreadOnly) query = query.is("read_at", null);
    if (options.before) query = query.lt("id", options.before);
    result = await query.order("id", { ascending: false }).limit(options.limit ?? 25).overrideTypes<InboxItem[], { merge: false }>();
    if (!result.error || !missingColumnCodes.has(result.error.code ?? "")) break;
  }
  return result!;
}

export async function notificationViews(client: NotificationClient, role: NotificationRole, userId: string, rows: InboxItem[], now = Date.now()): Promise<NotificationView[]> {
  const conversationIds = [...new Set(rows.map((item) => item.conversation_id).filter((id): id is string => Boolean(id)))];
  const approvalIds = [...new Set(rows.map((item) => item.approval_id).filter((id): id is string => Boolean(id)))];
  const gameRoomIds = [...new Set(rows.map((item) => item.game_room_id).filter((id): id is string => Boolean(id)))];
  const [{ data: conversationRows }, { data: ownRequests }, { data: gameInvites }] = await Promise.all([
    conversationIds.length ? client.from("connect_conversations").select("id,room_type,department").in("id", conversationIds) : Promise.resolve({ data: [] }),
    approvalIds.length
      ? client.from("approval_requests").select("id,title,status,requester_id,assigned_reviewer_id").in("id", approvalIds)
      : Promise.resolve({ data: [] }),
    gameRoomIds.length ? client.from("game_invites").select("room_id,status,expires_at,user_id").in("room_id", gameRoomIds).eq("user_id", userId) : Promise.resolve({ data: [] }),
  ]);
  const conversations = new Map((conversationRows ?? []).map((room) => [room.id, room]));
  const requests = new Map((ownRequests ?? []).map((request) => [request.id, request]));
  const invites = new Map((gameInvites ?? []).map((invite) => [invite.room_id, invite]));
  const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
  const dueDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });
  let completionTargets = new Map<number,{id:string;recordType:"employee_task"|"department_plan";href:string}>();
  const completionIds = rows.filter((item) => item.employee_task_completion_event_id || item.department_task_completion_event_id).map((item)=>item.id);
  if (completionIds.length) {
    const targets = await client.rpc("notification_task_completion_targets", { p_notification_ids: completionIds });
    if (!targets.error) completionTargets = new Map((targets.data ?? []).map((row: { notification_id: number; task_id: string;record_type:"employee_task"|"department_plan";target_path:string }) => [row.notification_id,{id:row.task_id,recordType:row.record_type,href:row.target_path}]));
  }
  const views: NotificationView[] = [];
  for (const item of rows) {
    let title = "", href = "/dashboard", meeting: NotificationView["meeting"];
    if (item.employee_task_completion_event_id || item.department_task_completion_event_id) {
      const destination = notificationDestination(item,completionTargets.get(item.id)); title=destination.title; href=destination.href;
    } else if (item.workflow_event_id && item.workflow_notification_events) {
        const destination = notificationDestination(item); title=destination.title; href=destination.href;
    } else if (item.task_reminder_id) {
      const reminder = item.task_deadline_reminders;
      if (!reminder) continue;
      const due = dueDate.format(new Date(`${reminder.due_date}T12:00:00Z`));
      title = `Task deadline reminder · Due ${due} (Lagos date)`; href = "/dashboard/projects";
    } else if (item.game_room_id) {
      title = "You have a game challenge"; href = `/dashboard/games?room=${encodeURIComponent(item.game_room_id)}`;
    } else if (item.calendar_occurrence_id) {
      const occurrence = item.calendar_occurrences;
      if (!occurrence) continue;
      const cancelled = occurrence.status === "cancelled";
      title = `${occurrence.title} · ${cancelled ? "Meeting cancelled" : reminderLabel(item.calendar_lead_minutes!, occurrence.starts_at, now)} · ${dateTime.format(new Date(occurrence.starts_at))} · Lagos`;
      href = `/dashboard/calendar?meeting=${encodeURIComponent(occurrence.id)}`;
      if (!cancelled && validMeetUrl(occurrence.join_url)) meeting = { id: occurrence.id, starts_at: occurrence.starts_at, ends_at: occurrence.ends_at, status: occurrence.status, joining_closed_at: occurrence.joining_closed_at };
    } else {
      const room = conversations.get(item.conversation_id ?? "");
      const department = room?.room_type === "department" ? departmentNames[room.department ?? ""] ?? room.department : "";
      const message = item.client_conversation_messages;
      const ownRequest = item.approval_id ? requests.get(item.approval_id) : null;
      const decisionLabel = ownRequest?.status === "approved" ? "Request approved"
        : ownRequest?.status === "rejected" ? "Request rejected"
        : ownRequest?.status === "changes_requested" ? "Changes requested" : null;
      const assignedReview = role === "HOD" && ownRequest?.assigned_reviewer_id === userId;
      if (item.client_message_id) {
        title = "New client message";
        href = `${message ? `${clientDirectoryPath}/${encodeURIComponent(message.client_id)}` : clientDirectoryPath}?tab=messages`;
      } else if (item.approval_id) {
        title = decisionLabel ?? (ownRequest?.status === "pending" ? "New approval request" : "Approval request update");
        const query = new URLSearchParams({ ...(assignedReview ? { view: "review" } : {}), request: item.approval_id });
        href = `${role === "Employee" ? "/dashboard/requests" : "/dashboard/approvals"}?${query.toString()}`;
      } else if (item.conversation_id) {
        if(item.is_mention){title="You were mentioned in Messages";href=`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`}
        else if(item.conversation_id===generalId){title="New message in EBA General";href=`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`}
        else if(department){title=`New message in ${department}`;href=`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`}
        else if(room?.room_type==="legacy_shared"){title="Message in archived Connect history";href=`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`}
        else if(room?.room_type==="dm"){title="New direct message";href=`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`}
        else {title="Hub update";href="/dashboard"}
      } else {
        const destination=notificationDestination(item); title=destination.title; href=destination.href;
      }
    }
    if (title === "Hub update" && !item.workflow_event_id && !item.game_room_id && !item.calendar_occurrence_id && !item.task_reminder_id && !item.employee_task_completion_event_id && !item.department_task_completion_event_id && !item.approval_id && !item.client_message_id && !item.conversation_id) title = "EBA Hub update";
    const invite = item.game_room_id ? invites.get(item.game_room_id) : null;
    const expired = Boolean(invite?.expires_at && Date.parse(invite.expires_at) <= now);
    const workflowStatus = invite ? (expired && invite.status === "pending" ? "expired" : invite.status) : undefined;
    views.push({ id: item.id, createdAt: item.created_at, readAt: item.read_at, title, href, category: notificationRecordCategory(item, href), isMention: item.is_mention, ...(meeting ? { meeting } : {}), ...(item.game_room_id ? { gameRoomId:item.game_room_id } : {}), ...(workflowStatus ? { workflowStatus, actionable: workflowStatus === "pending" && !expired } : {}) });
  }
  return views;
}

export async function loadNotificationPage(client: NotificationClient, role: NotificationRole, userId: string, options: { unreadOnly?: boolean; before?: number; limit?: number } = {}) {
  const result = await loadNotificationRows(client, userId, { ...options, limit: (options.limit ?? 25) + 1 });
  if (result.error) return { error: result.error, items: [] as NotificationView[], nextBefore: null as number | null };
  const rows = result.data ?? [];
  const pageRows = rows.slice(0, options.limit ?? 25);
  const items = await notificationViews(client, role, userId, pageRows);
  return { error: null, items, nextBefore: rows.length > pageRows.length ? pageRows.at(-1)?.id ?? null : null };
}

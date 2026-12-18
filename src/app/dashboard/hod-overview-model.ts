import type { FocusTask } from "./today-focus-model";

export type HODOverviewTask = FocusTask & { is_assignee?: boolean };
export type HODAttentionTask = FocusTask & { assigned_by_role?: string };

export function assignedHodTasks(rows: HODOverviewTask[]) {
  return rows.filter(task => task.is_assignee);
}

export function activeHodTaskCount(rows: HODOverviewTask[]) {
  return new Set(assignedHodTasks(rows).filter(task => task.status !== "completed")
    .map(task => `${task.record_type}:${task.task_id}`)).size;
}

export function ownHodTasks(rows: HODOverviewTask[], userId: string) {
  return assignedHodTasks(rows).filter(task => task.assigned_by_user_id === userId);
}

export function receivedHodTasks(rows: HODAttentionTask[], userId: string) {
  return rows.filter(task => task.status !== "completed" && task.assigned_by_user_id !== userId
    && ["ceo", "admin", "hod"].includes(task.assigned_by_role ?? ""));
}

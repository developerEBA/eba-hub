import { todayFocusAssignedTasks, type FocusTask } from "./today-focus-model";

export type HODOverviewTask = FocusTask & { is_assignee?: boolean };
export type HODAttentionTask = FocusTask & { assigned_by_role?: string };

export function assignedHodTasks(rows: HODOverviewTask[], userId?: string) {
  return todayFocusAssignedTasks(rows, userId);
}

export function ownHodTasks(rows: HODOverviewTask[], userId: string) {
  return assignedHodTasks(rows).filter(task => task.assigned_by_user_id === userId);
}

export function receivedHodTasks(rows: HODAttentionTask[], userId: string) {
  return rows.filter(task => task.status !== "completed" && task.assigned_by_user_id !== userId
    && ["ceo", "admin", "hod"].includes(task.assigned_by_role ?? ""));
}

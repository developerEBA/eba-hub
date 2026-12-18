import { employeeNeedsAttention, todayFocusAssignedTasks, type FocusTask } from "./today-focus-model";

export type EmployeeOverviewProjectTask = FocusTask & {
  assignee_user_id: string;
  is_assignee: boolean;
};

function uniqueTasks<T extends FocusTask>(rows: T[]) {
  return [...new Map(rows.map(task => [`${task.record_type}:${task.task_id}`, task])).values()];
}

export function employeeOverviewTaskBuckets(
  projectRows: EmployeeOverviewProjectTask[],
  attentionRows: FocusTask[],
  userId: string,
  today: string,
) {
  const assignedToEmployee = todayFocusAssignedTasks(projectRows.filter(task => task.assignee_user_id === userId));
  const myTasks = assignedToEmployee.filter(task => task.assigned_by_user_id === userId);
  const myTaskKeys = new Set(myTasks.map(task => `${task.record_type}:${task.task_id}`));
  const needsAttention = uniqueTasks(employeeNeedsAttention(attentionRows, userId, today)
    .filter(task => !myTaskKeys.has(`${task.record_type}:${task.task_id}`)));
  return { assignedToEmployee, myTasks, needsAttention };
}

export type ProjectTaskScopeRow = {
  task_id: string;
  record_type: string;
  assigned_by_user_id: string | null;
  is_assignee: boolean;
  is_assigner: boolean;
};

function uniqueCount<T extends ProjectTaskScopeRow>(rows: T[]) {
  return new Set(rows.map(task => `${task.record_type}:${task.task_id}`)).size;
}

export function projectTaskScopes<T extends ProjectTaskScopeRow>(tasks: T[], userId: string) {
  const assigned = tasks.filter(task => task.is_assignee);
  const myTasks = assigned.filter(task => task.assigned_by_user_id === userId);
  // Historical recipient rows can remain authorized even when the assigner
  // identity was never recorded. Keep them reachable in this recipient scope;
  // consumers should label the author as unknown rather than infer identity.
  const assignedToMe = assigned.filter(task => task.assigned_by_user_id === null || task.assigned_by_user_id !== userId);
  const assignmentsManaged = tasks.filter(task => task.is_assigner && !task.is_assignee);
  return { myTasks, assignedToMe, assignmentsManaged };
}

export function projectTaskCounts<T extends ProjectTaskScopeRow>(tasks: T[], userId: string) {
  const scopes = projectTaskScopes(tasks.filter(task => (task as T & { status?: string }).status !== "completed"), userId);
  return { myTasks: uniqueCount(scopes.myTasks), assignedToMe: uniqueCount(scopes.assignedToMe) };
}

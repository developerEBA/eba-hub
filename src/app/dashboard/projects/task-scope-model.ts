export type ProjectTaskScopeRow = {
  task_id: string;
  record_type: string;
  assigned_by_user_id: string | null;
  is_assignee: boolean;
  is_assigner: boolean;
};

export type ProjectTaskSortRow = { title: string; due_date: string | null; status: string; created_at?: string | null };

export function sortProjectTasks<T extends ProjectTaskSortRow>(rows: T[], sortBy: "priority" | "due-date" | "recent" | "oldest" | "alphabetical", today: string) {
  return [...rows].sort((a, b) => {
    const priority = (task: ProjectTaskSortRow) => (task.due_date && task.due_date < today ? 4 : 0) + (task.status === "blocked" ? 3 : task.status === "in_progress" ? 2 : 0);
    if (sortBy === "priority") return priority(b) - priority(a) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);
    if (sortBy === "due-date") return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);
    if (sortBy === "recent" || sortBy === "oldest") {
      const aTime = a.created_at ? Date.parse(a.created_at) : Number.NaN;
      const bTime = b.created_at ? Date.parse(b.created_at) : Number.NaN;
      const aKnown = Number.isFinite(aTime);
      const bKnown = Number.isFinite(bTime);
      if (!aKnown && !bKnown) return 0;
      if (!aKnown) return 1;
      if (!bKnown) return -1;
      const delta = aTime - bTime;
      return sortBy === "recent" ? -delta : delta;
    }
    return a.title.localeCompare(b.title);
  });
}

export function hasMissingProjectTaskCreationTime(rows: ProjectTaskSortRow[]) {
  return rows.some((row) => !row.created_at || !Number.isFinite(Date.parse(row.created_at)));
}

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

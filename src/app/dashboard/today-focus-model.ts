export type FocusTask = {
  task_id: string;
  record_type: "department_plan" | "employee_task";
  title: string;
  due_date: string | null;
  status: string;
  assigned_by_user_id: string | null;
  assigned_by_name: string | null;
  assigned_by_role: string | null;
  can_update?: boolean;
};
export type FocusMeeting = { id: string; title: string; starts_at: string; ends_at: string; status: string };
export type TodayFocusEntry<M extends FocusMeeting = FocusMeeting> = { kind: "meeting"; meeting: M } | { kind: "task"; task: FocusTask };

export function lagosToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const value = (name: string) => parts.find((part) => part.type === name)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

const open = (task: FocusTask) => task.status !== "completed";
const key = (task: Pick<FocusTask, "record_type" | "task_id">) => `${task.record_type}:${task.task_id}`;

function sortFocus(a: FocusTask, b: FocusTask, today: string) {
  const aOverdue = Boolean(a.due_date && a.due_date < today);
  const bOverdue = Boolean(b.due_date && b.due_date < today);
  if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
  if (a.due_date !== b.due_date) {
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date.localeCompare(b.due_date);
  }
  return a.title.localeCompare(b.title);
}

function sortPriorityWork(a: FocusTask, b: FocusTask, today: string) {
  const aOverdue = Boolean(a.due_date && a.due_date < today);
  const bOverdue = Boolean(b.due_date && b.due_date < today);
  if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
  const urgency = (status: string) => status === "blocked" ? 2 : status === "in_progress" ? 1 : 0;
  if (urgency(a.status) !== urgency(b.status)) return urgency(b.status) - urgency(a.status);
  return sortFocus(a, b, today);
}

/** Combines the recipient's authorized task list with the separately scoped management-assignment RPC. */
export function priorityWorkTasks(assignedTasks: FocusTask[], managementTasks: FocusTask[], userId: string, today: string) {
  const tasks = new Map<string, FocusTask>();
  for (const task of managementTasks) {
    if (task.status !== "completed" && task.assigned_by_user_id !== userId
      && ["ceo", "admin", "hod"].includes(task.assigned_by_role ?? "")) {
      tasks.set(key(task), task);
    }
  }
  // The full scoped task-list response wins when both queries contain a task,
  // so completed state and current task metadata remain authoritative.
  for (const task of assignedTasks) tasks.set(key(task), task);
  return [...tasks.values()].sort((a, b) => {
    if (a.status === "completed" && b.status !== "completed") return 1;
    if (b.status === "completed" && a.status !== "completed") return -1;
    return sortPriorityWork(a, b, today);
  });
}

export function employeeNeedsAttention(tasks: FocusTask[], userId: string, today: string) {
  return tasks
    .filter((task) => open(task)
      && task.assigned_by_user_id !== null
      && task.assigned_by_user_id !== userId
      && ["ceo", "admin", "hod"].includes(task.assigned_by_role ?? ""))
    .sort((a, b) => sortFocus(a, b, today));
}

export function tasksForTodayFocus(tasks: FocusTask[], selected: readonly string[], today: string) {
  const selectedKeys = new Set(selected);
  return [...new Map(tasks
    .filter((task) => open(task) && ((task.due_date !== null && task.due_date <= today) || selectedKeys.has(key(task))))
    .map((task) => [key(task), task])).values()]
    .sort((a, b) => sortFocus(a, b, today));
}

export function todayFocusAssignedTasks<T extends FocusTask & { is_assignee?: boolean; assignee_user_id?: string | null }>(tasks: T[], userId?: string) {
  const assigned = tasks.filter((task) => userId
    ? task.assignee_user_id === userId
    : task.is_assignee === true);
  return [...new Map(assigned
    .map((task) => [key(task), task])).values()];
}

export function prioritizeTodayEntries<M extends FocusMeeting>(meetings: M[], tasks: FocusTask[], now: Date, today: string): TodayFocusEntry<M>[] {
  const time = now.getTime();
  const ranked = [
    ...meetings.filter((meeting) => meeting.status === "scheduled" && Date.parse(meeting.ends_at) > time).map((meeting) => {
      const starts = Date.parse(meeting.starts_at);
      const priority = starts <= time ? 4 : starts <= time + 30 * 60_000 ? 3 : 0;
      return { entry: { kind: "meeting" as const, meeting }, priority, at: starts };
    }),
    ...tasks.filter((task) => task.status !== "completed").map((task) => ({
      entry: { kind: "task" as const, task },
      priority: task.due_date && task.due_date < today ? 2 : task.due_date === today ? 1 : 0,
      at: task.due_date ? Date.parse(`${task.due_date}T12:00:00Z`) : Number.MAX_SAFE_INTEGER,
    })),
  ];
  return ranked.sort((a, b) => b.priority - a.priority || a.at - b.at).slice(0, 2).map(({ entry }) => entry);
}

export function taskSetProgress(tasks: FocusTask[], selected: readonly string[], today: string) {
  const selectedKeys = new Set(selected);
  const taskSet = tasks.filter((task) => task.due_date === today
    || (task.status !== "completed" && Boolean(task.due_date && task.due_date < today))
    || selectedKeys.has(key(task)));
  return { completed: taskSet.filter((task) => task.status === "completed").length, total: taskSet.length };
}

export function additionalFocusCandidates(tasks: FocusTask[], selected: readonly string[], today: string) {
  const selectedKeys = new Set(selected);
  return tasks
    .filter((task) => open(task) && (!task.due_date || task.due_date > today) && !selectedKeys.has(key(task)))
    .sort((a, b) => sortFocus(a, b, today));
}

export function focusTaskKey(task: Pick<FocusTask, "record_type" | "task_id">) {
  return key(task);
}

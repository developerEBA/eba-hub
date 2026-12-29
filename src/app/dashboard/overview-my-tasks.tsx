import Link from "next/link";
import { taskStatusLabel } from "./task-status";
import { focusTaskKey, type FocusTask } from "./today-focus-model";

function priorityLabel(task: FocusTask, today: string) {
  if (task.status === "blocked") return "Blocked";
  if (task.due_date && task.due_date < today) return "Overdue";
  if (task.due_date === today) return "Due today";
  return taskStatusLabel(task.status);
}

export function OverviewPriorityWork({
  userId,
  tasks,
  error,
  attributionUnavailable = false,
  showProgressCount = true,
  today,
}: {
  userId: string;
  tasks: FocusTask[];
  error: boolean;
  attributionUnavailable?: boolean;
  showProgressCount?: boolean;
  today: string;
}) {
  const completed = tasks.filter((task) => task.status === "completed").length;
  const total = tasks.length;
  const active = tasks.filter((task) => task.status !== "completed");
  const percentage = total ? Math.round(completed / total * 100) : 0;

  return <section className="eba-overview__card overview-priority-work" id="overview-priority-work" data-tour-target="tasks" aria-labelledby="overview-priority-work-title">
    <header>
      <h2 id="overview-priority-work-title">Priority Work</h2>
      <Link href="/dashboard/projects?tab=assigned-to-me">View tasks</Link>
    </header>
    {error ? <p role="status">Your assigned tasks could not be loaded.</p> : <>
      {showProgressCount && <div className="overview-my-tasks__progress-copy" aria-live="polite">{completed} of {total} tasks completed</div>}
      <div className="overview-my-tasks__progress" role="progressbar" aria-label={`Priority work completed: ${completed} of ${total}`} aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={completed}>
        <span style={{ width: `${percentage}%` }} />
      </div>
      {attributionUnavailable && <p className="overview-priority-work__notice" role="status">Some assignment details are temporarily unavailable.</p>}
      {!active.length ? <p>No unfinished tasks assigned to you.</p> : <ul className="overview-my-tasks__list">
        {active.slice(0, 4).map((task) => <li key={focusTaskKey(task)}>
          <div className="overview-priority-work__task-copy">
            <Link href={`/dashboard/projects?tab=${task.assigned_by_user_id === userId ? "my-tasks" : "assigned-to-me"}#task-${encodeURIComponent(task.task_id)}`}>{task.title}</Link>
            {task.assigned_by_user_id && task.assigned_by_user_id !== userId && task.assigned_by_name && <small>Assigned by {task.assigned_by_name}</small>}
          </div>
          <span className="overview-my-tasks__status" data-status={task.status}>{priorityLabel(task, today)}</span>
        </li>)}
      </ul>}
    </>}
  </section>;
}

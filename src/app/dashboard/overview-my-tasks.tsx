"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { taskStatusLabel } from "./task-status";
import { focusTaskKey, lagosToday, taskSetProgress, type FocusTask } from "./today-focus-model";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("eba-today-focus-storage", onChange);
  return () => { window.removeEventListener("storage", onChange); window.removeEventListener("eba-today-focus-storage", onChange); };
}

export function OverviewMyTasks({ userId, tasks, error }: { userId: string; tasks: FocusTask[]; error: boolean }) {
  const today = lagosToday();
  const storageKey = `eba-today-focus:v1:${userId}`;
  const snapshot = useSyncExternalStore(subscribe, () => {
    try { return window.localStorage.getItem(storageKey) ?? ""; } catch { return ""; }
  }, () => "");
  const selected = useMemo(() => {
    try {
      const value = JSON.parse(snapshot) as { date?: string; tasks?: unknown };
      if (value.date !== today || !Array.isArray(value.tasks)) return [] as string[];
      const allKeys = new Set(tasks.map(focusTaskKey));
      return value.tasks.filter((task): task is string => typeof task === "string" && allKeys.has(task));
    } catch { return [] as string[]; }
  }, [snapshot, tasks, today]);
  const { completed, total } = useMemo(() => taskSetProgress(tasks, selected, today), [selected, tasks, today]);
  const active = useMemo(() => tasks.filter((task) => task.status !== "completed")
    .sort((a, b) => {
      const aOverdue = Boolean(a.due_date && a.due_date < today);
      const bOverdue = Boolean(b.due_date && b.due_date < today);
      if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
      if (a.due_date !== b.due_date) {
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date.localeCompare(b.due_date);
      }
      return a.title.localeCompare(b.title);
    }), [tasks, today]);
  const percentage = total ? Math.round(completed / total * 100) : 0;

  return <section className="eba-overview__card overview-my-tasks" id="overview-my-tasks" aria-labelledby="overview-my-tasks-title">
    <header>
      <h2 id="overview-my-tasks-title">My Tasks</h2>
      <Link href="/dashboard/projects?tab=my-tasks">View all tasks</Link>
    </header>
    {error ? <p role="status">Your task list could not be loaded.</p> : <>
      <div className="overview-my-tasks__progress-copy" aria-live="polite">{completed} of {total} tasks completed</div>
      <div className="overview-my-tasks__progress" role="progressbar" aria-label={`${completed} of ${total} tasks completed`} aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={completed}>
        <span style={{ width: `${percentage}%` }} />
      </div>
      {!active.length ? <p>No unfinished tasks assigned to you.</p> : <ul className="overview-my-tasks__list">
        {active.slice(0, 3).map((task) => <li key={focusTaskKey(task)}>
          <Link href="/dashboard/projects?tab=my-tasks">{task.title}</Link>
          <span className="overview-my-tasks__status" data-status={task.status}>{taskStatusLabel(task.status)}</span>
        </li>)}
      </ul>}
    </>}
  </section>;
}

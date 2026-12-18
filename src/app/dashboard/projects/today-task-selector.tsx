"use client";

import { useMemo, useSyncExternalStore } from "react";
import { focusTaskKey, lagosToday } from "../today-focus-model";

type SelectableTask = { task_id: string; record_type: "department_plan" | "employee_task"; title: string; due_date: string | null; status: string };
const eventName = "eba-today-focus-storage";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(eventName, onChange);
  return () => { window.removeEventListener("storage", onChange); window.removeEventListener(eventName, onChange); };
}

export function TodayTaskSelector({ userId, tasks }: { userId: string; tasks: SelectableTask[] }) {
  const today = lagosToday();
  const storageKey = `eba-today-focus:v1:${userId}`;
  const snapshot = useSyncExternalStore(subscribe, () => {
    try { return window.localStorage.getItem(storageKey) ?? ""; } catch { return ""; }
  }, () => "");
  const selected = useMemo(() => {
    try {
      const value = JSON.parse(snapshot) as { date?: string; tasks?: unknown };
      if (value.date !== today || !Array.isArray(value.tasks)) return [] as string[];
      const keys = new Set(tasks.map(focusTaskKey));
      return value.tasks.filter((key): key is string => typeof key === "string" && keys.has(key));
    } catch { return [] as string[]; }
  }, [snapshot, tasks, today]);
  const candidates = tasks.filter((task) => task.status !== "completed" && (!task.due_date || task.due_date > today));

  function setSelected(task: SelectableTask, include: boolean) {
    const key = focusTaskKey(task);
    const next = include ? [...new Set([...selected, key])] : selected.filter((item) => item !== key);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ date: today, tasks: next }));
      window.dispatchEvent(new Event(eventName));
    } catch { /* Optional per-device focus selection. */ }
  }

  if (!candidates.length) return null;
  return <details className="eba-project-today-selector">
    <summary>Choose extra tasks for Today’s Focus</summary>
    <p>Only your tasks can be selected. Due dates do not change.</p>
    <ul>{candidates.map((task) => <li key={focusTaskKey(task)}>
      <label><input type="checkbox" checked={selected.includes(focusTaskKey(task))} onChange={(event) => setSelected(task, event.currentTarget.checked)} />{task.title}</label>
    </li>)}</ul>
  </details>;
}

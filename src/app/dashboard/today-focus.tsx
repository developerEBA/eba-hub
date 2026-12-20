"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { announceTodayFocusTaskChange, subscribeTodayFocusTaskChanges } from "./today-focus-refresh";
import { meetPresentation } from "./calendar/meet-model";
import type { Meeting } from "./calendar/model";
import {
  focusTaskKey, lagosToday, prioritizeTodayEntries, tasksForTodayFocus,
  type FocusTask,
} from "./today-focus-model";

const clock = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit", hour12: true });
const dateLabel = (date: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00Z`));
const focusStorageEvent = "eba-today-focus-storage";
function subscribeFocusStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(focusStorageEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(focusStorageEvent, onChange);
  };
}

export function TodayFocus({
  userId, tasks, taskError, meetings: initialMeetings, meetingsReady,
}: {
  userId: string;
  tasks: FocusTask[];
  taskError: boolean;
  meetings: Meeting[];
  meetingsReady: boolean;
}) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [meetings, setMeetings] = useState(initialMeetings);
  const [meetingError, setMeetingError] = useState(!meetingsReady);
  const [pendingTasks, setPendingTasks] = useState<Set<string>>(() => new Set());
  const [taskErrors, setTaskErrors] = useState<Record<string, string>>({});
  const today = lagosToday(new Date(now));
  const storageKey = `eba-today-focus:v1:${userId}`;
  const savedSelection = useSyncExternalStore(subscribeFocusStorage, () => {
    try { return window.localStorage.getItem(storageKey) ?? ""; } catch { return ""; }
  }, () => "");
  const storedSelection = useMemo(() => {
    try {
      const saved = JSON.parse(savedSelection) as { date?: string; tasks?: unknown };
      if (saved.date !== today || !Array.isArray(saved.tasks)) return [] as string[];
      const valid = new Set(tasks.map(focusTaskKey));
      return saved.tasks.filter((value): value is string => typeof value === "string" && valid.has(value));
    } catch { return [] as string[]; }
  }, [savedSelection, tasks, today]);
  const visibleTasks = useMemo(() => tasksForTodayFocus(tasks, storedSelection, today), [tasks, storedSelection, today]);
  const stillToday = useMemo(() => meetings.filter((meeting) => meeting.status === "scheduled"
    && Date.parse(meeting.ends_at) > now), [meetings, now]);
  const entries = useMemo(() => prioritizeTodayEntries(stillToday, visibleTasks, new Date(now), today), [stillToday, visibleTasks, now, today]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => subscribeTodayFocusTaskChanges(userId, () => router.refresh()), [router, userId]);

  useEffect(() => {
    if (!meetingsReady) return;
    let active = true;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/dashboard/focus/meetings", { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.meetings)) throw new Error("Calendar unavailable");
        if (active) { setMeetings(result.meetings as Meeting[]); setMeetingError(false); }
      } catch {
        if (active && !controller.signal.aborted) setMeetingError(true);
      }
    };
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 60_000);
    const resume = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [meetingsReady]);

  const completeTask = async (task: FocusTask) => {
    const key = focusTaskKey(task);
    setPendingTasks((current) => new Set(current).add(key));
    setTaskErrors((current) => { const next = { ...current }; delete next[key]; return next; });
    try {
      const response = await fetch("/dashboard/projects/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_status", taskId: task.task_id, recordType: task.record_type, status: "completed" }),
      });
      const result = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Task completion could not be saved. Retry shortly.");
      announceTodayFocusTaskChange(userId);
    } catch (error) {
      setTaskErrors((current) => ({ ...current, [key]: error instanceof Error ? error.message : "Task completion could not be saved. Retry shortly." }));
    } finally {
      setPendingTasks((current) => { const next = new Set(current); next.delete(key); return next; });
    }
  };

  return <section className="eba-overview__focus eba-today-focus" aria-labelledby="todays-focus">
    <header className="eba-today-focus__header"><div><h2 id="todays-focus">Today’s Focus</h2><p>{dateLabel(today)} · Africa/Lagos</p></div><Link href="#overview-priority-work">View today’s work</Link></header>
    {entries.length ? <ul className="eba-today-focus__entries">{entries.map((entry) => entry.kind === "meeting" ? (() => {
      const meeting = entry.meeting;
      const join = meetPresentation(meeting, now);
      return <li className="eba-today-focus__entry eba-today-focus__entry--meeting" key={`meeting:${meeting.id}`}>
        <div className="eba-today-focus__entry-copy"><Link href={`/dashboard/calendar?meeting=${meeting.id}`} prefetch={false}>{meeting.title}</Link><span>{clock.format(new Date(meeting.starts_at))}–{clock.format(new Date(meeting.ends_at))} WAT</span></div>
        {join.url ? <a className="eba-today-focus__join" href={`/dashboard/calendar/api/${meeting.id}/join`} target="_blank" rel="noopener noreferrer">Join</a> : <Link className="eba-today-focus__join" title={join.label} href={`/dashboard/calendar?meeting=${meeting.id}`} prefetch={false}>Details</Link>}
      </li>;
    })() : <li className="eba-today-focus__entry" key={`task:${focusTaskKey(entry.task)}`}>
      {entry.task.can_update === true
        ? <input className="eba-today-focus__checkbox" type="checkbox" checked={false} disabled={pendingTasks.has(focusTaskKey(entry.task))} aria-label={`Mark ${entry.task.title} complete`} onChange={() => void completeTask(entry.task)} />
        : <span className="eba-today-focus__readonly" aria-label="Read only" title="Read only">Read only</span>}
      <div className="eba-today-focus__entry-copy"><Link href={`/dashboard/projects?tab=${entry.task.assigned_by_user_id === userId ? "my-tasks" : "assigned-to-me"}#task-${entry.task.task_id}`}>{entry.task.title}</Link>{taskErrors[focusTaskKey(entry.task)] && <span className="eba-today-focus__task-error" role="status">{taskErrors[focusTaskKey(entry.task)]}</span>}</div>
    </li>)}</ul> : <p className="eba-today-focus__empty" role={taskError ? "status" : undefined}>{taskError ? "Today’s task list is unavailable right now." : "No urgent tasks or ongoing or imminent meetings."}</p>}
    {meetingError && !taskError && <p className="eba-today-focus__error" role="status">Today’s meetings are unavailable right now.</p>}
  </section>;
}

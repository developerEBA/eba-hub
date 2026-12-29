"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { announceTodayFocusTaskChange, subscribeTodayFocusTaskChanges } from "./today-focus-refresh";
import { createResumeRefresh } from "./resume-refresh";
import { meetPresentation } from "./calendar/meet-model";
import type { Meeting } from "./calendar/model";
import {
  focusTaskKey, lagosToday, prioritizeTodayEntries, tasksForTodayFocus,
  type FocusTask,
} from "./today-focus-model";

const clock = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit", hour12: true });
const dateLabel = (date: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00Z`));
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
  useEffect(()=>{setMeetings(initialMeetings);setMeetingError(!meetingsReady);},[initialMeetings,meetingsReady]);
  const [pendingTasks, setPendingTasks] = useState<Set<string>>(() => new Set());
  const [completedTasks, setCompletedTasks] = useState<Set<string>>(() => new Set());
  const [completionReceipts, setCompletionReceipts] = useState<FocusTask[]>([]);
  const [taskErrors, setTaskErrors] = useState<Record<string, string>>({});
  const today = lagosToday(new Date(now));
  const visibleTasks = useMemo(() => [
    ...completionReceipts,
    ...tasksForTodayFocus(tasks, today).filter((task) => !completedTasks.has(focusTaskKey(task))
      && !completionReceipts.some((receipt) => focusTaskKey(receipt) === focusTaskKey(task))),
  ].slice(0, 2), [tasks, today, completedTasks, completionReceipts]);
  const stillToday = useMemo(() => meetings.filter((meeting) => meeting.status === "scheduled"
    && Date.parse(meeting.ends_at) > now), [meetings, now]);
  const entries = useMemo(() => prioritizeTodayEntries(stillToday, [], new Date(now), today), [stillToday, now, today]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { setCompletedTasks(new Set()); setCompletionReceipts([]); }, [userId]);
  // Keep a successful save hidden from stale server snapshots. Once the
  // server confirms completion (or the row disappears), it owns the status.
  useEffect(() => setCompletedTasks((current) => new Set([...current].filter((key) =>
    tasks.some((task) => focusTaskKey(task) === key && task.status !== "completed")))), [tasks]);
  useEffect(() => {
    if (!completionReceipts.length) return;
    const timer = window.setTimeout(() => setCompletionReceipts([]), 1800);
    return () => window.clearTimeout(timer);
  }, [completionReceipts]);

  useEffect(() => {
    const refresh = createResumeRefresh({run:()=>router.refresh(),visible:()=>!document.hidden,online:()=>navigator.onLine!==false});
    const unsubscribe=subscribeTodayFocusTaskChanges(userId,()=>refresh.queue(true));
    const timer=window.setInterval(()=>refresh.queue(),60_000);
    const resume=()=>{if(document.hidden){refresh.pause();return;}setNow(Date.now());refresh.queue();};
    window.addEventListener("focus",resume);window.addEventListener("online",resume);
    document.addEventListener("visibilitychange",resume);
    return ()=>{refresh.stop();unsubscribe();window.clearInterval(timer);window.removeEventListener("focus",resume);window.removeEventListener("online",resume);document.removeEventListener("visibilitychange",resume);};
  },[router,userId]);

  useEffect(() => {
    if (!meetingsReady) return;
    let active=true,inFlight=false;
    const controller=new AbortController();
    async function load(){
      if(inFlight||document.hidden||navigator.onLine===false)return;
      inFlight=true;
      try{
        const response=await fetch("/dashboard/focus/meetings",{cache:"no-store",signal:controller.signal});
        const result=await response.json();
        if(!response.ok||!Array.isArray(result.meetings))throw Error("Calendar unavailable");
        if(active){setMeetings(result.meetings as Meeting[]);setMeetingError(false);}
      }catch{if(active&&!controller.signal.aborted)setMeetingError(true);}
      finally{inFlight=false;}
    }
    // The server already provided the first meeting snapshot. A foreground
    // switch while it is still fresh does not download the same list again.
    const refresh=createResumeRefresh({run:()=>void load(),visible:()=>!document.hidden,online:()=>navigator.onLine!==false});
    const timer=window.setInterval(()=>refresh.queue(),60_000);
    const resume=()=>{if(document.hidden)refresh.pause();else refresh.queue();};
    window.addEventListener("focus",resume);window.addEventListener("online",resume);
    document.addEventListener("visibilitychange",resume);
    return ()=>{active=false;controller.abort();refresh.stop();window.clearInterval(timer);window.removeEventListener("focus",resume);window.removeEventListener("online",resume);document.removeEventListener("visibilitychange",resume);};
  },[meetingsReady]);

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
      const result = await response.json().catch(() => null) as { error?: unknown; status?: unknown } | null;
      if (!response.ok || result?.status !== "completed") throw new Error(typeof result?.error === "string" ? result.error : "Task completion could not be saved. Retry shortly.");
      setCompletedTasks((current) => new Set(current).add(key));
      setCompletionReceipts((current) => [...current.filter((receipt) => focusTaskKey(receipt) !== key), { ...task, status: "completed" }]);
      announceTodayFocusTaskChange(userId);
    } catch (error) {
      setTaskErrors((current) => ({ ...current, [key]: error instanceof Error ? error.message : "Task completion could not be saved. Retry shortly." }));
    } finally {
      setPendingTasks((current) => { const next = new Set(current); next.delete(key); return next; });
    }
  };

  return <section className="eba-overview__focus eba-today-focus" aria-labelledby="todays-focus" data-tour-target="focus">
    <header className="eba-today-focus__header"><div><h2 id="todays-focus">Today’s Focus</h2><p>{dateLabel(today)} · Africa/Lagos</p></div><Link href="#overview-priority-work">View today’s work</Link></header>
    {entries.length || visibleTasks.length ? <ul className="eba-today-focus__entries">{entries.map((entry) => {
      if (entry.kind !== "meeting") return null;
      const meeting = entry.meeting;
      const join = meetPresentation(meeting, now);
      return <li className="eba-today-focus__entry eba-today-focus__entry--meeting" key={`meeting:${meeting.id}`}>
        <div className="eba-today-focus__entry-copy"><Link href={`/dashboard/calendar?meeting=${meeting.id}`} prefetch={false}>{meeting.title}</Link><span>{clock.format(new Date(meeting.starts_at))}–{clock.format(new Date(meeting.ends_at))} WAT</span></div>
        {join.url ? <a className="eba-today-focus__join" href={`/dashboard/calendar/api/${meeting.id}/join`} target="_blank" rel="noopener noreferrer">Join</a> : <Link className="eba-today-focus__join" title={join.label} href={`/dashboard/calendar?meeting=${meeting.id}`} prefetch={false}>Details</Link>}
      </li>;
    })}{visibleTasks.map((task) => <li className="eba-today-focus__entry" data-completed={task.status === "completed"} key={`task:${focusTaskKey(task)}`}>
      {task.can_update === true
        ? <label className="eba-today-focus__check-target"><input className="eba-today-focus__checkbox" type="checkbox" checked={task.status === "completed"} disabled={task.status === "completed" || pendingTasks.has(focusTaskKey(task))} aria-label={task.status === "completed" ? `${task.title} completed` : `Mark ${task.title} complete`} onChange={() => void completeTask(task)} /></label>
        : <span className="eba-today-focus__readonly" aria-label="Read only" title="Read only">Read only</span>}
      <div className="eba-today-focus__entry-copy"><Link href={`/dashboard/projects?tab=${task.assigned_by_user_id === userId ? "my-tasks" : "assigned-to-me"}#task-${task.task_id}`}>{task.title}</Link>{task.status === "completed" ? <span className="eba-today-focus__task-success" role="status">Completed ✓</span> : pendingTasks.has(focusTaskKey(task)) ? <span role="status">Saving…</span> : taskErrors[focusTaskKey(task)] && <span className="eba-today-focus__task-error" role="status">{taskErrors[focusTaskKey(task)]}</span>}</div>
    </li>)}</ul> : null}
    {!taskError && !visibleTasks.length && <p className="eba-today-focus__empty">All caught up.</p>}
    {taskError && <p className="eba-today-focus__empty" role="status">Today’s task list is unavailable right now.</p>}
    {meetingError && !taskError && <p className="eba-today-focus__error" role="status">Today’s meetings are unavailable right now.</p>}
  </section>;
}

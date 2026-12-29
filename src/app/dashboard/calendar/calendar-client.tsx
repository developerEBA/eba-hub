"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addDays,
  lagosDate,
  lagosToISO,
  meetingDate,
  meetingTime,
  viewRange,
  type Directory,
  type Meeting,
} from "./model";
import { MeetingDialog } from "./meeting-dialog";
import { MeetStatus } from "./meet-status";
import { useMeetingClock } from "./use-meeting-clock";
import { PersonalCalendarEntries } from "./personal-entries";

type CalendarData = {
  meetings: Meeting[];
  ready: boolean;
  error: string | null;
  truncated: boolean;
};
type PrivateEntry = { id: string; title: string; starts_at: string; ends_at: string };
export function CalendarClient({
  userId,
  initial,
  directory,
  initialMeetingId,
  initialDate,
  canEnd = false,
  canSchedule = true,
  canEditMeetings = true,
  role,
}: {
  userId: string;
  initial: CalendarData;
  directory: Directory;
  initialMeetingId?: string;
  initialDate?: string;
  canEnd?: boolean;
  canSchedule?: boolean;
  canEditMeetings?: boolean;
  role: "CEO" | "Admin" | "HOD" | "Employee";
}) {
  const now = useMeetingClock();
  const router = useRouter();
  const [rangeMode, setRangeMode] = useState<"month" | "week" | "upcoming">("month"),
    [displayMode, setDisplayMode] = useState<"month" | "week" | "agenda">("month"),
    [selectedDate, setSelectedDate] = useState(() => initialDate ?? lagosDate()),
    [data, setData] = useState(initial),
    [privateEntries, setPrivateEntries] = useState<PrivateEntry[]>([]),
    [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<Meeting | "create" | null>(null),
    [notice, setNotice] = useState(""),
    [opening, setOpening] = useState<string | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  const [savedMeetingId, setSavedMeetingId] = useState<string | null>(null);
  useEffect(() => {
    let active = true,
      busy = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const apiView = rangeMode === "upcoming" ? "upcoming" : rangeMode;
        const response = await fetch(`/dashboard/calendar/api?view=${apiView}&date=${selectedDate}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const next = await response.json();
        if (!active) return;
        if (response.ok || Array.isArray(next.meetings)) setData(next);
        else setNotice(next.error ?? "Calendar could not refresh.");
      } catch {
        if (active) setNotice("Calendar couldn’t refresh. Check your connection.");
      } finally {
        busy = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15000);
    const resume = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [rangeMode, selectedDate, refreshKey]);
  useEffect(() => {
    if (role !== "Employee" && role !== "HOD") return;
    let active = true;
    const loadPrivate = async () => {
      try {
        const response = await fetch("/dashboard/calendar/personal/api", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        if (active) setPrivateEntries(Array.isArray(result.entries) ? result.entries : []);
      } catch { return; }
    };
    void loadPrivate();
    return () => { active = false; };
  }, [role, refreshKey]);
  const openMeeting = useCallback(async (id: string) => {
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setOpening(id);
    setNotice("");
    try {
      const response = await fetch(`/dashboard/calendar/api/${id}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Meeting unavailable.");
      if (!controller.signal.aborted) setDialog(result);
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice(error instanceof Error ? error.message : "Meeting could not be opened.");
    } finally {
      if (!controller.signal.aborted) setOpening(null);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (initialMeetingId) void openMeeting(initialMeetingId);
    }, 0);
    return () => {
      clearTimeout(timer);
      detailRequest.current?.abort();
    };
  }, [initialMeetingId, openMeeting]);
  const detailId = dialog && typeof dialog !== "string" ? dialog.id : null;
  useEffect(() => {
    if (!detailId) return;
    let busy = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const response = await fetch(`/dashboard/calendar/api/${detailId}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const next = await response.json();
          if (!controller.signal.aborted)
            setDialog((current) =>
              current && typeof current !== "string" && current.id === detailId ? next : current,
            );
        } else if ([401, 403, 404].includes(response.status)) {
          setDialog(null);
          setNotice("Meeting access is no longer available.");
        }
      } catch {
        return;
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [detailId]);
  const today = lagosDate(new Date(now));
  const selected = new Date(selectedDate + "T12:00:00Z");
  const monthStart = new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth(), 1));
  const monthOffset = (monthStart.getUTCDay() + 6) % 7;
  const monthGridStart = addDays(monthStart.toISOString().slice(0, 10), -monthOffset);
  const days = displayMode === "month"
    ? Array.from({ length: 42 }, (_, index) => addDays(monthGridStart, index))
    : Array.from({ length: 7 }, (_, index) => addDays(viewRange("week", new Date(now), addDays(selectedDate, -((new Date(selectedDate + "T12:00:00Z").getUTCDay() + 6) % 7))).start, index));
  const canAdd = canSchedule && data.ready && directory.ready;
  const dateLabel = (day: string) => new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric",
  }).format(new Date(day + "T12:00:00+01:00"));
  const dayMeetings = (day: string) => data.meetings.filter((meeting) =>
    new Date(meeting.starts_at) < new Date(lagosToISO(addDays(day, 1) + "T00:00")) &&
    new Date(meeting.ends_at) > new Date(lagosToISO(day + "T00:00")),
  );
  const dayPrivate = (day: string) => privateEntries.filter((entry) =>
    new Date(entry.starts_at) < new Date(lagosToISO(addDays(day, 1) + "T00:00")) &&
    new Date(entry.ends_at) > new Date(lagosToISO(day + "T00:00")),
  );
  const agendaDays = rangeMode === "upcoming"
    ? [...new Set(data.meetings.map((meeting) => lagosDate(new Date(meeting.starts_at))))]
    : days;
  const entry = (meeting: Meeting) => (
    <div className="cal-meeting-wrap" key={meeting.id}>
      <button
        type="button"
        className="cal-meeting"
        data-meeting-id={meeting.id}
        onClick={() => void openMeeting(meeting.id)}
        disabled={opening === meeting.id}
        aria-label={`View ${meeting.title}, ${meetingDate(meeting.starts_at)} at ${meetingTime(meeting.starts_at)}`}
      >
        <span className="cal-meeting__time">
          {meetingTime(meeting.starts_at)}–{meetingTime(meeting.ends_at)}
        </span>
        <strong>{meeting.title}</strong>
      </button>
      <MeetStatus meeting={meeting} compact now={now} />
    </div>
  );
  return (
    <section className="eba-calendar" aria-labelledby="calendar-title">
      <header className="cal-heading">
        <h1 id="calendar-title">Calendar</h1>
        {canSchedule && <button type="button" className="cal-primary" disabled={!canAdd} onClick={() => {
          setNotice(""); setDialog("create");
        }}>＋ Add meeting</button>}
        {(role === "Employee" || role === "HOD") && <PersonalCalendarEntries role={role} selectedDate={selectedDate} />}
      </header>
      <div className="cal-toolbar" aria-label="Calendar controls">
        <div className="cal-toolbar__period">
          <button className="cal-arrow" type="button" aria-label="Previous month" title="Previous month" onClick={() => { const d = new Date(selectedDate + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); setSelectedDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0,10)); setRangeMode("month"); setDisplayMode("month"); }}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 5-5 5 5 5"/></svg></button>
          <label className="cal-month-picker">
            <span className="cal-month-picker__display" aria-hidden="true">
              <span>{new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(monthStart)}</span>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="13" height="12" rx="2"/><path d="M6.5 3v4M13.5 3v4M3.5 9h13"/></svg>
            </span>
            <input aria-label="Choose calendar month" type="month" value={selectedDate.slice(0,7)} onClick={(event) => {
              try { event.currentTarget.showPicker?.(); } catch { /* Keep native picker and keyboard fallback. */ }
            }} onChange={(event)=>{if(event.target.value)setSelectedDate(`${event.target.value}-01`);setRangeMode("month");setDisplayMode("month");}} />
          </label>
          <button className="cal-arrow" type="button" aria-label="Next month" title="Next month" onClick={() => { const d = new Date(selectedDate + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); setSelectedDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0,10)); setRangeMode("month"); setDisplayMode("month"); }}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m8 5 5 5-5 5"/></svg></button>
        </div>
        <div className="cal-toolbar__tools">
          <button className="cal-control cal-today" type="button" onClick={() => { setSelectedDate(today); setRangeMode("month"); setDisplayMode("month"); }}>Today</button>
          <label className="cal-view-menu">View<select aria-label="Calendar view" value={rangeMode === "upcoming" ? "upcoming" : displayMode} onChange={event=>{const value=event.target.value;if(value==="upcoming"){setRangeMode("upcoming");setDisplayMode("agenda");}else{setRangeMode(value==="week"?"week":"month");setDisplayMode(value as "month"|"week"|"agenda");}}}><option value="month">Month</option><option value="week">Week</option><option value="agenda">Agenda</option><option value="upcoming">Upcoming</option></select></label>
          <nav className="cal-layout-tabs" aria-label="Calendar layout">
            <button type="button" aria-pressed={displayMode === "month" && rangeMode !== "upcoming"} onClick={() => { setRangeMode("month"); setDisplayMode("month"); }}>Month</button>
            <button type="button" aria-pressed={displayMode === "week" && rangeMode === "week"} onClick={() => { setRangeMode("week"); setDisplayMode("week"); }}>Week</button>
            <button type="button" aria-pressed={displayMode === "agenda" && rangeMode !== "upcoming"} onClick={() => {setRangeMode("month");setDisplayMode("agenda");}}>Agenda</button>
            <button type="button" aria-pressed={rangeMode === "upcoming"} onClick={() => {setRangeMode("upcoming");setDisplayMode("agenda");}}>Upcoming</button>
          </nav>
          <button className="cal-refresh cal-refresh--icon" type="button" aria-label="Refresh calendar" title="Refresh calendar" onClick={() => {
            setRefreshKey((value) => value + 1); router.refresh();
          }}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M16 8a6.2 6.2 0 0 0-10.8-2L3.5 8M3.5 4.5V8H7M4 12a6.2 6.2 0 0 0 10.8 2l1.7-2M16.5 15.5V12H13"/></svg></button>
        </div>
      </div>
      {data.error ? <p className="cal-alert" role="alert">{data.error}</p>
        : !data.ready ? <p className="cal-loading" role="status">Loading calendar…</p>
        : !directory.ready ? <p className="cal-alert" role="status">Staff directory is temporarily unavailable.</p> : null}
      {notice && (
        <div className="cal-notice" role="status">
          {notice}
          {savedMeetingId && (
            <button
              type="button"
              className="cal-refresh"
              onClick={() => void openMeeting(savedMeetingId)}
            >
              View meeting status
            </button>
          )}
        </div>
      )}
      <div className="cal-week cal-month" data-active={displayMode === "month"}>
        {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(day => <div className="cal-weekday" key={day}><span className="cal-weekday-long">{day}</span><span className="cal-weekday-short">{day[0]}</span></div>)}
        {days.map((day) => day.slice(0, 7) !== selectedDate.slice(0, 7)
          ? <span key={day} className="cal-month-day cal-month-day--empty" aria-hidden="true" />
          : <button key={day} type="button" className="cal-month-day" data-today={day === today} data-selected={day === selectedDate} aria-label={meetingDate(day + "T12:00:00+01:00")} aria-pressed={day === selectedDate} onClick={() => setSelectedDate(day)}>
              <strong>{Number(day.slice(-2))}</strong><span className="cal-month-dots">{dayMeetings(day).slice(0,3).map(m => <i key={m.id} data-kind="company"/>)}{dayPrivate(day).slice(0,3).map(entry=><i key={entry.id} data-kind="private"/>)}</span>
            </button>)}
      </div>
      <section className="cal-selected-day" aria-live="polite"><header><h2>{new Intl.DateTimeFormat("en-GB", {timeZone:"Africa/Lagos",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(selectedDate+"T12:00:00+01:00"))}</h2></header>
        {dayMeetings(selectedDate).length || dayPrivate(selectedDate).length ? <div>{[
          ...dayMeetings(selectedDate).map(meeting=>({kind:"company" as const,at:meeting.starts_at,node:entry(meeting)})),
          ...dayPrivate(selectedDate).map(item=>({kind:"private" as const,at:item.starts_at,node:<article className="cal-private-event" key={item.id}><span className="cal-private-event__time">{meetingTime(item.starts_at)}–{meetingTime(item.ends_at)}</span><div><strong>{item.title}</strong><span className="cal-event-badge cal-event-badge--private">🔒 Private entry</span></div></article>})),
        ].sort((a,b)=>a.at.localeCompare(b.at)).map(item=>item.node)}</div> : <p className="cal-empty-inline">No events scheduled for this day.</p>}
      </section>
      <div className="cal-agenda" data-active={displayMode === "agenda" || rangeMode === "upcoming"}>
        {agendaDays.map((day) => <section className="cal-agenda__day" key={day} data-today={day === today}>
          <h2><span>{new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "long" }).format(new Date(day + "T12:00:00+01:00"))}</span>{dateLabel(day)}{day === today && <small>Today</small>}</h2>
          <div>{dayMeetings(day).map(entry)}</div>
        </section>)}
      </div>
      {dialog !== null && (
        <MeetingDialog
          key={typeof dialog === "string" ? "create" : dialog.id + ":" + dialog.version}
          meeting={typeof dialog === "string" ? null : dialog}
          userId={userId}
          canEnd={canEnd}
          canEdit={canEditMeetings}
          role={role}
          directory={directory}
          onClose={() => setDialog(null)}
          onReload={() => {
            setRefreshKey((value) => value + 1);
            if (typeof dialog !== "string") void openMeeting(dialog.id);
          }}
          onSaved={(message, id) => {
            setDialog(null);
            setNotice(message);
            setSavedMeetingId(id ?? null);
            setRefreshKey((value) => value + 1);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}

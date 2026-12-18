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
export function CalendarClient({
  userId,
  initial,
  directory,
  initialMeetingId,
  canEnd = false,
  canSchedule = true,
  canEditMeetings = true,
  role,
}: {
  userId: string;
  initial: CalendarData;
  directory: Directory;
  initialMeetingId?: string;
  canEnd?: boolean;
  canSchedule?: boolean;
  canEditMeetings?: boolean;
  role: "CEO" | "Admin" | "HOD" | "Employee";
}) {
  const now = useMeetingClock();
  const router = useRouter();
  const [rangeMode, setRangeMode] = useState<"week" | "upcoming">("week"),
    [displayMode, setDisplayMode] = useState<"week" | "agenda">("week"),
    [weekStart, setWeekStart] = useState(() => viewRange("week").start),
    [data, setData] = useState(initial),
    [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<Meeting | "create" | null>(null),
    [notice, setNotice] = useState(""),
    [opening, setOpening] = useState<string | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  const [savedMeetingId, setSavedMeetingId] = useState<string | null>(null);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 48rem)");
    const applyDefault = () => setDisplayMode(mobile.matches ? "agenda" : "week");
    applyDefault();
    mobile.addEventListener("change", applyDefault);
    return () => mobile.removeEventListener("change", applyDefault);
  }, []);
  useEffect(() => {
    let active = true,
      busy = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const apiView = rangeMode === "upcoming" ? "upcoming" : "week";
        const response = await fetch(`/dashboard/calendar/api?view=${apiView}&date=${weekStart}`, {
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
  }, [rangeMode, weekStart, refreshKey]);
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
  const range = viewRange(rangeMode === "upcoming" ? "upcoming" : "week", new Date(now), weekStart),
    today = lagosDate(new Date(now));
  const days = Array.from({ length: 7 }, (_, index) => addDays(range.start, index));
  const canAdd = canSchedule && data.ready && directory.ready;
  const dateLabel = (day: string) => new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric",
  }).format(new Date(day + "T12:00:00+01:00"));
  const dayMeetings = (day: string) => data.meetings.filter((meeting) =>
    new Date(meeting.starts_at) < new Date(lagosToISO(addDays(day, 1) + "T00:00")) &&
    new Date(meeting.ends_at) > new Date(lagosToISO(day + "T00:00")),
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
      </header>
      <div className="cal-toolbar" aria-label="Calendar controls">
        <div className="cal-toolbar__period">
          <button className="cal-control" type="button" onClick={() => {
            setRangeMode("week"); setWeekStart(viewRange("week").start);
          }}>Today</button>
          <button className="cal-arrow" type="button" aria-label="Previous week" title="Previous week" onClick={() => {
            setRangeMode("week"); setWeekStart((day) => addDays(day, -7));
          }}>‹</button>
          <button className="cal-arrow" type="button" aria-label="Next week" title="Next week" onClick={() => {
            setRangeMode("week"); setWeekStart((day) => addDays(day, 7));
          }}>›</button>
          <strong className="cal-toolbar__range">{rangeMode === "upcoming" ? "Upcoming meetings" : `${dateLabel(range.start)} – ${dateLabel(addDays(range.start, 6))}`}</strong>
        </div>
        <div className="cal-toolbar__tools">
          <nav className="cal-layout-tabs" aria-label="Calendar layout">
            <button type="button" aria-pressed={displayMode === "week" && rangeMode === "week"} onClick={() => {
              setRangeMode("week"); setDisplayMode("week");
            }}>Week</button>
            <button type="button" aria-pressed={displayMode === "agenda"} onClick={() => setDisplayMode("agenda")}>Agenda</button>
          </nav>
          <button className="cal-upcoming-link" type="button" aria-pressed={rangeMode === "upcoming"} onClick={() => {
            setRangeMode("upcoming"); setDisplayMode("agenda");
          }}>Upcoming</button>
          <span className="cal-timezone">Lagos time</span>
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
      {data.ready && <p className="cal-count">{data.meetings.length} meeting{data.meetings.length === 1 ? "" : "s"}{data.truncated ? " · first 200 shown" : ""}</p>}
      {(role === "Employee" || role === "HOD") && <PersonalCalendarEntries role={role} />}
      {data.ready && !data.meetings.length && <p className="cal-empty-inline">No meetings in this period.</p>}
      <div className="cal-week" data-active={displayMode === "week" && rangeMode === "week"}>
        {days.map((day) => <section key={day} className="cal-day" data-today={day === today} aria-label={meetingDate(day + "T12:00:00+01:00")}>
          <header><span>{new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "short" }).format(new Date(day + "T12:00:00+01:00"))}</span><strong>{day.slice(-2)}</strong>{day === today && <small>Today</small>}</header>
          <div>{dayMeetings(day).map(entry)}</div>
        </section>)}
      </div>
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

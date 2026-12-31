"use client";
import { joinWindow } from "./join-window";
import { useMeetingClock } from "./use-meeting-clock";
import { useEffect, useState } from "react";
export function NotificationJoin({
  meeting,
}: {
  meeting: {
    id: string;
    starts_at: string;
    ends_at: string;
    status: "scheduled" | "cancelled";
    joining_closed_at?: string | null;
  };
}) {
  const [current, setCurrent] = useState(meeting),
    [denied, setDenied] = useState(false);
  useEffect(() => {
    let busy = false;
    const controller = new AbortController();
    const update = async () => {
      if (busy) return;
      busy = true;
      try {
        const response = await fetch(`/dashboard/calendar/api/${meeting.id}?view=join`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if ([401, 403, 404].includes(response.status)) {
          setDenied(true);
          return;
        }
        if (response.ok) {
          const data = await response.json();
          if (!controller.signal.aborted) {
            setCurrent(data);
            setDenied(false);
          }
        }
      } catch {
        return;
      } finally {
        busy = false;
      }
    };
    void update();
    const timer = setInterval(() => void update(), 15000);
    window.addEventListener("focus", update);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [meeting.id]);
  const now = useMeetingClock(),
    joining = joinWindow(current, now);
  return !denied && joining.state === "open" ? (
    <a
      className="eba-notification-row__join eba-notification-row__join-primary"
      href={`/dashboard/calendar/api/${meeting.id}/join`}
      target="_blank"
      rel="noopener noreferrer"
    >
      Join Meeting <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12 12 4M5 4h7v7"/></svg>
    </a>
  ) : (
    <span className="eba-notification-row__meeting-status" data-join-state={denied ? "unavailable" : joining.state}>
      {denied ? "Meeting unavailable" : joining.state === "waiting" ? "Opens at scheduled start" : joining.state === "cancelled" ? "Meeting cancelled" : joining.state === "expired" ? "Meeting ended" : "Joining closed"}
    </span>
  );
}

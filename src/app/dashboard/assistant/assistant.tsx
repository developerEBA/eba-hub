"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { approvalTypes as approvalLabels } from "../approvals/department-approval-types";
import { navigationForRole, type DashboardSection } from "../navigation";
import { tourSteps } from "./tour/model";
import { GuideTour, saveTour } from "./tour/tour";
import { assistantRobotImage } from "./robot-image"; // identical eba-assistant-robot-176.webp artwork

type Kind = "welcome" | "approvals" | "meetings" | "projects" | "requests" | "pages" | "help" | "guide";
type Approval = {
  id?: string;
  title: string;
  request_type: string;
  department: string;
  submitted_at: string;
};
type Meeting = { id: string; title: string; starts_at: string; ends_at: string };
type Project = { task_id: string; title: string; status: string; due_date: string | null };
type Request = { id: string; title: string; request_type: string; department: string; status: string; submitted_at: string };

const navigationHelp: Record<DashboardSection, string> = {
  overview: "Your dashboard overview and workspace summary.",
  projects: "Browse current project plans and their progress.",
  approvals: "Review pending requests and submissions. Decisions are made on that protected page.",
  connect: "Open the staff messaging workspace. Private chats are not read by this helper.",
  calendar:
    "View authorized meetings. Join controls appear only when their protected eligibility check allows them.",
  announcements:
    "Manage announcements and open recipient history. Drafts and author-only actions keep their access rules.",
  clients: "Browse the client workspace and its protected records.",
  insights: "See published awards and current recognition activity.",
  games: "Open the workspace games area.",
  "employee-requests": "Submit your own request and track its saved status and review feedback.",
  settings:
    "Manage workspace settings. Only an Admin can change staff access or manage the Google connection.",
};

const employeeNavigationHelp: Partial<Record<DashboardSection, string>> = {
  overview: "Review your personal workspace summary.",
  announcements: "Read published company and currently assigned department announcements, and review acknowledgement history.",
  projects: "View your assigned work, update permitted progress, and create personal tasks.",
  approvals: "Submit your own requests and review their saved decisions and private attachments.",
  connect: "Use EBA General, your assigned department rooms, and direct messages in rooms you participate in.",
  calendar: "View and join meetings where you are an explicit participant.",
  games: "Join open rooms or games you have been invited to. Game rules are checked on the server.",
  settings: "Manage your own profile and account details.",
};

function assistantBlocked(includeAssistant=false) {
  if(document.querySelector('.eba-dashboard[data-drawer-open="true"]:not([data-tour-sidebar-open="true"])'))return true;
  const selector= `dialog[open]${includeAssistant?"":":not([data-eba-assistant])"},[role="dialog"][aria-modal="true"]:not([data-eba-tour-dialog]),[data-announcement-block="true"]`;
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).some(node=>{
    const style=getComputedStyle(node);
    return !node.closest("[hidden]")&&style.display!=="none"&&style.visibility!=="hidden"&&style.visibility!=="collapse"&&node.getClientRects().length>0;
  });
}
export function EbaAssistant({ role, userId, section, employeeCalendarAvailable: providedCalendarAvailable = false, employeeCalendarAvailablePromise }: { role: "CEO" | "Admin" | "HOD" | "Employee"; userId?: string; section: DashboardSection; employeeCalendarAvailable?: boolean; employeeCalendarAvailablePromise?: Promise<boolean> }) {
  const [calendarResult,setCalendarResult]=useState<{source:Promise<boolean>;allowed:boolean}|null>(null);
  const employeeCalendarAvailable=providedCalendarAvailable||(calendarResult?.source===employeeCalendarAvailablePromise&&calendarResult?.allowed===true);
  useEffect(()=>{
    if(!employeeCalendarAvailablePromise)return;
    let active=true;
    void employeeCalendarAvailablePromise.then(allowed=>{if(active)setCalendarResult({source:employeeCalendarAvailablePromise,allowed});},()=>{if(active)setCalendarResult({source:employeeCalendarAvailablePromise,allowed:false});});
    return ()=>{active=false;};
  },[employeeCalendarAvailablePromise]);
  const router=useRouter();
  const [open, setOpen] = useState(false);
  const [tourActive,setTourActive]=useState(false);
  const [tourReturning,setTourReturning]=useState(false);
  const [tourSaveRetry,setTourSaveRetry]=useState<"completed"|"skipped"|null>(null);
  const [tourSaving,setTourSaving]=useState(false);
  const [tourPosition,setTourPosition]=useState<{x:number;y:number}|null>(null);
  const overviewSteps=useMemo(()=>tourSteps(role),[role]);
  const steps=useMemo(()=>tourSteps(role,navigationForRole(role,employeeCalendarAvailable)),[role,employeeCalendarAvailable]);
  const initiated=useRef(false);
  const tourKey=userId?`eba-guide-claimed-v1:${userId}`:null;
  const moveRobot=useCallback((point:{x:number;y:number})=>setTourPosition(previous=>previous?.x===point.x&&previous?.y===point.y?previous:point),[]);
  const rememberClaim=useCallback(()=>{try{if(tourKey)localStorage.setItem(tourKey,"1");}catch{/* The account record is authoritative. */}},[tourKey]);
  useEffect(()=>{
    if(!userId||section!=="overview"||!tourKey)return;
    let stopped=false,busy=false,timer:number|undefined;
    const attempt=()=>{
      if(stopped||busy)return;
      const replay=new URL(window.location.href).searchParams.get("tour")==="replay";
      if(initiated.current&&!replay)return;
      if(assistantBlocked(true))return;
      if(!overviewSteps.every(step=>document.querySelector(step.target)))return;
      const url=new URL(window.location.href);
      if(replay){
        url.searchParams.delete("tour");window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash);
        initiated.current=true;setTourActive(true);observer?.disconnect();return;
      }
      try{if(localStorage.getItem(tourKey)==="1"){observer?.disconnect();return;}}catch{}
      busy=true;
      void saveTour("claim").then(result=>{
        if(stopped)return;
        if(typeof result.start!=="boolean")throw Error("Invalid response");
        rememberClaim();initiated.current=true;
        if(result.start)setTourActive(true);
        observer?.disconnect();
      }).catch(()=>{observer?.disconnect();/* Never block the dashboard if settings are unavailable. */});
    };
    const observer=new MutationObserver(()=>{if(timer!==undefined)clearTimeout(timer);timer=window.setTimeout(attempt,500);});
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["open","aria-modal","data-announcement-block","data-drawer-open"]});
    timer=window.setTimeout(attempt,850);
    return ()=>{stopped=true;observer?.disconnect();if(timer!==undefined)clearTimeout(timer);};
  },[section,userId,tourKey,overviewSteps,rememberClaim]);
  const [view, setView] = useState<Kind>("welcome");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [approvals, setApprovals] = useState<{ count: number | null; items: Approval[] } | null>(
    null,
  );
  const [meetings, setMeetings] = useState<{ items: Meeting[]; truncated: boolean } | null>(null);
  const [projects, setProjects] = useState<{ count: number; items: Project[] } | null>(null);
  const [requests, setRequests] = useState<{ count: number; items: Request[] } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const preferredPosition = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean; next?: { x: number; y: number }; frame?: number } | null>(null);
  const dragged = useRef(false);
  const positionKey = userId ? `eba-assistant-position:${userId}:v2` : null;

  const clampPosition = useCallback((x: number, y: number) => {
    const node = launcher.current;
    const width = node?.offsetWidth || (window.innerWidth<=704?56:104);
    const height = node?.offsetHeight || (window.innerWidth<=704?56:104);
    const viewport = window.visualViewport;
    const viewportWidth = Math.min(window.innerWidth, viewport?.width ?? window.innerWidth);
    const viewportHeight = Math.min(window.innerHeight, viewport?.height ?? window.innerHeight);
    const maxX = Math.max(0, viewportWidth - width - 4);
    const maxY = Math.max(0, viewportHeight - height - 4);
    const minY = Math.min(5, maxY);
    const safe = { x: Math.min(maxX, Math.max(0, x)), y: Math.min(maxY, Math.max(minY, y)) };
    const blockers = [
      ...(section === "connect"
        ? document.querySelectorAll<HTMLElement>("[data-section=connect] .eba-connect__compose-box")
        : []),
      ...document.querySelectorAll<HTMLElement>(".eba-install"),
    ].filter((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    }).map((element) => element.getBoundingClientRect());
    if (!blockers.length) return safe;
    const gap = 8;
    const overlaps = (point: { x: number; y: number }, rect: DOMRect) =>
      point.x < rect.right + gap && point.x + width > rect.left - gap &&
      point.y < rect.bottom + gap && point.y + height > rect.top - gap;
    if (!blockers.some((rect) => overlaps(safe, rect))) return safe;
    const clamp = (point: { x: number; y: number }) => ({
      x: Math.min(maxX, Math.max(0, point.x)),
      y: Math.min(maxY, Math.max(minY, point.y)),
    });
    const candidates = blockers.flatMap((rect) => [
      clamp({ x: safe.x, y: rect.top - height - gap }),
      clamp({ x: rect.left - width - gap, y: safe.y }),
      clamp({ x: rect.right + gap, y: safe.y }),
      clamp({ x: safe.x, y: rect.bottom + gap }),
    ]);
    const overlapCount = (point: { x: number; y: number }) => blockers.filter((rect) => overlaps(point, rect)).length;
    return candidates.sort((a, b) =>
      overlapCount(a) - overlapCount(b) ||
      Math.hypot(a.x - safe.x, a.y - safe.y) - Math.hypot(b.x - safe.x, b.y - safe.y),
    )[0] ?? safe;
  }, [section]);
  const savePosition = useCallback((next: { x: number; y: number }) => {
    const safe = clampPosition(next.x, next.y);
    preferredPosition.current = safe;
    setPosition(safe);
    if (positionKey) {
      try { localStorage.setItem(positionKey, JSON.stringify(safe)); } catch { /* Storage may be disabled. */ }
    }
  }, [clampPosition, positionKey]);
  const defaultPosition = useCallback(() => {
    const node = launcher.current, viewport=window.visualViewport;
    const phone=window.innerWidth<=704, margin=phone?10:18;
    const width=node?.offsetWidth||(phone?56:104),height=node?.offsetHeight||(phone?56:104);
    return {
      x:Math.max(0,Math.min(window.innerWidth,viewport?.width??window.innerWidth)-width-margin),
      y:Math.max(0,Math.min(window.innerHeight,viewport?.height??window.innerHeight)-height-margin),
    };
  },[]);
  const resetPosition = useCallback(() => {
    preferredPosition.current = null;
    const preferred=defaultPosition();
    setPosition(clampPosition(preferred.x,preferred.y));
    if(positionKey){try { localStorage.removeItem(positionKey); } catch { /* Storage may be disabled. */ }}
  },[clampPosition,defaultPosition,positionKey]);

  useEffect(() => {
    const node = launcher.current;
    if (!node) return;
    let stored: { x: number; y: number } | null = null;
    try {
      const raw = positionKey ? localStorage.getItem(positionKey) : null;
      if (raw) {
        const value: unknown = JSON.parse(raw);
        if (typeof value === "object" && value !== null && "x" in value && "y" in value && typeof value.x === "number" && Number.isFinite(value.x) && typeof value.y === "number" && Number.isFinite(value.y)) stored = { x: value.x, y: value.y };
      }
    } catch { /* Start at the CSS default if storage is unavailable. */ }
    preferredPosition.current = stored;
    const preferred = stored ?? defaultPosition();
    const safe=clampPosition(preferred.x,preferred.y);
    setPosition(safe);
    const reconcile = () => {
      setPosition((current) => {
        // Default anchoring follows the visual viewport; only an explicit drag
        // can persist an absolute position. Keyboard/orientation changes can't
        // leave the robot stranded halfway down the dashboard.
        const base = preferredPosition.current ?? defaultPosition();
        const next = clampPosition(base.x, base.y);
        if (current && Math.abs(next.x - current.x) < 0.5 && Math.abs(next.y - current.y) < 0.5) return current;
        return next;
      });
    };
    const observer = new MutationObserver(reconcile);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", reconcile);
    window.addEventListener("orientationchange", reconcile);
    window.visualViewport?.addEventListener("resize", reconcile);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", reconcile);
      window.removeEventListener("orientationchange", reconcile);
      window.visualViewport?.removeEventListener("resize", reconcile);
    };
  }, [clampPosition, defaultPosition, positionKey]);

  const dismissTour=useCallback(()=>{
    setTourReturning(true);setTourActive(false);setTourPosition(null);
    window.requestAnimationFrame(()=>{resetPosition();launcher.current?.focus({preventScroll:true});window.setTimeout(()=>setTourReturning(false),350);});
  },[resetPosition]);
  const persistTour=useCallback(async (state:"completed"|"skipped")=>{
    if(!userId)return;
    setTourSaving(true);setTourSaveRetry(null);
    for(let i=0;i<2;i++){
      try{
        const result=await saveTour(state);
        if(!result.saved)throw Error("Could not save");
        rememberClaim();setTourSaving(false);return;
      }catch{if(i===0)await new Promise(resolve=>setTimeout(resolve,750));}
    }
    setTourSaving(false);setTourSaveRetry(state);
  },[userId,rememberClaim]);
  const finishTour=useCallback((state:"completed"|"skipped")=>{
    // Closing the UI is immediate. The durable claim already prevents a
    // repeated automatic tour, even if a slow network delays final status.
    dismissTour();void persistTour(state);
  },[dismissTour,persistTour]);
  const replayTour=()=>{
    if(section!=="overview"){
      setOpen(false);router.push("/dashboard?tour=replay");return;
    }
    if(!overviewSteps.every(s=>document.querySelector(s.target))){setView("guide");setError("Your dashboard is still loading. Try Replay tour again in a moment.");return;}
    initiated.current=true;setOpen(false);setTourActive(true);setTourPosition(null);
  };

  const moveByKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const direction: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.altKey && direction[event.key]) {
      event.preventDefault();
      const [dx, dy] = direction[event.key];
      const rect = launcher.current?.getBoundingClientRect();
      if (rect) savePosition({ x: (position?.x ?? rect.left) + dx * (event.shiftKey ? 5 : 20), y: (position?.y ?? rect.top) + dy * (event.shiftKey ? 5 : 20) });
    } else if (event.key === "Home" && event.altKey) {
      event.preventDefault();
      resetPosition();
    }
  };

  useEffect(() => {
    const check = () => setBlocked(assistantBlocked());
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "aria-modal", "data-announcement-block","data-drawer-open","data-tour-sidebar-open","hidden","class","style"],
    });
    document.addEventListener("transitionend",check,true);
    window.addEventListener("resize",check);
    return () => {observer.disconnect();document.removeEventListener("transitionend",check,true);window.removeEventListener("resize",check);};
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !blocked && !node.open) {
      node.showModal();
      closeButton.current?.focus();
    }
    if ((!open || blocked) && node.open) node.close();
  }, [open, blocked]);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const restore = () => {
      if (open) {
        setOpen(false);
        window.requestAnimationFrame(() => launcher.current?.focus());
      }
    };
    node.addEventListener("close", restore);
    return () => node.removeEventListener("close", restore);
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => launcher.current?.focus());
  }, []);

  const load = useCallback(async (kind: "approvals" | "meetings" | "projects" | "requests") => {
    const token = ++generation.current;
    setView(kind);
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/dashboard/assistant/api?kind=${kind}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "This information could not be loaded. Try again.");
      if (token !== generation.current) return;
      if (kind === "approvals")
        setApprovals({
          count: Number.isInteger(body.count) ? body.count : null,
          items: Array.isArray(body.items) ? body.items : [],
        });
      else if (kind === "meetings")
        setMeetings({
          items: Array.isArray(body.meetings) ? body.meetings : [],
          truncated: Boolean(body.truncated),
        });
      else if (kind === "projects")
        setProjects({ count: Number.isInteger(body.count) ? body.count : 0, items: Array.isArray(body.items) ? body.items : [] });
      else
        setRequests({ count: Number.isInteger(body.count) ? body.count : 0, items: Array.isArray(body.items) ? body.items : [] });
    } catch (cause) {
      if (token === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "This information could not be loaded. Try again.",
        );
    } finally {
      if (token === generation.current) setLoading(false);
    }
  }, []);

  const openPanel = () => {
    if (blocked || tourActive) return;
    setView("welcome");
    setError("");
    setOpen(true);
  };
  const showView = (next: Kind) => {
    setError("");
    setView(next);
  };
  const date = (value: string) =>
    new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));

  return (
    <>
      <button
          ref={launcher}
          type="button"
          className="eba-assistant-launcher"
          data-section={section}
          data-touring={tourActive&&!blocked||undefined}
          data-tour-return={tourReturning||undefined}
          data-assistant-blocked={blocked||undefined}
          tabIndex={tourActive||blocked?-1:undefined}
          aria-hidden={tourActive||blocked||undefined}
          aria-label="EBA Assistant"
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Alt+Home"
          title="Drag to move · Alt + arrow keys to reposition · Alt + Home to reset"
          style={tourActive&&tourPosition ? {left:tourPosition.x,top:tourPosition.y,right:"auto",bottom:"auto"} : position ? { left: position.x, top: position.y, right: "auto", bottom: "auto", touchAction: "none" } : undefined}
          onPointerDown={(event) => {
            if (event.button !== 0 || tourActive || blocked) return;
            const element = event.currentTarget;
            const rect = event.currentTarget.getBoundingClientRect();
            element.dataset.dragging = "true";
            element.style.left = `${rect.left}px`;
            element.style.top = `${rect.top}px`;
            element.style.right = "auto";
            element.style.bottom = "auto";
            setPosition({ x: rect.left, y: rect.top });
            drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            const dx = event.clientX - current.startX;
            const dy = event.clientY - current.startY;
            if (!current.moved && Math.hypot(dx, dy) < 6) return;
            current.moved = true;
            dragged.current = true;
            current.next = clampPosition(current.originX + dx, current.originY + dy);
            if (current.frame === undefined) {
              current.frame = window.requestAnimationFrame(() => {
                const active = drag.current;
                if (!active || active.pointerId !== event.pointerId || !active.next) return;
                active.frame = undefined;
                setPosition(active.next);
              });
            }
          }}
          onPointerUp={(event) => {
            const current = drag.current;
            if (current?.pointerId !== event.pointerId) return;
            if (current.frame !== undefined) window.cancelAnimationFrame(current.frame);
            if (current.moved && current.next) savePosition(current.next);
            event.currentTarget.removeAttribute("data-dragging");
            if (current.moved) window.requestAnimationFrame(() => { dragged.current = false; });
            drag.current = null;
          }}
          onPointerCancel={(event) => {
            const current = drag.current;
            if (current?.pointerId !== event.pointerId) return;
            if (current.frame !== undefined) window.cancelAnimationFrame(current.frame);
            if (current.moved && current.next) savePosition(current.next);
            event.currentTarget.removeAttribute("data-dragging");
            dragged.current = false;
            drag.current = null;
          }}
          onKeyDown={moveByKeyboard}
          onClick={(event) => {
            if (dragged.current) { event.preventDefault(); event.stopPropagation(); dragged.current = false; return; }
            openPanel();
          }}
        >
          <Image
            className="eba-assistant-launcher__robot"
            src={assistantRobotImage}
            alt=""
            aria-hidden="true"
            width={176}
            height={176}
            unoptimized
            loading="eager"
            fetchPriority="low"
          />
          <span className="eba-assistant-launcher__label" aria-hidden="true">
            EBA Assistant
          </span>
        </button>
      {tourActive&&<GuideTour steps={steps} paused={blocked||open} onMove={moveRobot} onFinish={finishTour} onDismiss={dismissTour}/>}
      <dialog
        ref={dialog}
        className="eba-assistant"
        data-eba-assistant
        aria-labelledby="eba-assistant-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
      >
        <header className="eba-assistant__header">
          <div>
            <span className="eba-assistant__eyebrow">EBA HUB · GUIDED HELP</span>
            <h2 id="eba-assistant-title">EBA Assistant</h2>
          </div>
          <div className="eba-assistant__header-actions">
            <button type="button" className="eba-assistant__reset-position" onClick={resetPosition}>Reset position</button>
            <button ref={closeButton} type="button" aria-label="Close EBA Assistant" onClick={close}>×</button>
          </div>
        </header>
        <div className="eba-assistant__body" aria-live="polite" aria-busy={loading}>
          {view !== "welcome" && (
            <button
              type="button"
              className="eba-assistant__back"
              onClick={() => showView("welcome")}
            >
              ← Back to help
            </button>
          )}
          {view === "welcome" && (
            <>
              <p className="eba-assistant__welcome">Hello! What would you like help with?</p>
              {tourSaveRetry&&<div className="eba-assistant__notice" role="status"><p>Tour closed, but its final status could not be saved.</p><button type="button" disabled={tourSaving} onClick={()=>void persistTour(tourSaveRetry)}>Retry saving tour</button></div>}
              {userId&&<div className="eba-assistant__choices eba-assistant__tour-choices">
                <button type="button" onClick={replayTour}>Replay tour <span>›</span></button>
                <button type="button" onClick={()=>showView("guide")}>Open user guide <span>›</span></button>
              </div>}
              <div className="eba-assistant__choices">
                {role === "Employee" ? <>
                  <button type="button" onClick={() => void load("projects")}>My projects <span>›</span></button>
                  <button type="button" onClick={() => void load("requests")}>Approvals <span>›</span></button>
                  {employeeCalendarAvailable && <button type="button" onClick={() => void load("meetings")}>Invited meetings <span>›</span></button>}
                </> : <>
                  <button type="button" onClick={() => void load("approvals")}>Pending approvals <span>›</span></button>
                  <button type="button" onClick={() => void load("meetings")}>Upcoming meetings <span>›</span></button>
                </>}
                <button type="button" onClick={() => showView("pages")}>
                  Find a page <span>›</span>
                </button>
                <button type="button" onClick={() => showView("help")}>
                  How to use EBA Hub <span>›</span>
                </button>
              </div>
            </>
          )}
          {view === "approvals" && role !== "Employee" && (
            <section>
              <h3>{role === "HOD" ? "Assigned department approvals" : "Pending approvals"}</h3>
              {loading ? (
                <p role="status">Checking the current queue…</p>
              ) : error ? (
                <div className="eba-assistant__notice" role="alert">
                  <p>{error}</p>
                  <button type="button" onClick={() => void load("approvals")}>
                    Retry
                  </button>
                </div>
              ) : (
                approvals && (
                  <>
                    <p>
                      {approvals.count === null
                        ? "Count unavailable"
                        : `${approvals.count} pending ${approvals.count === 1 ? "item" : "items"}`}
                    </p>
                    {approvals.items.length ? (
                      <ul className="eba-assistant__results">
                        {approvals.items.map((item) => (
                          <li
                            key={`${item.id ?? "department"}:${item.department}:${item.submitted_at}`}
                          >
                            <Link
                              href={
                                item.id
                                  ? `/dashboard/approvals?request=${encodeURIComponent(item.id)}`
                                  : "/dashboard/approvals"
                              }
                              onClick={close}
                            >
                              <strong>{item.title}</strong>
                              <span>
                                {approvalLabels[item.request_type] ?? "Request"} · {item.department}{" "}
                                · {date(item.submitted_at)}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>
                        {role === "HOD"
                          ? "No pending approvals in your assigned departments."
                          : "No pending approvals."}
                      </p>
                    )}
                    <button
                      type="button"
                      className="eba-assistant__refresh"
                      onClick={() => void load("approvals")}
                    >
                      Refresh queue
                    </button>
                    <Link
                      className="eba-assistant__text-link"
                      href="/dashboard/approvals"
                      onClick={close}
                    >
                      Open Approvals
                    </Link>
                  </>
                )
              )}
            </section>
          )}
          {view === "projects" && role === "Employee" && (
            <section>
              <h3>My projects</h3>
              {loading ? <p role="status">Checking your assigned work…</p> : error ? <div className="eba-assistant__notice" role="alert"><p>{error}</p><button type="button" onClick={() => void load("projects")}>Retry</button></div> : projects && <>
                <p>{projects.count} {projects.count === 1 ? "task" : "tasks"} assigned to you.</p>
                {projects.items.length ? <ul className="eba-assistant__results">{projects.items.map((item) => <li key={item.task_id}><Link href="/dashboard/projects" onClick={close}><strong>{item.title}</strong><span>{item.status.replace(/_/g, " ")}{item.due_date ? ` · Due ${item.due_date}` : ""}</span></Link></li>)}</ul> : <p>No tasks are currently assigned to you.</p>}
                <button type="button" className="eba-assistant__refresh" onClick={() => void load("projects")}>Refresh projects</button>
                <Link className="eba-assistant__text-link" href="/dashboard/projects" onClick={close}>Open Projects</Link>
              </>}
            </section>
          )}
          {view === "requests" && role === "Employee" && (
            <section>
              <h3>My requests</h3>
              {loading ? <p role="status">Checking your requests…</p> : error ? <div className="eba-assistant__notice" role="alert"><p>{error}</p><button type="button" onClick={() => void load("requests")}>Retry</button></div> : requests && <>
                <p>{requests.count} {requests.count === 1 ? "request" : "requests"} submitted by you.</p>
                {requests.items.length ? <ul className="eba-assistant__results">{requests.items.map((item) => <li key={item.id}><Link href={`/dashboard/requests?request=${encodeURIComponent(item.id)}`} onClick={close}><strong>{item.title}</strong><span>{item.status.replace(/_/g, " ")} · {date(item.submitted_at)}</span></Link></li>)}</ul> : <p>You have not submitted a request yet.</p>}
                <Link className="eba-assistant__text-link" href="/dashboard/requests" onClick={close}>Open My requests</Link>
              </>}
            </section>
          )}
          {view === "meetings" && (role !== "Employee" || employeeCalendarAvailable) && (
            <section>
              <h3>Upcoming meetings</h3>
              {loading ? (
                <p role="status">Checking your current calendar…</p>
              ) : error ? (
                <div className="eba-assistant__notice" role="alert">
                  <p>{error}</p>
                  <button type="button" onClick={() => void load("meetings")}>
                    Retry
                  </button>
                </div>
              ) : (
                meetings && (
                  <>
                    {meetings.items.length ? (
                      <ul className="eba-assistant__results">
                        {meetings.items.map((item) => (
                          <li key={item.id}>
                            <Link
                              href={`/dashboard/calendar?meeting=${encodeURIComponent(item.id)}`}
                              onClick={close}
                            >
                              <strong>{item.title}</strong>
                              <span>{date(item.starts_at)} · Lagos time</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No upcoming meetings are available to you.</p>
                    )}
                    {meetings.truncated && <p>Showing the next 5 meetings.</p>}
                    <p className="eba-assistant__hint">
                      Open a meeting in Calendar to see its current Join controls.
                    </p>
                    <button
                      type="button"
                      className="eba-assistant__refresh"
                      onClick={() => void load("meetings")}
                    >
                      Refresh meetings
                    </button>
                    <Link
                      className="eba-assistant__text-link"
                      href="/dashboard/calendar"
                      onClick={close}
                    >
                      Open Calendar
                    </Link>
                  </>
                )
              )}
            </section>
          )}
          {view === "pages" && (
            <section>
              <h3>Find a page</h3>
              <ul className="eba-assistant__pages">
                {navigationForRole(role, employeeCalendarAvailable).map((item) => (
                  <li key={item.key}>
                    <Link href={item.href} onClick={close}>
                      <strong>{item.label}</strong>
                      <span>{role === "Employee" ? employeeNavigationHelp[item.key] : navigationHelp[item.key]}</span>
                    </Link>
                  </li>
                ))}
                {role === "Employee" && <li><Link href="/dashboard/approvals" onClick={close}><strong>Approvals</strong><span>Submit requests and review your own saved status.</span></Link></li>}
              </ul>
              {role !== "HOD" && role !== "Employee" && (
                <Link
                  className="eba-assistant__text-link"
                  href="/dashboard/insights?archive=recognition"
                  onClick={close}
                >
                  Read-only historical recognition archive
                </Link>
              )}
            </section>
          )}
          {view === "guide" && <section>
            <h3>Your {role} user guide</h3>
            {error&&<p role="alert">{error}</p>}
            <ul className="eba-assistant__pages">
              {steps.map(step=><li key={step.key}><Link href={step.href} onClick={close}><strong>{step.title}</strong><span>{step.description}</span></Link></li>)}
            </ul>
            <button type="button" className="eba-assistant__refresh" onClick={replayTour}>Replay guided tour</button>
          </section>}
          {view === "help" && (
            <section>
              <h3>How to use EBA Hub</h3>
              {role === "Employee" ? <ul className="eba-assistant__help">
                <li>Use Overview and Projects to review your own assigned work. Update progress only on tasks assigned to you.</li>
                <li>Approvals shows your submissions and authorized review feedback. Management review queues are not available here.</li>
                {employeeCalendarAvailable && <li>Calendar shows meetings where you are an explicit participant. Join eligibility is checked again by Calendar.</li>}
                <li>Settings contains your own profile and account controls. Staff management and Google connection controls are not available.</li>
                <li>This helper can’t change records or send messages.</li>
              </ul> : <ul className="eba-assistant__help">
                <li>
                  {role === "HOD"
                    ? "Use the dashboard navigation for your assigned department workspace. Employees can use Overview, Projects and personal Settings."
                    : "Use the dashboard navigation to open pages available to active CEO and Admin accounts. Employees can use Overview, Projects and personal Settings."}
                </li>
                <li>
                  Only Admin can change staff access. For monthly recognition, active CEO and Admin
                  nominate and review independently; reviews remain private until both submit and
                  agree, and only an active CEO can publish.
                </li>
                <li>
                  Employee of the Month requires documented contribution, beneficiaries, outcomes
                  and evidence. Best Teamwork requires at least two eligible contributors,
                  documented collaboration and shared outcomes. Most Improved Employee requires
                  dated before-and-after evidence within that month.
                </li>
                <li>
                  Work activity summaries aren’t available yet.
                </li>
                <li>
                  Calendar meetings are shown only when visible to your account. Join eligibility is
                  rechecked by Calendar.
                </li>
                <li>
                  It can’t change records, read private chats or send email.
                </li>
              </ul>
              }
            </section>
          )}
        </div>
        <footer className="eba-assistant__footer">
          <button type="button" onClick={() => showView("welcome")}>
            Help home
          </button>
          <span>Quick workspace guidance · read-only</span>
        </footer>
      </dialog>
    </>
  );
}

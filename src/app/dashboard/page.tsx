import { Suspense, type ReactNode } from "react";
import DashboardLoading from "./loading";
import Link from "next/link";
import { requireHodDashboardAccess, requireOverviewAccess } from "./access";
import { DashboardShell } from "./dashboard-shell";
import { DashboardIcon, dashboardNavigation } from "./navigation";
import { OverviewCard, OverviewMetrics } from "./overview-card";
import type { UnreadConversation } from "./connect/model";
import { loadOverviewMeetings, loadTodayFocusMeetings } from "./calendar/server";
import { getEmployeeCalendarAccess } from "../../lib/staff-auth";
import { approvalStatuses } from "./approvals/review";
import { formatTimestamp } from "./approvals/approval-detail";
import { TodayFocus } from "./today-focus";
import { lagosToday, priorityWorkTasks, todayFocusAssignedTasks, type FocusTask } from "./today-focus-model";
import { activeProjectsHref } from "./active-projects-model";
import { loadActiveAssignedProjects } from "./active-projects-query";
import { employeeOverviewTaskBuckets } from "./employee-overview-model";
import { OverviewPriorityWork } from "./overview-my-tasks";
import { UpcomingMeetings } from "./calendar/upcoming-meetings";
import { GamesOverview } from "./games/overview";
import { AnnouncementHistoryPreview, type AnnouncementHistoryEntry } from "./announcements/history-list";
import {
  OverviewRecognition,
  type OverviewWinner,
  type OverviewWinnerLookup,
} from "./overview-recognition";
import { assignedHodTasks, receivedHodTasks } from "./hod-overview-model";

const metricIcons = {
  projects: dashboardNavigation.find(({ key }) => key === "projects")!.icon,
  tasks: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  messages: dashboardNavigation.find(({ key }) => key === "connect")!.icon,
  approvals: "M7 3h10v7a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 4v5m-4 1h8",
};

function OverviewApprovalStatus({ status }: { status: string }) {
  return <span className="eba-overview__approval-status" data-status={status}>{approvalStatuses[status] ?? status}</span>;
}

function OverviewPending({ role }: { role: "CEO" | "Admin" | "HOD" | "Employee" }) {
  const labels = role === "Employee" ? ["Assigned Tasks", "Unread Messages", "Completed", "Approvals"]
    : role === "HOD" ? ["Active Projects", "Unread Messages", "Pending Approvals"]
    : ["Active Projects", "Open Tasks", "Unread Messages", "Pending Approvals"];
  const icons = role === "Employee" ? [metricIcons.tasks, metricIcons.messages, metricIcons.tasks, metricIcons.approvals]
    : role === "HOD" ? [metricIcons.projects, metricIcons.messages, metricIcons.approvals]
    : [metricIcons.projects, metricIcons.tasks, metricIcons.messages, metricIcons.approvals];
  return <section className="eba-overview__tiles" data-columns={labels.length} aria-label="Loading workspace summary" aria-busy="true" role="status">
    {labels.map((label, index) => <div className="eba-overview__tile" key={label}><DashboardIcon path={icons[index]} /><div><h2>{label}</h2><p className="eba-overview__count">…</p></div></div>)}
  </section>;
}
function FocusPending() {
  return <section className="eba-overview__focus eba-today-focus" aria-labelledby="todays-focus" aria-busy="true">
    <header className="eba-today-focus__header"><div><h2 id="todays-focus">Today’s Focus</h2><p>Africa/Lagos</p></div></header>
    <p className="eba-today-focus__empty" role="status">Loading today’s work…</p>
  </section>;
}
function CardPending({ title }: { title: string }) {
  return <OverviewCard title={title}><p role="status" aria-busy="true">Loading…</p></OverviewCard>;
}

// Supabase builders are lazy thenables. Resolve each just once so independent
// requests begin as soon as authorization succeeds, without holding the frame.
function startOverview<T>(query: PromiseLike<T>): Promise<T> {
  const pending = Promise.resolve(query);
  void pending.catch(() => undefined); // React still receives the original rejection.
  return pending;
}

async function StreamedOverviewSection({ content }: { content: Promise<ReactNode> }) {
  return await content;
}

export default function Dashboard() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <ProtectedOverview />
    </Suspense>
  );
}
async function ProtectedOverview() {
  const {
    role,
    client,
    user,
  } = await requireOverviewAccess();
  if (role === "Employee") {
    return <EmployeeOverview client={client} user={user} />;
  }
  if (role === "HOD")
    return <HodOverview client={client} userId={user.id} />;
  const unreadPromise = startOverview(client.rpc("connect_unread_counts"));
  const taskListPromise = startOverview(client.rpc("employee_project_list"));
  const focusPromise = startOverview(loadTodayFocusMeetings(client,user.id,role));
  const meetingsPromise = startOverview(loadOverviewMeetings(client, user.id, role));
  const recognitionPromise = startOverview(loadRecognitionOverview(client));
  const plansPromise = startOverview(client.from("department_plans")
      .select("id,title,department,period_kind,period_start")
      .eq("status", "submitted")
      .order("period_start", { ascending: false })
      .order("id")
      .limit(3));
  const summary = startOverview(Promise.all([
    client.from("approval_requests")
      .select("id,title,department", { count: "exact" })
      .or(`routing_version.eq.0,assigned_reviewer_id.eq.${user.id}`).neq("requester_id", user.id)
      .eq("status", "pending")
      .order("submitted_at", { ascending: false })
      .order("id")
      .limit(3),
    taskListPromise,
    unreadPromise,
    client.rpc("employee_overview_open_tasks"),
    loadActiveAssignedProjects(client, user.id, role),
  ]));
  const unreadMessageCountPromise = startOverview(unreadPromise.then(unread=>unread.error ? 0 : (Array.isArray(unread.data) ? unread.data as UnreadConversation[] : []).reduce((total,row)=>total+Number(row.unread_count),0),()=>0));
  async function renderExecutiveFocus() {
    const [taskListResult, focusMeetings] = await Promise.all([taskListPromise, focusPromise]);
    const taskRows = Array.isArray(taskListResult.data) ? taskListResult.data as (FocusTask & { is_assignee?: boolean; assignee_user_id?: string | null })[] : [];
    return <TodayFocus userId={user.id} tasks={todayFocusAssignedTasks(taskRows, user.id)} taskError={Boolean(taskListResult.error)} meetings={focusMeetings.meetings} meetingsReady={focusMeetings.ready} />;
  }
  async function renderExecutiveMeetings() {
    const meetings = await meetingsPromise;
    return <OverviewCard title="Upcoming Meetings" className="overview-meetings-card" action={<Link href="/dashboard/calendar" prefetch={false}>View all</Link>}><UpcomingMeetings initial={meetings} view="upcoming" /></OverviewCard>;
  }
  async function renderExecutiveRecognition() {
    const recognition = await recognitionPromise;
    return <OverviewRecognition awards={recognition.awards} profiles={recognition.profiles} unavailable={recognition.unavailable} action={<Link prefetch={false} href="/dashboard/insights">See all</Link>} />;
  }
  async function renderExecutivePlans() {
    const plans = await plansPromise;
    return (
      <OverviewCard
          title="Submitted department plans"
          action={<Link prefetch={false} href="/dashboard/projects?tab=department-plans">View plans</Link>}
        >
          {plans.error ? (
            <p>Department plans could not be loaded.</p>
          ) : plans.data.length === 0 ? (
            <p>No department plans submitted yet.</p>
          ) : (
            <>
              <h3>Recent submitted plans</h3>
              <ul className="eba-overview__records">
                {plans.data.map((plan) => (
                  <li key={plan.id}>
                    <Link prefetch={false}
                      href={{
                        pathname: "/dashboard/projects",
                        query: {
                          tab: "department-plans",
                          department: plan.department,
                          period: plan.period_kind,
                          date: plan.period_start,
                        },
                      }}
                    >
                      {plan.title}
                      <span>{plan.department}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </OverviewCard>
    );
  }
  async function renderExecutiveContent() {
    const [approvals, taskListResult, unread, attentionResult, activeProjectsResult] = await summary;
    const attentionTasks = Array.isArray(attentionResult.data) ? attentionResult.data as FocusTask[] : [];
    const taskRows = Array.isArray(taskListResult.data)
      ? taskListResult.data as (FocusTask & { is_assignee?: boolean; assignee_user_id?: string | null })[]
      : [];
    const overviewTasks = todayFocusAssignedTasks(taskRows, user.id);
    const priorityTasks = priorityWorkTasks(overviewTasks, attentionTasks, user.id, lagosToday());
    const taskDataError = Boolean(taskListResult.error || attentionResult.error);

    const count = approvals.error ? null : approvals.count;
    const unreadRows: UnreadConversation[] = Array.isArray(unread.data) ? unread.data : [];
    const metrics = [
      {
        label: "Active Projects",
        value: activeProjectsResult.error ? "—" : activeProjectsResult.projects.length,
        description: activeProjectsResult.error ? "Assigned projects are temporarily unavailable." : "Active department plans assigned to you.",
        icon: metricIcons.projects,
        href: activeProjectsHref(),
      },
      {
        label: "Open Tasks",
        value: taskDataError ? "—" : priorityTasks.filter((task) => task.status !== "completed").length,
        description: taskDataError ? "Task count unavailable." : "Open tasks assigned to you.",
        icon: metricIcons.tasks,
        href: "/dashboard/projects",
      },
      {
        label: "Unread Messages",
        value: unread.error
          ? "—"
          : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0),
        description: unread.error ? "Unread count unavailable." : "Conversations you can access.",
        icon: metricIcons.messages,
        href: "/dashboard/connect",
      },
      {
        label: "Pending Approvals",
        value: count ?? "—",
        description: count === null ? "Approval count unavailable." : "Requests awaiting your decision.",
        icon: metricIcons.approvals,
        href: "/dashboard/approvals?view=review",
        accent: "gold" as const,
      },
    ];

    return <>
      <OverviewMetrics items={metrics} />
      <section className="eba-overview__priority-grid" aria-label="Priority work and upcoming meetings">
        <OverviewPriorityWork userId={user.id} tasks={priorityTasks} today={lagosToday()} error={taskDataError} attributionUnavailable={Boolean(attentionResult.error)} />
        <Suspense fallback={<CardPending title="Upcoming Meetings" />}><StreamedOverviewSection content={startOverview(renderExecutiveMeetings())} /></Suspense>
      </section>
      <div className="eba-overview__grid">
        <OverviewCard title="Approvals" action={<Link prefetch={false} href="/dashboard/approvals?view=review">View all</Link>}>{approvals.error ? <p>Requests could not be loaded.</p> : !approvals.data.length ? <p>No requests awaiting review.</p> : <ul className="eba-overview__records">{approvals.data.map((request) => <li key={request.id}><Link prefetch={false} href={{pathname:"/dashboard/approvals",query:{view:"review",request:request.id}}}>{request.title}<span className="eba-overview__approval-meta"><OverviewApprovalStatus status="pending" />{request.department}</span></Link></li>)}</ul>}</OverviewCard>
        <Suspense fallback={<CardPending title="Recognition" />}><StreamedOverviewSection content={startOverview(renderExecutiveRecognition())} /></Suspense>
        <GamesOverview />
        <Suspense fallback={<CardPending title="Submitted department plans" />}><StreamedOverviewSection content={startOverview(renderExecutivePlans())} /></Suspense>
      </div>
    </>;
  }
  return <DashboardShell role={role} section="overview" unreadMessageCount={null} unreadMessageCountPromise={unreadMessageCountPromise} focus={<Suspense fallback={<FocusPending />}><StreamedOverviewSection content={startOverview(renderExecutiveFocus())} /></Suspense>}>
    <Suspense fallback={<OverviewPending role={role} />}><StreamedOverviewSection content={startOverview(renderExecutiveContent())} /></Suspense>
  </DashboardShell>;
}

type EmployeeOverviewTask = FocusTask & {
  assignee_user_id: string;
  employee_reported_at: string | null;
  is_assignee: boolean;
};
type EmployeeOverviewRequest = { id: string; title: string; status: string; submitted_at: string };

async function EmployeeOverview({
  client,
  user,
}: {
  client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"];
  user: Awaited<ReturnType<typeof requireOverviewAccess>>["user"];
}) {
  const calendarAccess = startOverview(getEmployeeCalendarAccess(client, user));
  // Attendance/calendar eligibility is checked before querying meetings, but
  // its slow content promises do not delay authorized navigation.
  const calendarData = startOverview(calendarAccess.then(async role => ({
    role,
    meetings: role ? startOverview(loadOverviewMeetings(client,user.id,"Employee")) : null,
    focus: role ? startOverview(loadTodayFocusMeetings(client,user.id,"Employee")) : null,
  })));
  const taskPromise = startOverview(client.rpc("employee_project_list"));
  const unreadPromise = startOverview(client.rpc("connect_unread_counts"));
  const recognitionPromise = startOverview(loadRecognitionOverview(client));
  const summary = startOverview(Promise.all([
    taskPromise,
    client.from("approval_requests").select("id,title,status,submitted_at", { count: "exact" })
      .eq("requester_id", user.id).order("submitted_at", { ascending: false }).limit(3)
      .overrideTypes<EmployeeOverviewRequest[], { merge: false }>(),
    unreadPromise,
    client.rpc("employee_overview_open_tasks"),
  ]));
  const unreadMessageCountPromise = startOverview(unreadPromise.then(unread=>unread.error ? 0 : (Array.isArray(unread.data) ? unread.data as UnreadConversation[] : []).reduce((total,row)=>total+Number(row.unread_count),0),()=>0));
  const employeeCalendarAvailablePromise = startOverview(calendarAccess.then(role=>Boolean(role),()=>false));
  const rawName = user.user_metadata?.full_name ?? user.user_metadata?.name;
  const name = typeof rawName === "string" ? rawName.trim().split(/\s+/)[0] : "";
  async function renderEmployeeFocus() {
    const [taskResult, calendar] = await Promise.all([taskPromise, calendarData]);
    const focusMeetings = await calendar.focus;
    const rows = Array.isArray(taskResult.data) ? taskResult.data as EmployeeOverviewTask[] : [];
    const { assignedToEmployee: overviewTasks } = employeeOverviewTaskBuckets(rows, [], user.id, lagosToday());
    return <TodayFocus userId={user.id} tasks={overviewTasks} taskError={Boolean(taskResult.error)} meetings={focusMeetings?.meetings ?? []} meetingsReady={focusMeetings?.ready ?? false} />;
  }
  async function renderEmployeeMeetings() {
    const calendar = await calendarData;
    const meetings = await calendar.meetings;
    return <OverviewCard title="Upcoming Meetings" className="overview-meetings-card" action={meetings && !meetings.error ? <Link href="/dashboard/calendar" prefetch={false}>View all</Link> : undefined}>
        {meetings ? <><UpcomingMeetings initial={meetings} view="upcoming" />{meetings.error && <p role="status">Upcoming meetings are unavailable right now.</p>}</> : <p role="status">Calendar is not available for your account at this time.</p>}
      </OverviewCard>;
  }
  async function renderEmployeeRecognition() {
    const recognition = await recognitionPromise;
    return <OverviewRecognition awards={recognition.awards} profiles={recognition.profiles} unavailable={recognition.unavailable} />;
  }
  async function renderEmployeeContent() {
    const [taskResult, requestResult, unread, attentionResult] = await summary;
    const taskError = Boolean(taskResult.error);
    const projectRows = Array.isArray(taskResult.data) ? taskResult.data as EmployeeOverviewTask[] : [];
    const attentionRows = Array.isArray(attentionResult.data) ? attentionResult.data as FocusTask[] : [];
    const { assignedToEmployee: tasks, priorityWork } = employeeOverviewTaskBuckets(projectRows, attentionRows, user.id, lagosToday());
    const metricDescription = taskError ? "Project summary unavailable." : "Assigned to you.";
    const unreadRows: UnreadConversation[] = Array.isArray(unread.data) ? unread.data : [];
    const metrics = [
      { label: "Assigned Tasks", value: taskError ? "—" : tasks.length, description: metricDescription, icon: metricIcons.tasks, href: "/dashboard/projects" },
      { label: "Unread Messages", value: unread.error ? "—" : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0), description: unread.error ? "Unread count unavailable." : "Conversations you can access.", icon: metricIcons.messages, href: "/dashboard/connect" },
      { label: "Completed", value: taskError ? "—" : tasks.filter((task) => task.status === "completed").length, description: taskError ? "Project summary unavailable." : "Marked complete by you.", icon: metricIcons.tasks, href: "/dashboard/projects?tab=archive&archiveScope=assigned-to-me" },
      { label: "Approvals", value: requestResult.error ? "—" : requestResult.count ?? 0, description: requestResult.error ? "Request summary unavailable." : "Your submitted requests and saved decisions.", icon: metricIcons.approvals, href: "/dashboard/approvals" },
    ];

    return <>
    <OverviewMetrics items={metrics} label="Your personal workspace" />
    <section className="eba-overview__priority-grid" aria-label="Priority work and upcoming meetings">
      <OverviewPriorityWork userId={user.id} tasks={priorityWork} today={lagosToday()} error={taskError} attributionUnavailable={Boolean(attentionResult.error)} showProgressCount={false} />
      <Suspense fallback={<CardPending title="Upcoming Meetings" />}><StreamedOverviewSection content={startOverview(renderEmployeeMeetings())} /></Suspense>
    </section>
    <div className="eba-overview__grid">
      <OverviewCard title="Approvals" action={<Link prefetch={false} href="/dashboard/approvals">View all</Link>}>
        {requestResult.error ? <p role="status">Your requests could not be loaded.</p> : !requestResult.data?.length ? <p>You have not submitted a request yet.</p> : <ul className="eba-overview__records">{requestResult.data.map((request) => <li key={request.id}><Link href={{ pathname: "/dashboard/approvals", query: { request: request.id } }} prefetch={false}>{request.title}<span className="eba-overview__approval-meta"><OverviewApprovalStatus status={request.status} /><time dateTime={request.submitted_at}>{formatTimestamp(request.submitted_at)} WAT</time></span></Link></li>)}</ul>}
      </OverviewCard>
      <Suspense fallback={<CardPending title="Recognition" />}><StreamedOverviewSection content={startOverview(renderEmployeeRecognition())} /></Suspense>
      <GamesOverview />
    </div>
    </>;
  }
  return <DashboardShell role="Employee" section="overview" unreadMessageCount={null} unreadMessageCountPromise={unreadMessageCountPromise} employeeCalendarAvailablePromise={employeeCalendarAvailablePromise} greeting={<h1 id="dashboard-welcome">Welcome{name ? `, ${name}` : ""}</h1>} focus={<Suspense fallback={<FocusPending />}><StreamedOverviewSection content={startOverview(renderEmployeeFocus())} /></Suspense>}>
    <Suspense fallback={<OverviewPending role="Employee" />}><StreamedOverviewSection content={startOverview(renderEmployeeContent())} /></Suspense>
  </DashboardShell>;
}

async function HodOverview({
  client,
  userId,
}: {
  client: Awaited<ReturnType<typeof requireHodDashboardAccess>>["client"];
  userId: string;
}) {
  const sharedFocus = startOverview(loadTodayFocusMeetings(client,userId,"HOD"));
  const meetingsPromise = startOverview(loadOverviewMeetings(client, userId, "HOD", sharedFocus));
  const recognitionPromise = startOverview(loadRecognitionOverview(client));
  const announcementPromise = startOverview(client.rpc("announcement_history"));
  const unreadPromise = startOverview(client.rpc("connect_unread_counts"));
  const taskListPromise = startOverview(client.rpc("employee_project_list"));
  const summary = startOverview(Promise.all([
    unreadPromise,
    taskListPromise,
    client.rpc("employee_overview_open_tasks"),
    client.from("approval_requests").select("id,title,request_type,department,requester_name,submitted_at,status", { count: "exact" })
      .eq("assigned_reviewer_id", userId).eq("status", "pending")
      .order("submitted_at", { ascending: false }).order("id").limit(3),
    loadActiveAssignedProjects(client, userId, "HOD"),
  ]));
  const unreadMessageCountPromise = startOverview(unreadPromise.then(unread=>unread.error ? 0 : (Array.isArray(unread.data) ? unread.data as UnreadConversation[] : []).reduce((total,row)=>total+Number(row.unread_count),0),()=>0));
  async function renderHodFocus() {
    const [taskListResult, focusMeetings] = await Promise.all([taskListPromise, sharedFocus]);
    const rows = Array.isArray(taskListResult.data) ? taskListResult.data as (FocusTask & { is_assignee?: boolean; assignee_user_id?: string | null })[] : [];
    return <TodayFocus userId={userId} tasks={assignedHodTasks(rows)} taskError={Boolean(taskListResult.error)} meetings={focusMeetings.meetings} meetingsReady={focusMeetings.ready} />;
  }
  async function renderHodMeetings() {
    const meetings = await meetingsPromise;
    return <OverviewCard
          title="Upcoming Meetings"
          className="overview-meetings-card"
          action={
            <Link href="/dashboard/calendar" prefetch={false}>
              View all
            </Link>
          }
        >
          <UpcomingMeetings initial={meetings} view="upcoming" />
        </OverviewCard>;
  }
  async function renderHodAnnouncements() {
    const announcementResult = await announcementPromise;
    const announcements = Array.isArray(announcementResult.data) ? announcementResult.data as AnnouncementHistoryEntry[] : [];
    return <OverviewCard title="Announcements" action={<Link prefetch={false} href="/dashboard/announcements">View all</Link>}>
          <AnnouncementHistoryPreview entries={announcements} error={Boolean(announcementResult.error)} />
        </OverviewCard>;
  }
  async function renderHodRecognition() {
    const recognition = await recognitionPromise;
    return <OverviewRecognition
          awards={recognition.awards}
          profiles={recognition.profiles}
          unavailable={recognition.unavailable}
          action={<Link prefetch={false} href="/dashboard/insights">Vote in Insights</Link>}
        />;
  }
  async function renderHodContent() {
    const [unread, taskListResult, attentionResult, reviewQueue, activeProjectsResult] = await summary;
    const taskRows = Array.isArray(taskListResult.data) ? taskListResult.data as (FocusTask & { is_assignee?: boolean; assignee_user_id?: string | null })[] : [];
    const assignedTasks = assignedHodTasks(taskRows, userId);
    const attentionRows = Array.isArray(attentionResult.data) ? attentionResult.data as (FocusTask & { assigned_by_role?: string })[] : [];
    const attentionTasks = receivedHodTasks(attentionRows, userId);
    const priorityTasks = priorityWorkTasks(assignedTasks, attentionTasks, userId, lagosToday());
    const taskDataError = Boolean(taskListResult.error || attentionResult.error);
    const unreadRows: UnreadConversation[] = Array.isArray(unread.data) ? unread.data : [];
    const metrics = [
      {
        label: "Active Projects",
        value: activeProjectsResult.error ? "—" : activeProjectsResult.projects.length,
        description: activeProjectsResult.error ? "Assigned projects are temporarily unavailable." : "Active department plans assigned to you.",
        icon: metricIcons.projects,
        href: activeProjectsHref(),
      },
      {
        label: "Unread Messages",
        value: unread.error ? "—" : unreadRows.reduce((n, row) => n + Number(row.unread_count), 0),
        description: unread.error ? "Unread count unavailable." : "Conversations you can access.",
        icon: metricIcons.messages,
        href: "/dashboard/connect",
      },
      {
        label: "Pending Approvals",
        value: reviewQueue.error ? "—" : reviewQueue.count ?? 0,
        description: reviewQueue.error ? "Assigned review count unavailable." : "Requests awaiting your decision.",
        icon: metricIcons.approvals,
        href: "/dashboard/approvals?view=review",
        accent: "gold" as const,
      },
    ];
    return <>
      <OverviewMetrics items={metrics} columns={3} label="Your department workspace" />
      <section className="eba-overview__priority-grid" aria-label="Priority work and upcoming meetings">
        <OverviewPriorityWork userId={userId} tasks={priorityTasks} today={lagosToday()} error={taskDataError} attributionUnavailable={Boolean(attentionResult.error)} />
        <Suspense fallback={<CardPending title="Upcoming Meetings" />}><StreamedOverviewSection content={startOverview(renderHodMeetings())} /></Suspense>
      </section>
      <div className="eba-overview__grid">
        <Suspense fallback={<CardPending title="Announcements" />}><StreamedOverviewSection content={startOverview(renderHodAnnouncements())} /></Suspense>
        <Suspense fallback={<CardPending title="Recognition" />}><StreamedOverviewSection content={startOverview(renderHodRecognition())} /></Suspense>
        <GamesOverview />
      </div>
    </>;
  }
  return <DashboardShell role="HOD" section="overview" unreadMessageCount={null} unreadMessageCountPromise={unreadMessageCountPromise} greeting={<h1 id="dashboard-welcome">Welcome to EBA Hub</h1>} focus={<Suspense fallback={<FocusPending />}><StreamedOverviewSection content={startOverview(renderHodFocus())} /></Suspense>}>
    <Suspense fallback={<OverviewPending role="HOD" />}><StreamedOverviewSection content={startOverview(renderHodContent())} /></Suspense>
  </DashboardShell>;
}

async function loadRecognitionOverview(
  client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"],
) {
  const types = ["employee_month"];
  const results = await Promise.all(
    types.map((awardType) =>
      client
        .from("period_recognition_results")
        .select("award_type,period_start,outcome,result_label,public_reason,published_at")
        .eq("award_type", awardType)
        .not("published_at", "is", null)
        .order("period_start", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
  );
  const awards = results.flatMap((row) =>
    row.data
      ? [
          row.data as {
            award_type: string;
            period_start: string;
            outcome: "winner" | "no_award";
            result_label: string;
            public_reason: string;
          },
        ]
      : [],
  );
  const unavailable = types.filter((type, index) => Boolean(results[index]?.error));
  const profileResults = await Promise.all(
    awards
      .filter((award) => award.outcome === "winner")
      .map(async (award) => {
        const result = await client
          .rpc("period_recognition_winner_profiles", {
            p_award_type: award.award_type,
            p_period_start: award.period_start,
          })
          .returns<OverviewWinner[]>();
        return [
          award.award_type,
          { data: Array.isArray(result.data) ? result.data : [], error: Boolean(result.error) },
        ] as const;
      }),
  );
  return { awards, profiles: new Map<string, OverviewWinnerLookup>(profileResults), unavailable };
}


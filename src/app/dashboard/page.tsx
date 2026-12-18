import { Suspense } from "react";
import DashboardLoading from "./loading";
import Link from "next/link";
import { requireHodDashboardAccess, requireOverviewAccess } from "./access";
import { DashboardShell } from "./dashboard-shell";
import { dashboardNavigation } from "./navigation";
import { OverviewCard, OverviewMetrics } from "./overview-card";
import type { UnreadConversation } from "./connect/model";
import { loadOverviewMeetings, loadTodayFocusMeetings } from "./calendar/server";
import { getEmployeeCalendarAccess } from "../../lib/staff-auth";
import { approvalStatuses } from "./approvals/review";
import { formatTimestamp } from "./approvals/approval-detail";
import { taskStatusLabel } from "./task-status";
import { TodayFocus } from "./today-focus";
import { lagosToday, todayFocusAssignedTasks, type FocusTask } from "./today-focus-model";
import { activeProjectsHref } from "./active-projects-model";
import { loadActiveAssignedProjects } from "./active-projects-query";
import { employeeOverviewTaskBuckets } from "./employee-overview-model";
import { OverviewMyTasks } from "./overview-my-tasks";
import { UpcomingMeetings } from "./calendar/upcoming-meetings";
import { GamesOverview } from "./games/overview";
import { AnnouncementHistoryPreview, type AnnouncementHistoryEntry } from "./announcements/history-list";
import {
  OverviewRecognition,
  type OverviewWinner,
  type OverviewWinnerLookup,
} from "./overview-recognition";
import { assignedHodTasks, ownHodTasks, receivedHodTasks } from "./hod-overview-model";

const metricIcons = {
  projects: dashboardNavigation.find(({ key }) => key === "projects")!.icon,
  tasks: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  messages: dashboardNavigation.find(({ key }) => key === "connect")!.icon,
  approvals: "M7 3h10v7a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 4v5m-4 1h8",
};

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
  const [approvals, plans, myTasks, unread, recognition, meetings, taskListResult, focusMeetings, attentionResult, activeProjectsResult] = await Promise.all([
    client
      .from("approval_requests")
      .select("id,title,department", { count: "exact" })
      .eq("status", "pending")
      .order("submitted_at", { ascending: false })
      .order("id")
      .limit(3),
    client
      .from("department_plans")
      .select("id,title,department,period_kind,period_start")
      .eq("status", "submitted")
      .order("period_start", { ascending: false })
      .order("id")
      .limit(3),
    client
      .from("department_plan_items")
      .select("id,department_plans!inner(status)", { count: "exact", head: true })
      .eq("assignee_user_id", user.id)
      .neq("status", "completed")
      .eq("department_plans.status", "submitted"),
    client.rpc("connect_unread_counts"),
    loadRecognitionOverview(client),
    loadOverviewMeetings(client, user.id, role),
    client.rpc("employee_project_list"),
    loadTodayFocusMeetings(client,user.id,role),
    client.rpc("employee_overview_open_tasks"),
    loadActiveAssignedProjects(client, user.id, role),
  ]);
  const attentionTasks = Array.isArray(attentionResult.data) ? attentionResult.data as {task_id:string;record_type:string;title:string;status:string;assigned_by_name:string|null;assigned_by_role:string|null}[] : [];
  const overviewTasks = todayFocusAssignedTasks(Array.isArray(taskListResult.data)
    ? taskListResult.data as (FocusTask & { is_assignee?: boolean })[]
    : []);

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
      label: "My Tasks",
      value: myTasks.error ? "—" : (myTasks.count ?? 0),
      description: myTasks.error ? "Task count unavailable." : "Open tasks assigned to you.",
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
      description: count === null ? "Approval count unavailable." : "Requests awaiting review.",
      icon: metricIcons.approvals,
      href: "/dashboard/approvals",
      accent: "gold" as const,
    },
  ];

  return (
    <DashboardShell
      role={role}
      section="overview"
      unreadMessageCount={unread.error ? null : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0)}
      focus={<TodayFocus userId={user.id} tasks={overviewTasks} taskError={Boolean(taskListResult.error)} meetings={focusMeetings.meetings} meetingsReady={focusMeetings.ready} />}
    >
      <OverviewMetrics items={metrics} />
      <div className="eba-overview__grid">
        <OverviewMyTasks userId={user.id} tasks={overviewTasks.filter(task => task.assigned_by_user_id === user.id)} error={Boolean(taskListResult.error)} />
        <OverviewCard title="Needs Attention" action={<Link href="/dashboard/projects?tab=assigned-to-me">View tasks</Link>}>
          {attentionResult.error ? <p>Assigned tasks could not be loaded.</p> : !attentionTasks.length ? <p>No unfinished work assigned to you by management.</p> : (
            <ul className="eba-overview__records">
              {attentionTasks.slice(0,3).map((task) => (
                <li key={`${task.record_type}:${task.task_id}`}>
                  <Link href="/dashboard/projects?tab=assigned-to-me">{task.title}<span>{taskStatusLabel(task.status)} · Assigned by {task.assigned_by_name ?? "management"}</span></Link>
                </li>
              ))}
            </ul>
          )}
        </OverviewCard>
        <OverviewCard title="Pending Approvals" action={<Link href="/dashboard/approvals">View approvals</Link>}>{approvals.error ? <p>Approvals could not be loaded.</p> : !approvals.data.length ? <p>No requests awaiting review.</p> : <ul className="eba-overview__records">{approvals.data.map((request) => <li key={request.id}><Link href={{pathname:"/dashboard/approvals",query:{request:request.id}}}>{request.title}<span>{request.department}</span></Link></li>)}</ul>}</OverviewCard>
        <OverviewCard
          title="Upcoming Meetings"
          className="overview-meetings-card"
          action={
            <Link href="/dashboard/calendar" prefetch={false}>
              View All
            </Link>
          }
        >
          <UpcomingMeetings initial={meetings} view="upcoming" />
        </OverviewCard>
        <OverviewCard
          title="Submitted department plans"
          action={<Link href="/dashboard/projects">View plans</Link>}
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
                    <Link
                      href={{
                        pathname: "/dashboard/projects",
                        query: {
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
        <GamesOverview />
        <OverviewRecognition
          awards={recognition.awards}
          profiles={recognition.profiles}
          unavailable={recognition.unavailable}
          action={<Link href="/dashboard/insights">See all</Link>}
        />
      </div>
    </DashboardShell>
  );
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
  const [taskResult, requestResult, calendarRole, recognition, unread, attentionResult] = await Promise.all([
    client.rpc("employee_project_list"),
    client.from("approval_requests").select("id,title,status,submitted_at", { count: "exact" })
      .eq("requester_id", user.id).order("submitted_at", { ascending: false }).limit(3)
      .overrideTypes<EmployeeOverviewRequest[], { merge: false }>(),
    getEmployeeCalendarAccess(client, user),
    loadRecognitionOverview(client),
    client.rpc("connect_unread_counts"),
    client.rpc("employee_overview_open_tasks"),
  ]);
  const taskError = Boolean(taskResult.error);
  const projectRows = Array.isArray(taskResult.data) ? taskResult.data as EmployeeOverviewTask[] : [];
  const attentionRows = Array.isArray(attentionResult.data) ? attentionResult.data as FocusTask[] : [];
  const { assignedToEmployee: tasks, myTasks, needsAttention: attention } = employeeOverviewTaskBuckets(projectRows, attentionRows, user.id, lagosToday());
  const overviewTasks = tasks;
  const [meetings, focusMeetings] = await Promise.all([
    calendarRole ? loadOverviewMeetings(client, user.id, "Employee") : null,
    calendarRole ? loadTodayFocusMeetings(client,user.id,"Employee") : null,
  ]);
  const rawName = user.user_metadata?.full_name ?? user.user_metadata?.name;
  const name = typeof rawName === "string" ? rawName.trim().split(/\s+/)[0] : "";
  const metricDescription = taskError ? "Project summary unavailable." : "Assigned to you.";
  const unreadRows: UnreadConversation[] = Array.isArray(unread.data) ? unread.data : [];
  const metrics = [
    { label: "Assigned Tasks", value: taskError ? "—" : tasks.length, description: metricDescription, icon: metricIcons.tasks, href: "/dashboard/projects" },
    { label: "Unread Messages", value: unread.error ? "—" : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0), description: unread.error ? "Unread count unavailable." : "Conversations you can access.", icon: metricIcons.messages, href: "/dashboard/connect" },
    { label: "Completed", value: taskError ? "—" : tasks.filter((task) => task.status === "completed").length, description: taskError ? "Project summary unavailable." : "Marked complete by you.", icon: metricIcons.tasks, href: "/dashboard/projects" },
    { label: "Approvals", value: requestResult.error ? "—" : requestResult.count ?? 0, description: requestResult.error ? "Request summary unavailable." : "Your submitted requests and saved decisions.", icon: metricIcons.approvals, href: "/dashboard/approvals" },
  ];

  return <DashboardShell role="Employee" section="overview" unreadMessageCount={unread.error ? null : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0)} employeeCalendarAvailable={Boolean(calendarRole)} greeting={<><h1 id="dashboard-welcome">Welcome{name ? `, ${name}` : ""}</h1><p>Your personal EBA Hub overview.</p></>} focus={
    <TodayFocus userId={user.id} tasks={overviewTasks} taskError={taskError} meetings={focusMeetings?.meetings ?? []} meetingsReady={focusMeetings?.ready ?? false} />
  }>
    <OverviewMetrics items={metrics} label="Your personal workspace" />
    <div className="eba-overview__grid">
      <OverviewMyTasks userId={user.id} tasks={myTasks} error={taskError} />
      <OverviewCard title="Needs Attention" action={<Link href="/dashboard/projects?tab=assigned-to-me">View Projects</Link>}>
        {attentionResult.error ? <p role="status">Assigned tasks could not be loaded.</p> : !attention.length ? <p>No unfinished tasks assigned by CEO, Admin or HOD.</p> : <ul className="eba-overview__records">{attention.slice(0, 3).map((task) => <li key={`${task.record_type}:${task.task_id}`}><Link href="/dashboard/projects?tab=assigned-to-me">{task.title}<span>{taskStatusLabel(task.status)} · Assigned by {task.assigned_by_name ?? "management"}</span></Link></li>)}</ul>}
      </OverviewCard>
      <OverviewCard title="Upcoming Meetings" className="overview-meetings-card" action={meetings && !meetings.error ? <Link href="/dashboard/calendar" prefetch={false}>View All</Link> : undefined}>
        {meetings ? <><UpcomingMeetings initial={meetings} view="upcoming" />{meetings.error && <p role="status">Upcoming meetings are unavailable right now.</p>}</> : <p role="status">Calendar is not available for your account at this time.</p>}
      </OverviewCard>
      <OverviewCard title="Approvals" action={<Link href="/dashboard/approvals">View all</Link>}>
        {requestResult.error ? <p role="status">Your requests could not be loaded.</p> : !requestResult.data?.length ? <p>You have not submitted a request yet.</p> : <ul className="eba-overview__records">{requestResult.data.map((request) => <li key={request.id}><Link href={{ pathname: "/dashboard/approvals", query: { request: request.id } }} prefetch={false}>{request.title}<span>{approvalStatuses[request.status] ?? request.status} · {formatTimestamp(request.submitted_at)} WAT</span></Link></li>)}</ul>}
      </OverviewCard>
      <GamesOverview />
      <OverviewRecognition awards={recognition.awards} profiles={recognition.profiles} unavailable={recognition.unavailable} />
    </div>
  </DashboardShell>;
}

async function HodOverview({
  client,
  userId,
}: {
  client: Awaited<ReturnType<typeof requireHodDashboardAccess>>["client"];
  userId: string;
}) {
  const [unread, meetings, recognition, taskListResult, focusMeetings, attentionResult, reviewQueue, announcementResult, activeProjectsResult] = await Promise.all([
    client.rpc("connect_unread_counts"),
    loadOverviewMeetings(client, userId, "HOD"),
    loadRecognitionOverview(client),
    client.rpc("employee_project_list"),
    loadTodayFocusMeetings(client,userId,"HOD"),
    client.rpc("employee_overview_open_tasks"),
    client.from("approval_requests").select("id,title,request_type,department,requester_name,submitted_at,status", { count: "exact" })
      .eq("assigned_reviewer_id", userId).eq("status", "pending")
      .order("submitted_at", { ascending: false }).order("id").limit(3),
    client.rpc("announcement_history"),
    loadActiveAssignedProjects(client, userId, "HOD"),
  ]);
  const taskRows = Array.isArray(taskListResult.data) ? taskListResult.data as (FocusTask & { is_assignee?: boolean })[] : [];
  const assignedTasks = assignedHodTasks(taskRows);
  const ownTasks = ownHodTasks(taskRows, userId);
  const attentionRows = Array.isArray(attentionResult.data) ? attentionResult.data as (FocusTask & { assigned_by_role?: string })[] : [];
  const attentionTasks = receivedHodTasks(attentionRows, userId);
  const unreadRows: UnreadConversation[] = Array.isArray(unread.data) ? unread.data : [];
  const announcements = Array.isArray(announcementResult.data) ? announcementResult.data as AnnouncementHistoryEntry[] : [];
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
  return (
    <DashboardShell
      role="HOD"
      section="overview"
      unreadMessageCount={unread.error ? null : unreadRows.reduce((total, row) => total + Number(row.unread_count), 0)}
      greeting={<><h1 id="dashboard-welcome">Welcome to EBA Hub</h1><p>Your department workspace.</p></>}
      focus={<TodayFocus userId={userId} tasks={assignedTasks} taskError={Boolean(taskListResult.error)} meetings={focusMeetings.meetings} meetingsReady={focusMeetings.ready} />}
    >
      <OverviewMetrics items={metrics} columns={3} label="Your department workspace" />
      <div className="eba-overview__grid eba-overview__grid--hod">
        <OverviewCard
          title="Needs Attention"
          action={<Link href="/dashboard/projects?tab=assigned-to-me">View tasks</Link>}
        >
          {attentionResult.error ? <p role="status">Assigned tasks could not be loaded.</p> : !attentionTasks.length ? <p>No unfinished work has been assigned to you by management.</p> : <ul className="eba-overview__records">{attentionTasks.slice(0,3).map((task) => <li key={`${task.record_type}:${task.task_id}`}><Link href="/dashboard/projects?tab=assigned-to-me">{task.title}<span>{taskStatusLabel(task.status)} · Assigned by {task.assigned_by_name ?? "management"}</span></Link></li>)}</ul>}
        </OverviewCard>
        <OverviewMyTasks userId={userId} tasks={ownTasks} error={Boolean(taskListResult.error)} />
        <OverviewCard
          title="Upcoming Meetings"
          className="overview-meetings-card"
          action={
            <Link href="/dashboard/calendar" prefetch={false}>
              View All
            </Link>
          }
        >
          <UpcomingMeetings initial={meetings} view="upcoming" />
        </OverviewCard>
        <OverviewCard title="Announcements" action={<Link href="/dashboard/announcements">View all</Link>}>
          <AnnouncementHistoryPreview entries={announcements} error={Boolean(announcementResult.error)} />
        </OverviewCard>
        <GamesOverview />
        <OverviewRecognition
          awards={recognition.awards}
          profiles={recognition.profiles}
          unavailable={recognition.unavailable}
          action={<Link href="/dashboard/insights">Vote in Insights</Link>}
        />
      </div>
    </DashboardShell>
  );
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


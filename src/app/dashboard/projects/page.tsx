import { Suspense, type ReactNode } from "react";
import DashboardLoading from "../loading";
import Link from "next/link";
import { requireHodDashboardAccess } from "../access";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import { taskStatusLabel } from "../task-status";
import { departmentNames } from "../connect/model";
import { HodPlanEditor } from "./hod-plan-editor";
import { loadPlanAssignees, loadPlanSubmitters, type PlanSubmitter } from "./assignees";
import { EmployeeProjects, type EmployeeProjectPerson, type EmployeeProjectTask } from "./employee-projects";
import { SubmittedDepartmentPlans } from "./submitted-department-plans";
import { projectTaskCounts } from "./task-scope-model";

const departments = [
  ["graphics", "Graphics"],
  ["development", "Development"],
  ["communications", "Communications"],
  ["events", "Events"],
  ["marketing", "Marketing"],
  ["administration", "Administration"],
] as const;

const periods = ["week", "month", "year"] as const;
type Period = (typeof periods)[number];
type Query = Record<string, string | string[] | undefined>;
type ProjectTab = "my-tasks" | "assigned-to-me" | "department-plans" | "archive";
type ProjectCounts = { myTasks?: number; assignedToMe?: number };

function activeTab(value: Query["tab"]): ProjectTab {
  return value === "assigned-by-me" || value === "assigned-to-me" ? "assigned-to-me" : value === "department-plans" || value === "archive" ? value : "my-tasks";
}


function ProjectsFrame({ tab, query, children, counts }: { tab: ProjectTab; query: Query; children: ReactNode; counts?: ProjectCounts }) {
  const tabs: { id: ProjectTab; label: string }[] = [
    { id: "my-tasks", label: "My Tasks" },
    { id: "assigned-to-me", label: "Assigned to Me" },
    { id: "department-plans", label: "Department Plans" },
    { id: "archive", label: "Archive" },
  ];
  const hrefFor = (id: ProjectTab) => {
    const params = new URLSearchParams();
    for (const key of ["department", "period", "date"] as const) {
      const value = query[key];
      if (typeof value === "string") params.set(key, value);
    }
    if (id !== "my-tasks") params.set("tab", id);
    const search = params.toString();
    return `/dashboard/projects${search ? `?${search}` : ""}`;
  };
  return <div className="eba-projects-page">
    <header className="eba-projects-heading"><h1>Projects</h1><div id="eba-projects-heading-actions" /></header>
    <nav className="eba-projects-tabs" aria-label="Projects sections">
      {tabs.map((item) => <Link key={item.id} href={hrefFor(item.id)} aria-current={tab === item.id ? "page" : undefined}>{item.label}{counts && item.id === "my-tasks" && counts.myTasks !== undefined ? <span className="eba-projects-tabs__count" aria-label={`${counts.myTasks} tasks`}>{counts.myTasks}</span> : null}{counts && item.id === "assigned-to-me" && counts.assignedToMe !== undefined ? <span className="eba-projects-tabs__count" aria-label={`${counts.assignedToMe} tasks`}>{counts.assignedToMe}</span> : null}</Link>)}
    </nav>
    {children}
  </div>;
}

function EmployeeDepartmentPlans({ department, departmentLabel, departments: assigned, period, start, plans, ownPlan, error, userId, role, assignees = [], assigneesReady = false, submitters = {} }: {
  department: string | null; departmentLabel: string; departments: string[]; period: Period; start: string;
  plans: Plan[]; ownPlan: Plan | null; error: boolean; userId: string; role: "HOD" | "Employee";
  assignees?: Awaited<ReturnType<typeof loadPlanAssignees>>["people"]; assigneesReady?: boolean; submitters?: Record<string, PlanSubmitter>;
}) {
  return <section className="eba-project-plans" aria-labelledby="project-plans-heading">
    <div className="eba-project-plan-toolbar">
      <nav className="eba-plans__tabs" aria-label="Assigned departments">
        {assigned.map((key) => <Link key={key} href={{ pathname: "/dashboard/projects", query: { tab: "department-plans", department: key, period, date: start } }} aria-current={key === department ? "page" : undefined}>{departmentNames[key] ?? key}</Link>)}
      </nav>
      <form className="eba-plans__filters" action="/dashboard/projects">
        <input type="hidden" name="tab" value="department-plans" />
        {department && <input type="hidden" name="department" value={department} />}
        <label>Period<select name="period" defaultValue={period}><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option></select></label>
        <label>Date within period<input type="date" name="date" defaultValue={start} required /></label>
        <button type="submit">View plans</button>
      </form>
    </div>
    <p className="eba-project-period">{periodLabel(period, start)}</p>
    <h2 id="project-plans-heading">{department ? departmentLabel : "Choose a department"}</h2>
    {!department ? <p>Select an assigned department to create or view a plan.</p> : error ? <p role="alert">Department plans could not be loaded. Retry after checking account access.</p> : <>
      {plans.filter((plan) => plan.status === "submitted" && plan.created_by !== userId).map((plan) => <PlanCard key={plan.id} plan={plan} userId={userId} role={role} submitters={submitters} />)}
      {ownPlan?.status === "draft" ? <PlanCard plan={ownPlan} userId={userId} role={role} editor assignees={assignees} assigneesReady={role === "Employee" || assigneesReady} submitters={submitters} /> : ownPlan?.status === "submitted" ? <PlanCard plan={ownPlan} userId={userId} role={role} submitters={submitters} /> : <div className="eba-project-plan-empty"><p>No plan from you for this period yet.</p><HodPlanEditor department={department} period={period} periodStart={start} existing={null} assignees={assignees} assigneesReady={role === "Employee" || assigneesReady} role={role} userId={userId} /></div>}
    </>}
  </section>;
}

function PlanCard({ plan, userId, role, editor = false, assignees = [], assigneesReady = false, submitters = {} }: { plan: Plan; userId: string; role: "HOD" | "Employee" | "Admin"; editor?: boolean; assignees?: Awaited<ReturnType<typeof loadPlanAssignees>>["people"]; assigneesReady?: boolean; submitters?: Record<string, PlanSubmitter> }) {
  if (plan.status === "submitted") return <SubmittedDepartmentPlans plans={[plan]} submitters={submitters} />;
  return <article className="eba-plans__card">
    <div className="eba-plans__card-heading"><div><p className="eba-plans__eyebrow">Your draft</p><h3>{plan.title}</h3></div><span className="eba-plans__status">Draft</span></div>
    {plan.summary && <p className="eba-plans__summary">{plan.summary}</p>}
    {plan.department_plan_items?.length ? <ul className="eba-plans__items">{plan.department_plan_items.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.owner} · {item.due_date ?? "No due date"} · {taskStatusLabel(item.status)}</span>{item.completed_at && <small>Plan-author-reported completion evidence recorded {item.completed_at.slice(0, 10)} by {item.completed_by ?? "unknown"}. Not independently verified.</small>}{item.department_plan_item_completion_events?.length ? <small>Employee-reported completion: {item.department_plan_item_completion_events.at(-1)?.reported_at.slice(0, 10)}.</small> : null}</li>)}</ul> : <p>No work items yet.</p>}
    {plan.department_plan_attachments?.length ? <ul className="eba-plans__items">{plan.department_plan_attachments.map((attachment) => <li key={attachment.id}><a href={`/dashboard/projects/attachments/${attachment.id}`}>{attachment.filename}</a></li>)}</ul> : null}
    {editor && plan.created_by === userId && <HodPlanEditor department={plan.department} period={plan.period_kind} periodStart={plan.period_start} existing={plan} assignees={assignees} assigneesReady={assigneesReady} role={role} userId={userId} />}
  </article>;
}

function periodStart(value: Query["date"], period: Period) {
  const validFormat = typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value);
  const candidate = validFormat ? new Date(value + "T00:00:00Z") : null;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Lagos" }).format(new Date());
  const date =
    candidate &&
    !Number.isNaN(candidate.valueOf()) &&
    candidate.toISOString().slice(0, 10) === value
      ? candidate
      : new Date(today + "T00:00:00Z");

  if (period === "week") date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  if (period === "month") date.setUTCDate(1);
  if (period === "year") date.setUTCMonth(0, 1);
  return date.toISOString().slice(0, 10);
}

function selectedPlanId(value: Query["plan"]) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function periodLabel(period: Period, start: string) {
  const from = new Date(`${start}T00:00:00Z`);
  const to = new Date(from);
  if (period === "week") to.setUTCDate(to.getUTCDate() + 6);
  if (period === "month") to.setUTCMonth(to.getUTCMonth() + 1, 0);
  if (period === "year") return `${from.getUTCFullYear()}`;
  const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  if (from.getUTCMonth() === to.getUTCMonth() && from.getUTCFullYear() === to.getUTCFullYear()) {
    return `${from.getUTCDate()}–${to.getUTCDate()} ${formatter({ month: "long", year: "numeric" }).format(to)}`;
  }
  return `${formatter({ day: "numeric", month: "short" }).format(from)}–${formatter({ day: "numeric", month: "long", year: "numeric" }).format(to)}`;
}

type Plan = {
  id: string;
  department: string;
  period_kind: Period;
  period_start: string;
  title: string;
  summary: string;
  status: "draft" | "submitted";
  version: number;
  created_by: string | null;
  submitted_by?: string | null;
  department_plan_items: {
    id: string;
    title: string;
    owner: string;
    assignee_user_id: string | null;
    due_date: string | null;
    status: string;
    completed_at?: string | null;
    completed_by?: string | null;
    department_plan_item_completion_events?: { employee_id: string; reported_at: string }[];
  }[];
  department_plan_attachments: { id: string; filename: string }[];
};

export default function Projects({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <ProtectedProjects searchParams={searchParams} />
    </Suspense>
  );
}
async function ProtectedProjects({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const tab = activeTab(query.tab);
  const overview = await requireOverviewAccess();
  if (overview.role === "Employee") {
    const [taskResult, peopleResult, departmentResult] = await Promise.all([
      overview.client.rpc("employee_project_list"), overview.client.rpc("employee_project_people"),
      overview.client.from("staff_department_assignments").select("department").eq("user_id", overview.user.id),
    ]);
    const employeeTasks = (taskResult.data ?? []) as EmployeeProjectTask[];
    const counts = taskResult.error ? undefined : projectTaskCounts(employeeTasks, overview.user.id);
    if (query.assigned === "active") {
      return <ActiveAssignedProjectsPage client={overview.client} userId={overview.user.id} role="Employee" query={query} />;
    }
    const assignedDepartments = (departmentResult.data ?? []).map((row) => row.department).filter((key): key is string => departments.some(([department]) => department === key));
    if (tab === "department-plans") {
      const selected = assignedDepartments.includes(String(query.department)) ? String(query.department) : assignedDepartments[0] ?? null;
      const period = periods.find((key) => key === query.period) ?? "week";
      const start = periodStart(query.date, period);
      const planId = selectedPlanId(query.plan);
      let planQuery = selected ? overview.client.from("department_plans").select("id,title,summary,department,period_kind,period_start,status,version,created_by,submitted_by,department_plan_items(id,title,owner,assignee_user_id,due_date,status),department_plan_attachments(id,filename)").eq("department", selected).eq("period_kind", period).eq("period_start", start) : null;
      if (planQuery && planId) planQuery = planQuery.eq("id", planId);
      const result = planQuery ? await planQuery.order("id", { referencedTable: "department_plan_items" }) : null;
      const plans = (result?.data ?? []) as Plan[];
      const ownPlan = plans.find((plan) => plan.created_by === overview.user.id);
      const submitters = await loadPlanSubmitters(plans.map((plan) => plan.submitted_by ?? ""));
      const selectedLabel = departments.find(([key]) => key === selected)?.[1] ?? "Department";
      return <DashboardShell role="Employee" section="projects"><ProjectsFrame tab={tab} query={query} counts={counts}>
        <EmployeeDepartmentPlans department={selected} departmentLabel={selectedLabel} departments={assignedDepartments} period={period} start={start} plans={plans} ownPlan={ownPlan ?? null} error={Boolean(result?.error || departmentResult.error)} userId={overview.user.id} role="Employee" submitters={submitters} />
      </ProjectsFrame></DashboardShell>;
    }
    return <DashboardShell role="Employee" section="projects">
      <ProjectsFrame tab={tab} query={query} counts={counts}><EmployeeProjects
        initialTasks={employeeTasks}
        people={(peopleResult.data ?? []) as EmployeeProjectPerson[]}
        userId={overview.user.id}
        loadError={!!taskResult.error || !!peopleResult.error}
        role="Employee"
        activeView={tab === "assigned-to-me" ? "assigned-to-me" : tab === "archive" ? "archive" : "my-tasks"}
        initialArchiveScope={typeof query.archiveScope === "string" ? query.archiveScope : "all"}
      /></ProjectsFrame>
    </DashboardShell>;
  }
  const {
    client,
    role,
    user,
    departments: assignedDepartments,
  } = await requireHodDashboardAccess();
  const [assignmentTasks, assignmentPeople] = await Promise.all([
    client.rpc("employee_project_list"),
    client.rpc("employee_project_people"),
  ]);
  const taskRows = (assignmentTasks.data ?? []) as EmployeeProjectTask[];
  const counts = assignmentTasks.error ? undefined : projectTaskCounts(taskRows, user.id);
  const assignmentsPanel = <EmployeeProjects
    initialTasks={taskRows}
    people={(assignmentPeople.data ?? []) as EmployeeProjectPerson[]}
    userId={user.id}
    loadError={!!assignmentTasks.error || !!assignmentPeople.error}
    role={role}
    activeView={tab === "assigned-to-me" ? "assigned-to-me" : tab === "archive" ? "archive" : "my-tasks"}
    initialArchiveScope={typeof query.archiveScope === "string" ? query.archiveScope : "all"}
  />;

  if (role === "HOD") {
    if (query.assigned === "active") {
      return <ActiveAssignedProjectsPage client={client} userId={user.id} role={role} query={query} />;
    }
    if (tab === "department-plans") {
      const selected = typeof query.department === "string" && assignedDepartments.includes(query.department)
        ? query.department : assignedDepartments.length === 1 ? assignedDepartments[0] : null;
      const period = periods.find((key) => key === query.period) ?? "week";
      const start = periodStart(query.date, period);
      const planId = selectedPlanId(query.plan);
      let planQuery = selected ? client.from("department_plans")
        .select("id,title,summary,department,period_kind,period_start,status,version,created_by,submitted_by,submitted_at,department_plan_items(id,title,owner,assignee_user_id,due_date,status,completed_at,completed_by,department_plan_item_completion_events(employee_id,reported_at)),department_plan_attachments(id,filename)")
        .eq("department", selected).eq("period_kind", period).eq("period_start", start) : null;
      if (planQuery && planId) planQuery = planQuery.eq("id", planId);
      const result = planQuery ? await planQuery.order("id", { referencedTable: "department_plan_items" }).order("filename", { referencedTable: "department_plan_attachments" }) : null;
      const assignees = selected ? await loadPlanAssignees([selected]) : { ready: false, people: [] };
      const plans = (result?.data ?? []) as Plan[];
      const ownPlan = plans.find((plan) => plan.created_by === user.id) ?? null;
      const submitters = await loadPlanSubmitters(plans.map((plan) => plan.submitted_by ?? ""));
      return <DashboardShell role="HOD" section="projects"><ProjectsFrame tab={tab} query={query} counts={counts}>
        <EmployeeDepartmentPlans department={selected} departmentLabel={departmentNames[selected ?? ""] ?? "Department"} departments={assignedDepartments} period={period} start={start} plans={plans} ownPlan={ownPlan} error={Boolean(result?.error)} userId={user.id} role="HOD" assignees={assignees.people} assigneesReady={assignees.ready} submitters={submitters} />
      </ProjectsFrame></DashboardShell>;
    }
    return <DashboardShell role="HOD" section="projects"><ProjectsFrame tab={tab} query={query} counts={counts}><EmployeeProjects
      initialTasks={taskRows}
      people={(assignmentPeople.data ?? []) as EmployeeProjectPerson[]}
      userId={user.id} loadError={!!assignmentTasks.error || !!assignmentPeople.error} role="HOD"
      activeView={tab === "assigned-to-me" ? "assigned-to-me" : tab === "archive" ? "archive" : "my-tasks"}
      initialArchiveScope={typeof query.archiveScope === "string" ? query.archiveScope : "all"}
    /></ProjectsFrame></DashboardShell>;
  }
  if (query.assigned === "active") {
    return <ActiveAssignedProjectsPage client={client} userId={user.id} role={role} query={query} />;
  }
  if (tab !== "department-plans") {
    return <DashboardShell role={role} section="projects"><ProjectsFrame tab={tab} query={query} counts={counts}>{assignmentsPanel}</ProjectsFrame></DashboardShell>;
  }
  const [department, label] =
    departments.find(([key]) => key === query.department) ?? departments[0];
  const period = periods.find((key) => key === query.period) ?? "week";
  const start = periodStart(query.date, period);
  const planId = selectedPlanId(query.plan);
  let plansQuery = client
    .from("department_plans")
    .select(
      "id,title,summary,status,submitted_by,created_by,department,period_kind,period_start,department_plan_items(id,title,owner,due_date,status,department_plan_item_completion_events(employee_id,reported_at)), department_plan_attachments(id,filename)",
    )
    .eq("department", department)
    .eq("period_kind", period)
    .eq("period_start", start)
    .eq("status", "submitted");
  if (planId) plansQuery = plansQuery.eq("id", planId);
  const { data: selectedPlans, error } = await plansQuery
    .order("due_date", { referencedTable: "department_plan_items", nullsFirst: false })
    .order("id", { referencedTable: "department_plan_items" })
    .order("filename", { referencedTable: "department_plan_attachments" })
    .returns<Plan[]>();
  const submittedPlans = selectedPlans ?? [];
  const adminOwnPlanQuery = role === "Admin" && department === "administration"
    ? client.from("department_plans")
      .select("id,title,summary,department,period_kind,period_start,status,version,created_by,submitted_by,department_plan_items(id,title,owner,assignee_user_id,due_date,status,completed_at,completed_by,department_plan_item_completion_events(employee_id,reported_at)),department_plan_attachments(id,filename)")
      .eq("department", "administration").eq("period_kind", period).eq("period_start", start).eq("created_by", user.id).maybeSingle<Plan>()
    : Promise.resolve({ data: null, error: null });
  const [adminOwnPlanResult, adminAssignees] = role === "Admin" && department === "administration"
    ? await Promise.all([adminOwnPlanQuery, loadPlanAssignees(["administration"], true)])
    : [{ data: null, error: null }, { ready: false, people: [] }];
  const submitters = await loadPlanSubmitters(submittedPlans.map((plan) => plan.submitted_by ?? ""));

  return (
    <DashboardShell role={role} section="projects"><ProjectsFrame tab={tab} query={query} counts={counts}>
      <section className="eba-project-plans" aria-labelledby="department-plans-title">
        <h2 id="department-plans-title">Department plans</h2>
        <div className="eba-plans__controls">
          <p className="eba-plans__eyebrow" id="plan-departments">
            Departments
          </p>
          <nav aria-labelledby="plan-departments" className="eba-plans__tabs">
            {departments.map(([key, name]) => (
              <Link
                key={key}
                href={{
                  pathname: "/dashboard/projects",
                  query: { tab: "department-plans", department: key, period, date: start },
                }}
                aria-current={key === department ? "page" : undefined}
              >
                {name}
              </Link>
            ))}
          </nav>
          <form
            action="/dashboard/projects"
            className="eba-plans__filters"
            key={department + period + start}
          >
            <input type="hidden" name="tab" value="department-plans" />
            <input type="hidden" name="department" value={department} />
            <label>
              Period
              <select name="period" defaultValue={period}>
                <option value="week">Week</option>
                <option value="month">Month</option>
                <option value="year">Year</option>
              </select>
            </label>
            <label>
              Date within period
              <input type="date" name="date" defaultValue={start} required />
            </label>
            <button type="submit">
              View plan <span aria-hidden="true">→</span>
            </button>
          </form>
        </div>
        <p className="eba-project-period">{periodLabel(period, start)}</p>
        {error ? <p role="alert">Department plans could not be loaded.</p> : submittedPlans.length ? <SubmittedDepartmentPlans plans={submittedPlans} submitters={submitters} /> : <div className="eba-project-plan-empty"><p>No submitted plans for {label} in this period.</p></div>}
        {role === "Admin" && department === "administration" && !adminOwnPlanResult.error && !submittedPlans.some((plan) => plan.created_by === user.id) && <>
          {adminOwnPlanResult.data?.status === "draft" ? <PlanCard plan={adminOwnPlanResult.data} userId={user.id} role="Admin" editor assignees={adminAssignees.people} assigneesReady={adminAssignees.ready} submitters={submitters} /> :
            !adminOwnPlanResult.data ? <div className="eba-project-plan-empty"><p>No Administration plan from you for this period yet.</p><HodPlanEditor department="administration" period={period} periodStart={start} existing={null} assignees={adminAssignees.people} assigneesReady={adminAssignees.ready} role="Admin" userId={user.id} /></div> : null}
        </>}
        {role === "Admin" && department === "administration" && adminOwnPlanResult.error ? <p role="alert">Your Administration draft could not be loaded.</p> : null}
      </section>
      </ProjectsFrame></DashboardShell>
  );
}

async function ActiveAssignedProjectsPage({ client, userId, role, query }: {
  client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"];
  userId: string;
  role: "CEO" | "Admin" | "HOD" | "Employee";
  query: Query;
}) {
  const result = await client.from("department_plans")
    .select("id,title,summary,department,period_kind,period_start,status,submitted_by,department_plan_items!inner(id,title,owner,due_date,status),department_plan_attachments(id,filename)")
    .eq("status", "submitted")
    .eq("department_plan_items.assignee_user_id", userId)
    .in("department_plan_items.status", ["not_started", "in_progress", "blocked"])
    .order("period_start", { ascending: false }).order("id");
  const plans = (result.data ?? []) as unknown as Plan[];
  const submitters = await loadPlanSubmitters(plans.map((plan) => plan.submitted_by ?? ""));
  return <DashboardShell role={role} section="projects"><ProjectsFrame tab="department-plans" query={query}>
    <section className="eba-project-plans" aria-labelledby="active-assigned-projects-heading">
      <h2 id="active-assigned-projects-heading">Active projects assigned to you</h2>
      {result.error ? <p role="alert">Assigned projects could not be loaded. Retry after checking account access.</p>
        : plans.length ? <SubmittedDepartmentPlans plans={plans} submitters={submitters} />
          : <p>No active projects are assigned to you.</p>}
    </section>
  </ProjectsFrame></DashboardShell>;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
Module._extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, filename);
const auth = read("src", "lib", "staff-auth.ts");
const access = read("src", "app", "dashboard", "access.ts");
const signIn = read("src", "app", "sign-in", "actions.ts");
const shell = read("src", "app", "dashboard", "dashboard-shell.tsx");
const navigation = read("src", "app", "dashboard", "navigation.tsx");
const overview = read("src", "app", "dashboard", "page.tsx");
const settings = read("src", "app", "dashboard", "settings", "page.tsx");
const profileAccess = read("src", "lib", "account-profile", "server.ts");
const invitation = read("src", "app", "staff", "invitation", "api", "route.ts");
const calendarPage = read("src", "app", "dashboard", "calendar", "page.tsx");
const calendarServer = read("src", "app", "dashboard", "calendar", "server.ts");

test("Employee protected dashboard access rechecks verified email and active staff membership", () => {
  assert.match(auth, /getEmployeeDashboardAccess/);
  assert.match(auth, /if \(!user\.email_confirmed_at \|\| !user\.email/);
  assert.match(auth, /const role = await getActiveAccountRole\(client, user\)/);
  assert.match(auth, /getEmployeeCalendarAccess/);
  const employeeGate = auth.split("export async function getEmployeeDashboardAccess")[1].split("export async function getEmployeeCalendarAccess")[0];
  assert.doesNotMatch(employeeGate, /\.rpc\(|calendar_/);
  assert.match(auth, /\.eq\("status", "active"\)/);
  assert.match(profileAccess, /role === "Employee" && !data\.user\.email_confirmed_at/);
  assert.match(access, /requireEmployeeDashboardAccess/);
});

test("Employee runtime gate denies inactive, unverified and missing-prerequisite accounts", async () => {
  Module._extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, filename);
  const filename = path.join(root, "src/lib/staff-auth.ts"), original = Module._load;
  let membership = { role: "staff", status: "active" }, prerequisite = { data: true, error: null }, rpcCalls = 0;
  const client = {
    from: () => { const filters = {}; return { select() { return this; }, eq(key, value) { filters[key] = value; return this; }, maybeSingle: async () => ({ data: membership?.status === filters.status ? membership : null, error: null }) }; },
    rpc: async () => { rpcCalls++; return prerequisite; },
  };
  try {
    Module._load = function (request, ...args) {
      if (request === "next/headers") return { cookies: async () => ({}) };
      if (request === "./supabase-client") return { createSupabaseClient: () => client, staffSessionCookie: "fixture" };
      return original.call(this, request, ...args);
    };
    delete require.cache[filename];
    const { getEmployeeDashboardAccess, getEmployeeCalendarAccess } = require(filename);
    const verified = { id: "employee", email: "person@enibrand.com", email_confirmed_at: "confirmed" };
    assert.equal(await getEmployeeDashboardAccess(client, verified), "Employee");
    assert.equal(rpcCalls, 0, "core dashboard eligibility does not call calendar RPCs");
    prerequisite = { data: null, error: { code: "PGRST202" } };
    assert.equal(await getEmployeeDashboardAccess(client, verified), "Employee", "missing calendar setup does not block Overview, Tasks or Settings");
    assert.equal(await getEmployeeCalendarAccess(client, verified), null, "calendar stays unavailable when its helper is missing");
    assert.equal(rpcCalls, 1);
    prerequisite = { data: true, error: null };
    assert.equal(await getEmployeeCalendarAccess(client, verified), "Employee");
    membership = { role: "staff", status: "inactive" };
    assert.equal(await getEmployeeDashboardAccess(client, verified), null);
    membership = { role: "staff", status: "pending" };
    assert.equal(await getEmployeeDashboardAccess(client, verified), null, "pending invitations are not activated by dashboard access");
    membership = null;
    assert.equal(await getEmployeeDashboardAccess(client, verified), null);
    membership = { role: "staff", status: "active" };
    assert.equal(await getEmployeeDashboardAccess(client, { ...verified, email_confirmed_at: null }), null);
    assert.equal(await getEmployeeDashboardAccess(client, { ...verified, email: "person@example.com" }), null);
  } finally { Module._load = original; }
});

test("sign-in routes eligible Employees to Overview and clears unverified Employee sessions", () => {
  assert.match(signIn, /accountRole === "Employee" && !data\.user\.email_confirmed_at/);
  assert.match(signIn, /await clearStaffSession\(client\)/);
  assert.match(signIn, /redirect\(dashboardRole \? "\/dashboard" : "\/account\/profile"\)/);
  assert.match(signIn, /getEmployeeDashboardAccess\(client, data\.user\)/);
  assert.match(access, /getEmployeeDashboardAccess\(client, data\.user\)/);
});

test("pending invitations cannot enter the dashboard before verified acceptance activates membership", () => {
  assert.match(auth, /\.eq\("status", "active"\)/);
  assert.match(invitation, /verifyOtp\(\{token_hash:data\.token_hash,type:data\.type\}\)/);
  assert.match(invitation, /email_confirmed_at/);
  assert.match(invitation, /staffRPC\("accept",identity\.user\.id/);
  assert.match(invitation, /finally\{await clearStaffSession\(client,inviteCookie\)\}/);
  assert.match(signIn, /if \(!accountRole\) return signInError/);
});

test("Employee module access is role-scoped and Approvals routes to own requests", () => {
  assert.match(access, /const role = await getStaffRole\(client, data\.user\)/);
  assert.match(access, /if \(!role\) redirect\("\/sign-in"\)/);
  assert.match(access, /const hod = await getHodDashboardAccess\(client, data\.user\)/);
  assert.match(access, /if \(!hod\) redirect\("\/sign-in"\)/);
  assert.match(navigation, /role === "Employee".*overview.*announcements.*projects.*approvals.*connect.*insights.*games.*settings/);
  assert.match(read("src", "app", "dashboard", "approvals", "page.tsx"), /access\.role === "Employee"[\s\S]*?redirect\("\/dashboard\/requests"/);
});

test("Employee Overview avoids unscoped data, inventing counts, and unfinished module links", () => {
  const employeeOverview = overview.split("async function EmployeeOverview")[1].split("async function HodOverview")[0];
  assert.match(employeeOverview, /client\.rpc\("employee_project_list"\)/);
  assert.match(employeeOverview, /getEmployeeCalendarAccess\(client, user\)/);
  assert.match(employeeOverview, /\.eq\("requester_id", user\.id\)/);
  assert.match(read("src", "app", "dashboard", "overview-my-tasks.tsx"), /No unfinished tasks assigned to you/);
  assert.match(employeeOverview, /<OverviewMetrics items=\{metrics\} label="Your personal workspace"/);
  assert.match(employeeOverview, /label: "Assigned Tasks"[\s\S]*label: "Unread Messages"[\s\S]*label: "Completed"[\s\S]*label: "Approvals"/);
  assert.match(read("src", "app", "dashboard", "today-focus.tsx"), /Today’s Focus/);
  assert.match(employeeOverview, /<OverviewPriorityWork userId=\{user\.id\} tasks=\{priorityWork\}/);
  assert.doesNotMatch(employeeOverview, /title="Needs Attention"|OverviewMyTasks/);
  assert.match(employeeOverview, /employeeOverviewTaskBuckets\(projectRows, attentionRows, user\.id, lagosToday\(\)\)/);
  assert.match(employeeOverview, /<OverviewCard title="Approvals"/);
  assert.match(employeeOverview, /<OverviewRecognition/);
  assert.doesNotMatch(employeeOverview, /EmployeeMonthVoteCard|Employee of the Month nominations|Voting is not available yet/);
  assert.doesNotMatch(employeeOverview, /Recent Completion Reports/);
  assert.doesNotMatch(employeeOverview, /label: "Blocked"|href="\/dashboard\/(clients|insights)/);
  assert.doesNotMatch(employeeOverview, /migrations|setupMessage|calendar_employee_access/);
  assert.match(read("src", "app", "dashboard", "task-status.ts"), /blocked: "Needs attention"/);
  const metricComponent = read("src", "app", "dashboard", "overview-card.tsx");
  const css = read("src", "app", "dashboard", "dashboard.css");
  assert.match(metricComponent, /className="eba-overview__tiles"/);
  assert.match(metricComponent, /className="eba-overview__tile"/);
  assert.match(metricComponent, /<h2>\{item\.label\}<\/h2><p className="eba-overview__count">\{item\.value\}<\/p>/);
  assert.doesNotMatch(metricComponent, /item\.description/);
  assert.match(css, /\.eba-overview__tiles\s*\{\s*position: static;\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.eba-overview__tile \{[\s\S]*?height: 5\.625rem;[\s\S]*?padding: 0\.45rem 0\.9rem;/);
  assert.doesNotMatch(css.slice(css.indexOf(".eba-overview__tile {"), css.indexOf(".eba-overview__tile > svg")), /min-height/);
  assert.match(css, /\.eba-overview__tile\{height:auto\}/);
  assert.doesNotMatch(css, /data-role="employee"[^\n]*eba-overview__tile/);
  assert.match(read("src", "app", "dashboard", "projects", "employee-projects.tsx"), /value=\{task\.status\}/);
  assert.match(read("src", "app", "dashboard", "projects", "page.tsx"), /taskStatusLabel\(item\.status\)/);
});

test("Employee Overview separates actual RPC task rows by assignee, author and trusted provenance", () => {
  const { employeeOverviewTaskBuckets } = require(path.join(root, "src/app/dashboard/employee-overview-model.ts"));
  const person = "employee-1";
  const row = (task_id, assigned_by_user_id, assigned_by_role, status = "in_progress", is_assignee = true, assignee_user_id = person) => ({
    task_id, record_type: "employee_task", title: task_id, due_date: null, status, assigned_by_user_id,
    assigned_by_name: assigned_by_user_id, assigned_by_role, assignee_user_id, is_assignee,
  });
  const projectRows = [
    row("self", person, "staff"),
    row("self", person, "staff"),
    row("management", "admin-1", "admin"),
    row("management", "admin-1", "admin"),
    row("complete", "hod-1", "hod", "completed"),
    row("unknown-assigner", null, null),
    row("other-assignee", "ceo-1", "ceo", "in_progress", true, "employee-2"),
  ];
  const attentionRpcRows = [
    row("self", person, "hod"),
    row("management", "admin-1", "admin"),
    row("management", "admin-1", "admin"),
    row("complete", "hod-1", "hod", "completed"),
    row("unknown-assigner", null, null),
    row("missing-id", null, "ceo"),
    row("unknown-role", "former-manager", null),
    row("employee-assigned", "employee-2", "staff"),
  ];
  const buckets = employeeOverviewTaskBuckets(projectRows, attentionRpcRows, person, "2026-12-18");
  assert.deepEqual(buckets.myTasks.map(task => task.task_id), ["self"]);
  assert.deepEqual(buckets.needsAttention.map(task => task.task_id), ["management"]);
  assert.equal(buckets.needsAttention.some(task => buckets.myTasks.some(own => own.task_id === task.task_id && own.record_type === task.record_type)), false);

  const rpc = read("supabase", "migrations", "20261218000200_task_assignment_completion_updates.sql");
  const start = rpc.indexOf("create or replace function public.employee_overview_open_tasks()");
  const end = rpc.indexOf("revoke all on function public.employee_overview_open_tasks()", start);
  const definition = rpc.slice(start, end);
  assert.match(definition, /returns table\(task_id uuid,record_type text,title text,due_date date,status text,\s*assigned_by_user_id uuid,assigned_by_name text,assigned_by_role text\)/);
  assert.match(definition, /t\.assignee_user_id=person and t\.status<>'completed' and t\.assigned_by is distinct from person/);
  assert.match(definition, /t\.assigned_by_role in\('ceo','admin','hod'\)/);
  assert.match(definition, /public\.department_plan_items/);
  assert.match(definition, /public\.employee_project_tasks/);
  assert.doesNotMatch(definition, /hub_notifications|connect_messages/);
});

test("Employee shell exposes account settings and logout without executive widgets", () => {
  assert.match(shell, /<NotificationBell role=\{role\}/);
  const notificationData=read("src", "app", "dashboard", "notifications", "data.ts");
  assert.match(notificationData, /approval_id/);
  assert.match(notificationData, /decisionLabel/);
  assert.match(shell, /<AnnouncementPrompt\s*\/>/);
  assert.match(shell, /<EbaAssistant role=\{role\} userId=\{userId\} section=\{section\} employeeCalendarAvailable=\{employeeCalendarAvailable\} employeeCalendarAvailablePromise=\{employeeCalendarAvailablePromise\}\/>/);
  assert.match(shell, /className="eba-dashboard__logout-form"><LogoutControl\s*\/>/);
  assert.match(read("src", "app", "dashboard", "logout-control.tsx"), /aria-label="Sign out"/);
  assert.match(shell, /sidebarAccount=\{<Suspense[\s\S]*?<DashboardAccount role=\{role\} actor=/);
  assert.match(read("src", "app", "sign-in", "actions.ts"), /export async function signOutStaff\(\)[\s\S]*?clearStaffSession\(client\)[\s\S]*?redirect\("\/sign-in"\)/);
  assert.match(settings, /const personalSections: SettingsSection\[\] = \["profile", "appearance", "security", "notifications"\]/);
  assert.match(settings, /const sections = canManageWorkspace \? \[\.\.\.personalSections, "integrations", "staff"\] as SettingsSection\[\] : personalSections/);
  assert.match(settings, /section === "profile" && <AccountProfileForm \/>/);
  const notificationAction = read("src", "app", "dashboard", "notifications", "actions.ts");
  assert.match(notificationAction, /requireOverviewAccess/);
  assert.match(notificationAction, /\.eq\("recipient_id", user\.id\)/);
  assert.match(read("supabase", "migrations", "20261216000200_calendar_employee_hod_meetings.sql"), /Mark own authorized alerts read[\s\S]*?employee_calendar_member/);
});

test("existing executive and HOD role mapping and dashboard gates remain intact", () => {
  assert.match(auth, /ceo: "CEO", admin: "Admin", staff: "Employee", hod: "HOD"/);
  assert.match(auth, /role === "CEO" \|\| role === "Admin" \? role : null/);
  assert.match(access, /export async function requireHodDashboardAccess\(\)/);
  assert.match(access, /export async function requireDashboardAccess\(\)/);
  assert.match(overview, /if \(role === "HOD"\)/);
});

test("calendar remains fail-closed for Employees until its own prerequisites pass", () => {
  assert.match(auth, /export async function getEmployeeCalendarAccess/);
  assert.match(calendarPage, /getEmployeeCalendarAccess\(client, user\)/);
  assert.match(calendarPage, /Calendar is temporarily unavailable for this account/);
  assert.match(calendarServer, /getEmployeeCalendarAccess\(client, data\.user\)/);
  assert.match(navigation, /employeeCalendarAvailable = false/);
  assert.match(navigation, /key === "calendar" && employeeCalendarAvailable/);
  assert.match(read("src", "app", "dashboard", "dashboard-shell.tsx"), /getEmployeeCalendarAccess/);
});

test("profile and help text no longer claim Employee/HOD dashboards are unreleased", () => {
  const profilePage = read("src", "app", "account", "profile", "page.tsx");
  const inviteForm = read("src", "app", "staff", "invitation", "invitation-form.tsx");
  const assistant = read("src", "app", "dashboard", "assistant", "assistant.tsx");
  const staffAccess = read("src", "app", "dashboard", "settings", "staff-access-card.tsx");
  const meetingVisibility = read("src", "app", "dashboard", "calendar", "meeting-visibility.tsx");
  for (const text of [profilePage, inviteForm, assistant, staffAccess, meetingVisibility]) assert.doesNotMatch(text, /Employee(?: and HOD)? dashboards are not released|Employee dashboards remain unavailable|HOD and employee dashboards remain unconfigured/);
  assert.match(inviteForm, /After acceptance, your dashboard opens/);
});

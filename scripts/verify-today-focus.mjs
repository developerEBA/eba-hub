import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, filename);
const focus = require(path.join(root, "src/app/dashboard/today-focus-model.ts"));
const employeeOverview = require(path.join(root, "src/app/dashboard/employee-overview-model.ts"));
const hodOverview = require(path.join(root, "src/app/dashboard/hod-overview-model.ts"));
const calendar = require(path.join(root, "src/app/dashboard/calendar/model.ts"));
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

const employeeId = "12345678-1234-4234-8234-123456789abc";
const task = (id, changes = {}) => ({
  task_id: id, record_type: "employee_task", title: id, due_date: null, status: "not_started",
  assigned_by_user_id: "management", assigned_by_name: "Manager", assigned_by_role: "hod", ...changes,
});

test("Lagos day boundary changes at local midnight, including UTC date rollover", () => {
  assert.equal(focus.lagosToday(new Date("2026-12-16T22:59:59.000Z")), "2026-12-16");
  assert.equal(focus.lagosToday(new Date("2026-12-16T23:00:00.000Z")), "2026-12-17");
});

test("Employee Needs Attention trusts recorded assigner role, excludes self and colleague assignments, and sorts overdue first", () => {
  const rows = [
    task("employee-assigner", { assigned_by_user_id: "other", assigned_by_role: "staff", due_date: "2026-12-16" }),
    task("self", { assigned_by_user_id: employeeId, assigned_by_role: "hod", due_date: "2026-12-15" }),
    task("completed", { status: "completed", due_date: "2026-12-15" }),
    task("today", { record_type: "department_plan", assigned_by_role: "ceo", due_date: "2026-12-17", status: "in_progress" }),
    task("overdue", { assigned_by_role: "admin", due_date: "2026-12-10", status: "blocked" }),
    task("unknown-history", { assigned_by_role: null, due_date: "2026-12-11" }),
  ];
  assert.deepEqual(focus.employeeNeedsAttention(rows, employeeId, "2026-12-17").map((row) => row.task_id), ["overdue", "today"]);
});

test("management-only Needs Attention does not remove personal tasks from Today’s Focus", () => {
  const rows = [
    task("personal", { assigned_by_user_id: employeeId, assignee_user_id: employeeId, is_assignee: true, due_date: "2026-12-17" }),
    task("received", { assigned_by_user_id: "manager", assignee_user_id: employeeId, is_assignee: true, due_date: "2026-12-17" }),
  ];
  const buckets = employeeOverview.employeeOverviewTaskBuckets(rows, [], employeeId, "2026-12-17");
  assert.deepEqual(buckets.myTasks.map(row => row.task_id), ["personal"]);
  assert.deepEqual(buckets.needsAttention, []);
  assert.deepEqual(focus.tasksForTodayFocus(buckets.assignedToEmployee, [], "2026-12-17").map(row => row.task_id), ["personal", "received"]);
});

test("Admin self-assigned project and plan tasks stay visible in Today’s Focus across all dashboard roles", () => {
  const adminId = "admin-123";
  const rows = [
    task("admin-self", { record_type: "employee_task", assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-17" }),
    task("admin-plan-self", { record_type: "department_plan", assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-17", status: "in_progress" }),
    task("assigned-by-manager", { assignee_user_id: adminId, assigned_by_user_id: "hod-456", is_assignee: true, due_date: "2026-12-17" }),
    task("complete", { assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-17", status: "completed" }),
    task("future", { assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-18" }),
    task("not-assignee", { assignee_user_id: "other-user", assigned_by_user_id: adminId, is_assignee: false, due_date: "2026-12-17" }),
  ];
  const duplicateRows = [...rows, rows[0]];
  const roleTasks = {
    CEO: focus.todayFocusAssignedTasks(duplicateRows),
    Admin: focus.todayFocusAssignedTasks(duplicateRows),
    HOD: hodOverview.assignedHodTasks(duplicateRows),
    Employee: employeeOverview.employeeOverviewTaskBuckets(duplicateRows, [], adminId, "2026-12-17").assignedToEmployee,
  };
  for (const [role, scoped] of Object.entries(roleTasks)) {
    const visible = focus.tasksForTodayFocus(scoped, [], "2026-12-17");
    assert.deepEqual(visible.map(row => row.task_id), ["admin-plan-self", "admin-self", "assigned-by-manager"], `${role} receives deduplicated assigned work`);
  }
});

test("Today Focus includes overdue and due-today work, supports extra tasks without changing due dates, and drops completed tasks", () => {
  const rows = [
    task("later", { due_date: "2026-12-20" }),
    task("today", { due_date: "2026-12-17" }),
    task("overdue", { due_date: "2026-12-16" }),
    task("no-date"),
    task("done", { status: "completed", due_date: "2026-12-16" }),
  ];
  const selected = ["employee_task:later", "employee_task:no-date"];
  assert.deepEqual(focus.tasksForTodayFocus(rows, selected, "2026-12-17").map((row) => row.task_id), ["overdue", "today", "later", "no-date"]);
  assert.deepEqual(focus.additionalFocusCandidates(rows, [], "2026-12-17").map((row) => row.task_id), ["later", "no-date"]);
  assert.equal(rows[0].due_date, "2026-12-20", "focus selection leaves the task due date unchanged");
});

test("Today Focus caps combined entries at two and prioritizes ongoing/imminent meetings, overdue work, then due-today work", () => {
  const now = new Date("2026-12-17T10:00:00.000Z");
  const meetings = [
    { id: "later", title: "Later", starts_at: "2026-12-17T15:00:00.000Z", ends_at: "2026-12-17T15:30:00.000Z", status: "scheduled" },
    { id: "soon", title: "Soon", starts_at: "2026-12-17T10:20:00.000Z", ends_at: "2026-12-17T11:00:00.000Z", status: "scheduled" },
    { id: "ongoing", title: "Ongoing", starts_at: "2026-12-17T09:30:00.000Z", ends_at: "2026-12-17T10:30:00.000Z", status: "scheduled" },
  ];
  const tasks = [
    task("today", { due_date: "2026-12-17" }),
    task("overdue", { due_date: "2026-12-16" }),
  ];
  const selected = focus.prioritizeTodayEntries(meetings, tasks, now, "2026-12-17");
  assert.deepEqual(selected.map((entry) => entry.kind === "meeting" ? entry.meeting.id : entry.task.task_id), ["ongoing", "soon"]);
  assert.equal(selected.length, 2);
  const tasksOnly = focus.prioritizeTodayEntries([], tasks, now, "2026-12-17");
  assert.deepEqual(tasksOnly.map((entry) => entry.kind === "task" ? entry.task.task_id : "meeting"), ["overdue", "today"]);
});

test("Overview progress uses the full today task set, counts completed work, and ignores non-completion statuses", () => {
  const rows = [
    task("complete-today", { status: "completed", due_date: "2026-12-17" }),
    task("open-today", { status: "in_progress", due_date: "2026-12-17" }),
    task("overdue", { status: "blocked", due_date: "2026-12-16" }),
    task("selected-future", { status: "not_started", due_date: "2026-12-22" }),
    task("old-completed", { status: "completed", due_date: "2026-12-10" }),
  ];
  assert.deepEqual(focus.taskSetProgress(rows, ["employee_task:selected-future"], "2026-12-17"), { completed: 1, total: 4 });
});

test("Today Focus meeting state includes ongoing and upcoming meetings, excludes ended and cancelled, and uses Lagos day boundaries", () => {
  const now = new Date("2026-12-16T23:15:00.000Z"); // 00:15 WAT on Dec 17
  const base = { status: "scheduled", starts_at: "2026-12-16T23:10:00.000Z", ends_at: "2026-12-17T00:00:00.000Z" };
  assert.equal(calendar.isUnendedMeetingToday(base, now), true);
  assert.equal(calendar.isUnendedMeetingToday({ ...base, starts_at: "2026-12-17T01:00:00.000Z", ends_at: "2026-12-17T02:00:00.000Z" }, now), true);
  assert.equal(calendar.isUnendedMeetingToday({ ...base, ends_at: "2026-12-16T23:14:59.000Z" }, now), false);
  assert.equal(calendar.isUnendedMeetingToday({ ...base, status: "cancelled" }, now), false);
  assert.equal(calendar.viewRange("today", now).start, "2026-12-17");
});

test("Employee Project presentation hides recipient assignment, keeps evidence collapsed, and scopes compact CSS away from plan cards", () => {
  const ui = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  const css = read("src", "app", "dashboard", "dashboard.css");
  assert.match(ui, /role !== "Employee" && <button[\s\S]*?Assign task<\/button>/);
  assert.match(ui, /role === "Employee" \? <input type="hidden" name="assigneeId"/);
  assert.match(ui, /Plan-author-reported completion evidence/);
  assert.match(ui, /Employee-reported completion/);
  assert.match(ui, /className="eba-project-task-row"/);
  assert.match(css, /\.eba-employee-projects \.eba-project-group/);
  assert.match(css, /\.eba-project-task-row \{/);
  assert.doesNotMatch(css.slice(css.indexOf("Compact task rows")), /\.eba-plans__card\s*\{/);
});

test("Forward migration captures new assignment-time roles and does not guess historical roles", () => {
  const sql = read("supabase", "migrations", "20261217000900_projects_provenance_and_today_focus.sql");
  const preflight = read("supabase", "checks", "projects_provenance_today_focus_preflight.sql");
  const verify = read("supabase", "checks", "projects_provenance_today_focus_verification.sql");
  assert.match(sql, /department_plan_items add column if not exists assigned_by_role text/);
  assert.match(sql, /employee_project_tasks add column if not exists assigned_by_role text/);
  assert.match(sql, /new\.assigned_by_role:=actor_role/);
  assert.match(sql, /actor_role='staff' and p_assignee is distinct from person/);
  assert.match(sql, /task\.assignee_user_id is distinct from person or task\.assignee_user_id is distinct from p_assignee/);
  assert.match(sql, /create or replace function public\.employee_overview_open_tasks\(\)/);
  assert.match(sql, /actor_role='staff' and eba_private\.employee_task_completion_access\(t\.id\)/);
  assert.match(sql, /actor_role='hod' and eba_private\.hod_in_department\(person,p\.department\)/);
  assert.doesNotMatch(sql, /update public\.(employee_project_tasks|department_plan_items) set assigned_by_role/);
  assert.match(preflight, /current memberships are NOT evidence of the role held at assignment time/i);
  assert.match(verify, /rows_with_unknown_historical_assigner_role/);
});

test("Daily meeting endpoint rechecks calendar membership and loads the full scoped day instead of Overview preview data", () => {
  const route = read("src", "app", "dashboard", "focus", "meetings", "route.ts");
  const server = read("src", "app", "dashboard", "calendar", "server.ts");
  const ui = read("src", "app", "dashboard", "today-focus.tsx");
  assert.match(route, /calendarAuth\(\)/);
  assert.match(route, /loadTodayFocusMeetings\(auth\.client, auth\.user\.id, auth\.role\)/);
  assert.match(server, /viewRange\("today",now\)/);
  assert.match(server, /\.gt\("ends_at",now\.toISOString\(\)\)/);
  assert.match(server, /query=kind==="organizer"\?query\.eq\("organizer_id",userId\):query\.contains\("attendee_ids",\[userId\]\)/);
  assert.match(server, /Calendar visibility is not evidence that the signed-in person is/);
  assert.match(server, /Promise\.all\(\[pageFor\(columns,from,"organizer"\),pageFor\(columns,from,"attendee"\)\]\)/);
  assert.match(server, /for\(let from=0;;from\+=limit\)/);
  assert.match(ui, /fetch\("\/dashboard\/focus\/meetings"/);
  assert.match(ui, /meetPresentation\(meeting, now\)/);
});

test("shared Overview exposes compact focus and a role-scoped My Tasks progress card below the tiles", () => {
  const page = read("src", "app", "dashboard", "page.tsx");
  const focusUi = read("src", "app", "dashboard", "today-focus.tsx");
  const model = read("src", "app", "dashboard", "today-focus-model.ts");
  const taskUi = read("src", "app", "dashboard", "overview-my-tasks.tsx");
  const css = read("src", "app", "dashboard", "dashboard.css");
  const focusRefresh = read("src", "app", "dashboard", "today-focus-refresh.ts");
  const projectTasks = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  const planEditor = read("src", "app", "dashboard", "projects", "hod-plan-editor.tsx");
  assert.match(page, /client\.rpc\("employee_project_list"\)/);
  assert.match(model, /\.slice\(0, 2\)/);
  assert.match(focusUi, /href="#overview-my-tasks">View today’s work/);
  assert.match(taskUi, /OverviewMyTasks/);
  assert.match(taskUi, /of \{total\} tasks completed/);
  assert.match(taskUi, /active\.slice\(0, 3\)/);
  assert.match(taskUi, /href="\/dashboard\/projects\?tab=my-tasks">View all tasks/);
  assert.doesNotMatch(taskUi, /overview-my-tasks__picker|dueLabel|Due \$\{/);
  assert.match(read("src", "app", "dashboard", "projects", "today-task-selector.tsx"), /Choose extra tasks for Today’s Focus/);
  assert.match(css, /\.eba-today-focus \{ min-width:0; max-height:none; overflow:visible; \}/);
  assert.match(css, /\.overview-my-tasks__list > li/);
  assert.match(css, /@media \(max-width:48rem\)[\s\S]*?\.overview-my-tasks__list > li/);
  assert.match(css, /\.eba-overview__tiles \{[\s\S]*?position: static;[\s\S]*?margin: \.5rem 0/);
  assert.doesNotMatch(css.slice(css.indexOf(".eba-overview__tiles {"), css.indexOf(".eba-overview__grid {")), /margin:\s*-/);
  assert.match(read("src", "app", "dashboard", "dashboard-frame.tsx"), /overview-title">[\s\S]*?overview-side">\s*\{focus\}/);
  assert.match(css, /overview-layout \{\s*width:100%;\s*grid-template-columns:minmax\(0,1fr\) minmax\(15rem,22rem\);\s*column-gap:1\.5rem/);
  assert.match(css, /\.eba-dashboard__banner \{\s*grid-template-columns: minmax\(0, 1fr\);\s*align-items: stretch;/);
  assert.match(css, /\.eba-dashboard\[data-section="overview"\] \.eba-dashboard__overview-layout \{\s*width:100%;/);
  assert.match(css, /overview-side \{ align-self:start; justify-items:end; \}/);
  assert.match(css, /overview-side \.eba-overview__focus \{ width:100%; max-width:22rem; justify-self:end; \}/);
  assert.match(page, /<div className="eba-overview__grid">\s*<OverviewMyTasks/);
  assert.doesNotMatch(focusUi, /entry\.task\.due_date\}|taskStatusLabel|"Task"|Overdue/);
  assert.match(focusUi, /entry\.task\.can_update === true[\s\S]*?type="checkbox"[\s\S]*?onChange=\{\(\) => void completeTask\(entry\.task\)\}/);
  assert.match(focusUi, /fetch\("\/dashboard\/projects\/api"[\s\S]*?action: "update_status"[\s\S]*?status: "completed"/);
  assert.match(focusUi, /router\.refresh\(\)/);
  assert.match(focusRefresh, /localStorage\.setItem/);
  assert.match(focusRefresh, /storage/);
  assert.match(projectTasks, /announceTodayFocusTaskChange\(userId\)/);
  assert.match(planEditor, /announceTodayFocusTaskChange\(userId\)/);
  assert.match(focusUi, /#task-\$\{entry\.task\.task_id\}/);
  assert.match(focusUi, /setTaskErrors\([\s\S]*?role="status"/);
  assert.match(focusUi, /entry\.task\.can_update === true[\s\S]*?: <span className="eba-today-focus__readonly"/);
  assert.match(focusUi, /entry-copy"><Link[^>]*>\{meeting\.title\}<\/Link><span>\{clock\.format/);
  assert.doesNotMatch(focusUi, /meetingsUnavailableMessage|Calendar is not available for your account at this time/);
  assert.match(css, /\.eba-today-focus__entry \{[^}]*?grid-template-columns:auto minmax\(0,1fr\)[^}]*?\}/);
  assert.doesNotMatch(css.slice(css.indexOf(".eba-today-focus__entry {"), css.indexOf(".eba-today-focus__entry--meeting")), /border:|background:/);
  assert.match(css, /\.eba-today-focus__entry-copy > a \{[^}]*?font-size:13px/);
});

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
  assert.deepEqual(focus.tasksForTodayFocus(buckets.assignedToEmployee, "2026-12-17").map(row => row.task_id), ["personal", "received"]);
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
    const visible = focus.tasksForTodayFocus(scoped, "2026-12-17");
    assert.deepEqual(visible.map(row => row.task_id), ["admin-plan-self", "admin-self", "assigned-by-manager", "future"], `${role} receives all deduplicated unfinished assigned work`);
  }
});

test("Priority Work combines and deduplicates all current assignee task types with management assignments", () => {
  const adminId = "admin-123";
  const rows = [
    task("personal", { assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-18" }),
    task("administration-plan", { record_type: "department_plan", assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, due_date: "2026-12-17" }),
    task("management-overdue", { assignee_user_id: adminId, assigned_by_user_id: "ceo-1", assigned_by_name: "CEO", assigned_by_role: "ceo", is_assignee: true, status: "blocked", due_date: "2026-12-16" }),
    task("completed", { assignee_user_id: adminId, assigned_by_user_id: adminId, is_assignee: true, status: "completed" }),
    task("assigned-by-me", { assignee_user_id: "employee-1", assigned_by_user_id: adminId, is_assignee: false }),
  ];
  const assigned = focus.todayFocusAssignedTasks(rows);
  const priority = focus.priorityWorkTasks(assigned, [rows[2], { ...rows[2] }], adminId, "2026-12-17");
  assert.deepEqual(priority.map(row => row.task_id), ["management-overdue", "administration-plan", "personal", "completed"]);
  assert.equal(priority.filter(row => row.status !== "completed").length, 3, "open summary count matches visible open work");
  assert.equal(priority.filter(row => row.status === "completed").length, 1, "completed tasks share the progress denominator");
  const employeeBuckets = employeeOverview.employeeOverviewTaskBuckets(rows, [rows[2]], adminId, "2026-12-17");
  const hodPriority = focus.priorityWorkTasks(hodOverview.assignedHodTasks(rows), [rows[2]], adminId, "2026-12-17");
  assert.deepEqual(employeeBuckets.priorityWork.map(row => row.task_id), priority.map(row => row.task_id));
  assert.deepEqual(hodPriority.map(row => row.task_id), priority.map(row => row.task_id));
});

test("Today Focus includes every unfinished task, orders overdue through undated, and drops completed tasks", () => {
  const rows = [
    task("later", { due_date: "2026-12-20" }),
    task("today", { due_date: "2026-12-17" }),
    task("overdue", { due_date: "2026-12-16" }),
    task("no-date"),
    task("done", { status: "completed", due_date: "2026-12-16" }),
  ];
  assert.deepEqual(focus.tasksForTodayFocus(rows, "2026-12-17").map((row) => row.task_id), ["overdue", "today", "later", "no-date"]);
  assert.deepEqual(focus.tasksForTodayFocus(rows, "2026-12-17").slice(0, 2).map((row) => row.task_id), ["overdue", "today"]);
  assert.equal(rows[0].due_date, "2026-12-20");
});

test("Overview uses the Projects assignee identity for self-assigned executive tasks", () => {
  const adminId = "admin-123";
  const rows = [
    { ...task("admin-plan", { status: "not_started" }), is_assignee: false, assignee_user_id: adminId, assigned_by_user_id: adminId },
    { ...task("other-person", { status: "not_started" }), is_assignee: true, assignee_user_id: employeeId, assigned_by_user_id: adminId },
  ];
  assert.deepEqual(focus.todayFocusAssignedTasks(rows, adminId).map((row) => row.task_id), ["admin-plan"]);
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
  assert.match(ui, /taskDateLabel\(task\.due_date\)/);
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

test("shared Overview combines task panels into Priority Work without separate Needs Attention or Pending Approvals panels", () => {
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
  assert.match(focusUi, /href="#overview-priority-work">View today’s work/);
  assert.match(taskUi, /OverviewPriorityWork/);
  assert.match(taskUi, /Priority Work/);
  assert.doesNotMatch(taskUi, /Needs Attention|Pending Approvals/);
  assert.match(taskUi, /of \{total\} tasks completed/);
  assert.match(taskUi, /active\.slice\(0, 4\)/);
  assert.match(taskUi, /href="\/dashboard\/projects\?tab=assigned-to-me">View tasks/);
  assert.match(model, /priorityWorkTasks/);
  assert.doesNotMatch(taskUi, /overview-my-tasks__picker|useSyncExternalStore|taskSetProgress/);
  assert.doesNotMatch(projectTasks, /TodayTaskSelector|Choose extra tasks for Today’s Focus/);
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
  assert.match(page, /<section className="eba-overview__priority-grid"[\s\S]*?<OverviewPriorityWork/);
  assert.match(page, /label: "Open Tasks",[\s\S]*?priorityTasks\.filter\(\(task\) => task\.status !== "completed"\)\.length/);
  assert.doesNotMatch(page, /from\("department_plan_items"\)[\s\S]*?{ count: "exact", head: true }/);
  assert.match(page, /title="Approvals"/);
  assert.doesNotMatch(page, /title="Needs Attention"|title="Pending Approvals"/);
  assert.match(css, /--eba-brand-forest:\s*#061E17;[\s\S]*?--eba-brand-deep:\s*#203B32;[\s\S]*?--eba-brand-primary:\s*#146C43;[\s\S]*?--eba-brand-gold:\s*#E9C574;/);
  assert.match(css, /\.eba-dashboard :is\(\.eba-button--primary[\s\S]*?background:\s*#146C43;[\s\S]*?color:\s*#fff;/);
  assert.match(css, /\.eba-dashboard \.eba-announcements \.eba-announcements__primary:hover:not\(:disabled\)[\s\S]*?background:\s*#061E17;[\s\S]*?color:\s*#E9C574;/);
  assert.match(css, /\.eba-overview__card:not\(\[data-featured="true"\]\):not\(\.overview-game-shortcuts\)[\s\S]*?color:\s*var\(--eba-surface-foreground\)/);
  assert.match(css, /\.eba-overview__card:not\(\[data-featured="true"\]\) :is\(h1,h2,h3,h4,h5,h6\) \{ color: inherit; \}/);
  assert.match(css, /\.eba-dashboard:not\(\[data-section="connect"\]\) \.eba-dashboard__main \{\s*padding-bottom: max\(6rem, calc\(env\(safe-area-inset-bottom\) \+ 5\.5rem\)\)/);
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)[\s\S]*?transition:background-color 600ms ease/);
  assert.doesNotMatch(focusUi, /entry\.task\.due_date\}|taskStatusLabel|"Task"|Overdue/);
  assert.match(focusUi, /tasksForTodayFocus\(tasks, today\)[\s\S]*?\.slice\(0, 2\)/);
  assert.match(focusUi, /All caught up\./);
  assert.match(focusUi,/setInterval\(\(\)=>refresh\.queue\(\),60_000\)/);
  assert.match(focusUi,/createResumeRefresh/);
  assert.match(focusUi, /task\.can_update === true[\s\S]*?type="checkbox"[\s\S]*?onChange=\{\(\) => void completeTask\(task\)\}/);
  assert.match(focusUi, /result\?\.status !== "completed"[\s\S]*?setCompletionReceipts/);
  assert.match(focusUi, /checked=\{task.status === "completed"\}/);
  assert.match(focusUi, /Completed ✓/);
  assert.match(focusUi, /Saving…/);
  assert.match(focusUi, /fetch\("\/dashboard\/projects\/api"[\s\S]*?action: "update_status"[\s\S]*?status: "completed"/);
  assert.match(focusUi, /router\.refresh\(\)/);
  assert.match(focusRefresh, /localStorage\.setItem/);
  assert.match(focusRefresh, /storage/);
  assert.match(projectTasks, /announceTodayFocusTaskChange\(userId\)/);
  assert.match(planEditor, /announceTodayFocusTaskChange\(userId\)/);
  assert.match(focusUi, /#task-\$\{task\.task_id\}/);
  assert.match(focusUi, /setTaskErrors\([\s\S]*?role="status"/);
  assert.match(focusUi, /task\.can_update === true[\s\S]*?: <span className="eba-today-focus__readonly"/);
  assert.match(focusUi, /entry-copy"><Link[^>]*>\{meeting\.title\}<\/Link><span>\{clock\.format/);
  assert.doesNotMatch(focusUi, /meetingsUnavailableMessage|Calendar is not available for your account at this time/);
  assert.match(css, /\.eba-today-focus__entry \{[^}]*?grid-template-columns:auto minmax\(0,1fr\)[^}]*?\}/);
  assert.doesNotMatch(css.slice(css.indexOf(".eba-today-focus__entry {"), css.indexOf(".eba-today-focus__entry--meeting")), /border:|background:/);
  assert.match(css, /\.eba-today-focus__entry-copy > a \{[^}]*?font-size:13px/);
});

test("shared dark theme covers the reported module surfaces and keeps the requested brand contrasts", () => {
  const css = read("src", "app", "dashboard", "dashboard.css");
  const dashboard = read("src", "app", "dashboard", "page.tsx");
  assert.match(css, /--eba-theme-page:\s*#061E17;[\s\S]*?--eba-theme-panel:\s*#203B32;[\s\S]*?--eba-theme-text:\s*#F5F7F5;[\s\S]*?--eba-theme-secondary:\s*#C1D2CA;[\s\S]*?--eba-theme-accent:\s*#E9C574;[\s\S]*?--eba-theme-primary:\s*#146C43;/);
  assert.match(css, /\[class\*="__card"\][\s\S]*?\[class\*="__toolbar"\][\s\S]*?\[class\*="__form"\][\s\S]*?\[class\*="__row"\]/);
  assert.match(css, /\.eba-dashboard :is\(\.eba-dashboard__main h1, \.eba-dashboard__section-banner h1\)\s*\{\s*color: var\(--eba-theme-heading\);/);
  assert.match(css, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)[\s\S]*?background-color: var\(--eba-theme-input\)/);
  assert.match(css, /\.eba-notifications__inbox[\s\S]*?\.eba-assistant/);
  assert.match(css, /\.eba-plans__filters button[\s\S]*?color: var\(--eba-brand-forest\) !important/);
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)[\s\S]*?transition:background-color 600ms ease/);
  assert.match(dashboard, /title="Approvals"/);
  assert.match(read("src", "app", "dashboard", "projects", "employee-projects.tsx"), /taskDateLabel\(task\.due_date\)/);

  const luminance = (hex) => {
    const rgb = hex.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  const contrast = (a, b) => {
    const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (values[0] + .05) / (values[1] + .05);
  };
  for (const [foreground, background] of [["#F5F7F5", "#203B32"], ["#C1D2CA", "#203B32"], ["#E9C574", "#203B32"], ["#061E17", "#E9C574"], ["#FFFFFF", "#146C43"]]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} meets WCAG AA normal-text contrast`);
  }
});

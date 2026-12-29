import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const require = createRequire(import.meta.url);
Module._extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText, filename);
Module._extensions[".tsx"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText, filename);
const routePath = path.join(root, "src/app/dashboard/projects/api/route.ts");
const { hasMissingProjectTaskCreationTime, sortProjectTasks } = require(path.join(root, "src/app/dashboard/projects/task-scope-model.ts"));

test("Recently created orders tasks by actual created_at timestamps, newest first", () => {
  const rows = [
    { title: "Middle", status: "not_started", due_date: null, created_at: "2026-12-02T09:00:00Z" },
    { title: "Oldest", status: "not_started", due_date: null, created_at: "2026-12-01T09:00:00Z" },
    { title: "Newest", status: "not_started", due_date: null, created_at: "2026-12-03T09:00:00Z" },
  ];
  assert.deepEqual(sortProjectTasks(rows, "recent", "2026-12-04").map(row => row.title), ["Newest", "Middle", "Oldest"]);
});

test("Oldest created orders tasks by actual created_at timestamps, oldest first", () => {
  const rows = [
    { title: "Middle", status: "not_started", due_date: null, created_at: "2026-12-02T09:00:00Z" },
    { title: "Oldest", status: "not_started", due_date: null, created_at: "2026-12-01T09:00:00Z" },
    { title: "Newest", status: "not_started", due_date: null, created_at: "2026-12-03T09:00:00Z" },
  ];
  assert.deepEqual(sortProjectTasks(rows, "oldest", "2026-12-04").map(row => row.title), ["Oldest", "Middle", "Newest"]);
});

test("Missing creation timestamps remain stable after dated rows and do not break sorting", () => {
  const rows = [
    { title: "Undated Z", status: "not_started", due_date: null, created_at: null },
    { title: "Newer", status: "not_started", due_date: null, created_at: "2026-12-03T09:00:00Z" },
    { title: "Undated A", status: "not_started", due_date: null },
    { title: "Older", status: "not_started", due_date: null, created_at: "2026-12-01T09:00:00Z" },
  ];
  assert.deepEqual(sortProjectTasks(rows, "recent", "2026-12-04").map(row => row.title), ["Newer", "Older", "Undated Z", "Undated A"]);
  assert.deepEqual(sortProjectTasks(rows, "oldest", "2026-12-04").map(row => row.title), ["Older", "Newer", "Undated Z", "Undated A"]);
  assert.equal(hasMissingProjectTaskCreationTime(rows), true);
});

function loadRoute(stubs) {
  const original = Module._load;
  delete require.cache[routePath];
  Module._load = function (request, ...args) {
    return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, ...args);
  };
  try { return require(routePath); } finally { Module._load = original; }
}

const employeeId = "12345678-1234-4234-8234-123456789abc";
const targetId = "23456789-1234-4234-8234-123456789abc";
const requestId = "34567890-1234-4234-8234-123456789abc";
function fixture(role = "Employee", responses = {}, planAssignees = []) {
  const calls = [];
  const client = { from: () => ({ select: () => ({ eq: async () => ({ data: [{ department: "marketing" }], error: null }) }) }), rpc: async (name, args) => {
    calls.push({ name, args });
    return responses[name] ?? { data: { ok: true, task_id: targetId }, error: null };
  } };
  const route = loadRoute({
    "../../access": {
      requireOverviewAccess: async () => ({ client, role, user: { id: employeeId } }),
      requireHodDashboardAccess: async () => ({ client, role, departments: ["marketing"] }),
    },
    "../period": { periodStart: (value) => value },
    "../assignees": { loadPlanAssignees: async () => ({ ready: true, people: planAssignees }) },
    "../../calendar/model": { uuidPattern: /^[0-9a-f-]{36}$/i },
  });
  return { route, calls };
}
function post(route, body) {
  return route.POST(new Request("http://local.test/dashboard/projects/api", {
    method: "POST", headers: { origin: "http://local.test", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
}

test("Employee and HOD plan submissions use their role-specific scoped RPCs", async () => {
  const plan = {
    action: "save_department_plan", requestId, department: "marketing", period: "week", periodStart: "2030-01-07",
    planId: null, expectedVersion: null, title: "Weekly plan", summary: "", items: [], submit: true,
  };
  const employee = fixture("Employee");
  const employeeSaved = await post(employee.route, plan);
  assert.equal(employeeSaved.status, 200);
  assert.deepEqual(employee.calls[0], {
    name: "employee_department_plan_save",
    args: { p_request: requestId, p_department: "marketing", p_period_kind: "week", p_period_start: "2030-01-07", p_plan_id: null, p_expected_version: null, p_title: "Weekly plan", p_summary: "", p_items: [], p_submit: true },
  });
  const colleagueAssignment = await post(employee.route, { ...plan, items: [{ title: "Assign this to a colleague", assignee_user_id: targetId, status: "not_started" }] });
  assert.equal(colleagueAssignment.status, 400);
  assert.equal(employee.calls.length, 1);

  const hod = fixture("HOD");
  const hodSaved = await post(hod.route, plan);
  assert.equal(hodSaved.status, 200);
  assert.equal(hod.calls[0].name, "hod_department_plan_save");

  const executive = fixture("Admin");
  const denied = await post(executive.route, plan);
  assert.equal(denied.status, 403);
  assert.equal(executive.calls.length, 0);
});

test("Admins can save only their Administration plan and assign tasks only to verified Admins", async () => {
  const adminAssignee = "45678901-1234-4234-8234-123456789abc";
  const plan = {
    action: "save_department_plan", requestId, department: "administration", period: "week", periodStart: "2030-01-07",
    planId: null, expectedVersion: null, title: "Administration priorities", summary: "", items: [], submit: true,
  };
  const admin = fixture("Admin", {}, [
    { user_id: employeeId, display_name: "Admin author", department: "administration" },
    { user_id: adminAssignee, display_name: "Admin colleague", department: "administration" },
  ]);
  assert.equal((await post(admin.route, { ...plan, items: [{ title: "Close monthly report", assignee_user_id: adminAssignee, due_date: null, status: "not_started" }] })).status, 200);
  assert.equal(admin.calls[0].name, "admin_department_plan_save");
  assert.equal(admin.calls[0].args.p_department, "administration");
  assert.equal(admin.calls[0].args.p_items[0].assignee_user_id, adminAssignee);

  const outsideDepartment = fixture("Admin");
  assert.equal((await post(outsideDepartment.route, { ...plan, department: "marketing" })).status, 403);
  assert.equal(outsideDepartment.calls.length, 0);

  const ceo = fixture("CEO");
  assert.equal((await post(ceo.route, plan)).status, 403);
  assert.equal(ceo.calls.length, 0);

  const hod = fixture("HOD");
  assert.equal((await post(hod.route, plan)).status, 403);
  assert.equal(hod.calls.length, 0);

  const employeeAssignment = fixture("Admin", {}, [{ user_id: employeeId, display_name: "Admin author", department: "administration" }]);
  assert.equal((await post(employeeAssignment.route, { ...plan, items: [{ title: "Unsupported target", assignee_user_id: targetId, status: "not_started" }] })).status, 400);
  assert.equal(employeeAssignment.calls.length, 0);
});

test("Projects API returns only the scoped RPC list and eligible colleague directory", async () => {
  const f = fixture("Employee", {
    employee_project_list: { data: [{ task_id: targetId, title: "Assigned" }], error: null },
    employee_project_people: { data: [{ user_id: employeeId, display_name: "Employee" }], error: null },
  });
  const response = await f.route.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    tasks: [{ task_id: targetId, title: "Assigned" }],
    people: [{ user_id: employeeId, display_name: "Employee" }],
  });
  assert.deepEqual(f.calls.map(({ name }) => name), ["employee_project_list", "employee_project_people"]);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("Bulk input ignores blank lines and strips simple bullets and numbering", () => {
  const { parseBulkTaskLines, taskTitleError, taskDueDateError } = require(path.join(root, "src/app/dashboard/projects/bulk-task-input.ts"));
  assert.deepEqual(parseBulkTaskLines("\n- Prepare report\n* Review plan\n• Confirm date\n1. Update timeline\n2) Notify team\n   \n"), [
    "Prepare report", "Review plan", "Confirm date", "Update timeline", "Notify team",
  ]);
  assert.equal(taskTitleError(" "), "Enter a task title.");
  assert.equal(taskTitleError("x".repeat(161)), "Keep task titles to 160 characters or fewer.");
  assert.equal(taskDueDateError("2030-02-30"), "Enter a valid due date.");
  assert.equal(taskDueDateError(""), "");
});

test("Employee can create a self-task and status writes use the correct underlying record", async () => {
  const f = fixture();
  const saved = await post(f.route, { action: "save_task", requestId, taskId: null, version: null, title: "Prepare review", dueDate: null, assigneeId: employeeId });
  assert.equal(saved.status, 200);
  assert.deepEqual(f.calls[0], {
    name: "employee_project_task_save",
    args: { p_request: requestId, p_task: null, p_expected_version: null, p_title: "Prepare review", p_due_date: null, p_assignee: employeeId },
  });
  await post(f.route, { action: "update_status", taskId: targetId, recordType: "department_plan", status: "completed" });
  await post(f.route, { action: "update_status", taskId: targetId, recordType: "employee_task", status: "in_progress" });
  assert.equal(f.calls[1].name, "employee_department_plan_item_status");
  assert.equal(f.calls[2].name, "employee_project_task_status");
});

test("Employee cannot assign to colleagues or reassign an existing task through the Projects API", async () => {
  const create = fixture("Employee");
  const assigned = await post(create.route, { action: "save_task", requestId, taskId: null, version: null, title: "Delegate work", dueDate: null, assigneeId: targetId });
  assert.equal(assigned.status, 403);
  assert.deepEqual(create.calls, [], "the forbidden assignment is rejected before the save RPC");

  const edit = fixture("Employee", { employee_project_list: { data: [{
    task_id: targetId, record_type: "employee_task", is_assigner: true, can_edit: true, assignee_user_id: targetId,
  }], error: null } });
  const reassigned = await post(edit.route, { action: "save_task", requestId, taskId: targetId, version: 2, title: "Take over task", dueDate: null, assigneeId: employeeId });
  assert.equal(reassigned.status, 403);
  assert.deepEqual(edit.calls.map(({ name }) => name), ["employee_project_list"]);
});

test("Employee can edit personal-task details without exposing an assignee picker", async () => {
  const f = fixture("Employee", {
    employee_project_list: { data: [{ task_id: targetId, record_type: "employee_task", is_assigner: true, can_edit: true, assignee_user_id: employeeId }], error: null },
  });
  const response = await post(f.route, { action: "save_task", requestId, taskId: targetId, version: 2, title: "Update my task", dueDate: null, assigneeId: employeeId });
  assert.equal(response.status, 200);
  assert.equal(f.calls[1].name, "employee_project_task_save");
  assert.equal(f.calls[1].args.p_assignee, employeeId);
  const ui = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  assert.match(ui, /role === "Employee" \? <input type="hidden" name="assigneeId" value=\{task\.assignee_user_id\} \/> : <label>Assign to<select/);
});

test("Every role can self-assign and send personal progress through the RPC; database refusal blocks another person's task", async () => {
  for (const role of ["CEO", "Admin", "HOD"]) {
    const f = fixture(role, { employee_project_task_status: { data: { status: "in_progress" }, error: null } });
    const save = await post(f.route, { action: "save_task", requestId, taskId: null, version: null, title: "Personal work", dueDate: null, assigneeId: employeeId });
    assert.equal(save.status, 200, `${role} may assign a task to themself`);
    const update = await post(f.route, { action: "update_status", taskId: targetId, recordType: "employee_task", status: "in_progress" });
    assert.equal(update.status, 200, `${role} can send personal-task progress to the guarded RPC`);
    assert.deepEqual(f.calls.map(({ name }) => name), ["employee_project_task_save", "employee_project_task_status"]);
  }
  const denied = fixture("Admin", { employee_project_task_status: { data: null, error: { message: "This task is not assigned to you" } } });
  assert.equal((await post(denied.route, { action: "update_status", taskId: targetId, recordType: "employee_task", status: "completed" })).status, 403);
  const plan = fixture("Admin");
  assert.equal((await post(plan.route, { action: "update_status", taskId: targetId, recordType: "department_plan", status: "completed" })).status, 200);
  assert.equal(plan.calls[0].name, "employee_department_plan_item_status", "the database RPC authorizes the current assignee across roles");
});

test("Task save surfaces the RPC rejection when a recipient is outside the caller's role scope", async () => {
  const f = fixture("Admin", { employee_project_task_save: { data: null, error: { message: "Choose yourself or a recipient allowed by your role" } } });
  const response = await post(f.route, { action: "save_task", requestId, taskId: null, version: null, title: "Review campaign", dueDate: null, assigneeId: targetId });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /Task could not be saved/);
  assert.equal(f.calls[0].name, "employee_project_task_save");
});

test("Management recipient choices are submitted to the same protected save RPC", async () => {
  for (const role of ["CEO", "Admin", "HOD"]) {
    const f = fixture(role, { employee_project_task_save: { data: { task_id: targetId, created: true }, error: null } });
    const response = await post(f.route, { action: "save_task", requestId, taskId: null, version: null, title: "Shared work", dueDate: null, assigneeId: targetId });
    assert.equal(response.status, 200, `${role} recipient validation remains in the protected RPC`);
    assert.equal(f.calls[0].name, "employee_project_task_save");
  }
});

test("Invalid task inputs, cross-origin writes and denied assignee changes stop before RPC", async () => {
  const f = fixture();
  const invalid = await post(f.route, { action: "save_task", requestId: "bad", taskId: null, version: null, title: "", assigneeId: "bad" });
  assert.equal(invalid.status, 400);
  const crossOrigin = await f.route.POST(new Request("http://local.test/dashboard/projects/api", {
    method: "POST", headers: { origin: "http://attacker.test" }, body: "{}",
  }));
  assert.equal(crossOrigin.status, 403);
  const deniedFixture = fixture("Employee", { employee_project_list: { data: [], error: null }, employee_project_task_save: { data: null, error: { message: "Only the task assigner can edit or reassign it" } } });
  const denied = await post(deniedFixture.route, { action: "save_task", requestId, taskId: targetId, version: 1, title: "Change another task", dueDate: null, assigneeId: employeeId });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).error, /cannot reassign/);
  assert.deepEqual(deniedFixture.calls.map(({ name }) => name), ["employee_project_list"]);
});

test("Migration reuses HOD task rows, tracks new assigners, and denies broad task-table access", () => {
  const sql = read("supabase", "migrations", "20261217000300_employee_projects.sql");
  assert.match(sql, /department_plan_items add column if not exists assigned_by/);
  assert.match(sql, /new\.assigned_by:=auth\.uid\(\)/);
  assert.match(sql, /Historical records remain NULL/);
  assert.match(sql, /create table public\.employee_project_tasks/);
  assert.match(sql, /revoke all on public\.employee_project_tasks from public,anon,authenticated/);
  assert.match(sql, /revoke all on public\.employee_project_task_requests from public,anon,authenticated/);
  assert.match(sql, /revoke all on public\.employee_project_task_completion_events from public,anon,authenticated/);
  assert.match(sql, /t\.assignee_user_id=person|t\.assigned_by=person/);
  assert.match(sql, /returns table\(task_id uuid,record_type text,title text,due_date date,status text,version integer/);
  assert.doesNotMatch(sql, /plan_title|department_plan_attachments|p\.summary/);
  assert.match(sql, /assigned_by uuid not null references auth\.users\(id\)/);
  assert.match(sql, /assignee_user_id uuid not null references auth\.users\(id\)/);
  assert.match(sql, /assigned_by=person for update/);
  assert.match(sql, /assignee_user_id is distinct from person/);
  assert.match(sql, /for share of m,u/);
  assert.match(sql, /if task\.status=p_status then return/);
  assert.match(sql, /join public\.department_plans p on p\.id=t\.plan_id and p\.status='submitted'/);
  assert.doesNotMatch(sql, /delete from public\.department_plan_items/);
  assert.match(sql, /status=case when assignee_user_id is distinct from p_assignee then 'not_started'/);
});

test("Forward migration permits personal work for every role while external recipients stay Employees", () => {
  const sql = read("supabase", "migrations", "20261217000400_employee_projects_personal_bulk.sql");
  assert.match(sql, /where m\.user_id=p_assignee and m\.status='active'/);
  assert.match(sql, /p_assignee=person and m\.role in\('ceo','admin','hod','staff'\)/);
  assert.match(sql, /p_assignee<>person and m\.role='staff'/);
  assert.match(sql, /eligible_role<>'staff' and task\.assigned_by is distinct from person/);
  assert.match(sql, /t\.assignee_user_id=person and \(eba_private\.employee_project_recipient\(person\) or t\.assigned_by=person\)/);
  assert.match(sql, /employee_project_task_requests/);
  assert.match(sql, /notify pgrst,'reload schema'/);
  assert.doesNotMatch(sql, /delete from public\.department_plan_item_completion_events|delete from public\.employee_project_task_completion_events/);
});

test("Standalone completion evidence belongs to the current assignment, while assigners retain recovery access", () => {
  const sql = read("supabase", "migrations", "20261217000300_employee_projects.sql");
  const list = sql.slice(sql.indexOf("create or replace function public.employee_project_list()"), sql.indexOf("revoke all on function public.employee_project_list()"));
  const save = sql.slice(sql.indexOf("create or replace function public.employee_project_task_save("), sql.indexOf("revoke all on function public.employee_project_task_save("));
  const status = sql.slice(sql.indexOf("create or replace function public.employee_project_task_status("), sql.indexOf("revoke all on function public.employee_project_task_status("));
  assert.match(sql, /assignment_version integer not null default 1/);
  assert.match(sql, /employee_id uuid not null references auth\.users\(id\),\s*assignment_version integer not null/);
  assert.match(list, /e\.employee_id=t\.assignee_user_id and e\.assignment_version=t\.assignment_version/);
  assert.doesNotMatch(list, /e\.employee_id=person\),\s*null::timestamptz/);
  assert.match(list, /t\.assignee_user_id=person and eba_private\.employee_project_recipient\(t\.assignee_user_id\)\)\s*or t\.assigned_by=person/);
  assert.match(list, /eba_private\.employee_project_recipient\(t\.assignee_user_id\)/);
  assert.match(save, /m\.user_id=p_assignee and m\.status='active' and m\.role='staff'/);
  assert.match(save, /assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version\+1/);
  assert.match(save, /status=case when assignee_user_id is distinct from p_assignee then 'not_started'/);
  assert.match(status, /e\.employee_id=person and e\.assignment_version=task\.assignment_version/);
  assert.match(status, /values\(p_task,person,task\.assignment_version\)/);
  assert.match(sql, /where m\.status='active' and m\.role='staff'/);
});

test("Projects picker and save migration support authorized Employee, HOD peer, and Admin recipient roles", () => {
  const sql = read("supabase", "migrations", "20261218000800_employee_project_recipient_scope.sql");
  const ui = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  const people = sql.slice(sql.indexOf("create or replace function public.employee_project_people()"), sql.indexOf("revoke all on function public.employee_project_people()"));
  assert.match(people, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(people, /actor_role='hod' and m\.role='staff'/);
  assert.match(people, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(people, /own\.user_id=auth\.uid\(\) and peer\.user_id=m\.user_id/);
  assert.match(people, /m\.user_id<>auth\.uid\(\)/);
  assert.match(sql, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(sql, /actor_role='hod' and m\.role='staff'/);
  assert.match(sql, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(sql, /Employees cannot assign work to another person/);
  assert.doesNotMatch(sql, /actor_role in\('ceo','admin','hod'\) and m\.role='staff'/);
  const overview = read("supabase", "migrations", "20261218000400_hod_overview_scopes.sql");
  assert.doesNotMatch(overview, /pg_get_functiondef\('public\.employee_project_(people|task_save)/);
  assert.match(ui, /people\[0\]\?\.user_id \?\? ""/);
  assert.match(ui, /task\.assignee_available/);
  assert.match(ui, /not an eligible active recipient/);
  assert.match(ui, /Unavailable; edit to reassign to an eligible colleague/);
  assert.doesNotMatch(ui, /Standalone task/);
  assert.match(ui, /task\.assigned_by_user_id !== userId[\s\S]*?Assigner unknown/);
  assert.doesNotMatch(ui, /<summary>History<\/summary>/);
  assert.doesNotMatch(ui, /<summary>Completion evidence<\/summary>/);
  const rowStyles=read("src","app","dashboard","dashboard.css").slice(read("src","app","dashboard","dashboard.css").indexOf(".eba-employee-projects .eba-project-task-row {"),read("src","app","dashboard","dashboard.css").indexOf(".eba-project-dialog {",read("src","app","dashboard","dashboard.css").indexOf(".eba-employee-projects .eba-project-task-row {")));
  assert.match(rowStyles,/grid-template-columns:minmax\(0,1fr\)[\s\S]*?padding:1\.25rem/);
  assert.match(rowStyles,/\.eba-project-task-row__controls \{[^}]*gap:\.625rem/);
  assert.match(rowStyles,/\.eba-project-task-row__controls select \{[^}]*min-height:2\.75rem/);
  assert.match(rowStyles,/\.eba-project-task-row__edit-button[^}]*min-height:2\.75rem/);
  assert.match(rowStyles,/data-status="completed"/);
  assert.doesNotMatch(rowStyles,/\.eba-plans__card/);
});

test("An archived completed task retains report and authorized delete but is not editable", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { EmployeeProjects } = require(path.join(root, "src/app/dashboard/projects/employee-projects.tsx"));
  const html = renderToStaticMarkup(React.createElement(EmployeeProjects, {
    initialTasks: [{
      task_id: targetId, record_type: "employee_task", title: "Review campaign", due_date: null,
      status: "completed", version: 4, assignee_user_id: employeeId, assignee_name: "Former teammate",
      assignee_available: false, assigned_by_user_id: targetId, assigned_by_name: "Admin", is_assignee: false,
      is_assigner: true, can_update: false, can_edit: true, employee_reported_at: "2030-11-20T10:00:00Z",
      hod_completed_at: null, hod_completed_by: null,
    }],
    people: [{ user_id: targetId, display_name: "Another Employee" }], userId: targetId, loadError: false, role: "HOD", activeView: "archive",
  }));
  assert.match(html, /Employee-reported completion/);
  assert.match(html, /Unavailable/);
  assert.doesNotMatch(html, /edit to reassign/);
  assert.doesNotMatch(html, /aria-label="Edit task: Review campaign"/);
  assert.match(html, /aria-label="Delete task: Review campaign"[^>]*title="Delete task"[^>]*><svg/);
  assert.doesNotMatch(html, /<summary>History<\/summary>/);
  assert.doesNotMatch(html, /Standalone task/);
  assert.doesNotMatch(html, /aria-label="Progress for Review campaign"/);
  assert.doesNotMatch(html, /Add multiple tasks/);
  assert.match(html, /<dialog/);
  assert.doesNotMatch(html, /Assign a task/);
  assert.match(html, /Completed tasks/);
  assert.match(html, /Search archive/);
  assert.match(html, /assigned-by-me/);
});

test("CEO/Admin Department Plans loads and renders multiple submitted authors for one department and period", () => {
  const page = read("src", "app", "dashboard", "projects", "page.tsx");
  const queryStart = page.indexOf("let plansQuery = client");
  const query = page.slice(queryStart, page.indexOf("const submittedPlans = selectedPlans ?? []", queryStart));
  assert.match(query, /\.from\("department_plans"\)[\s\S]*?\.eq\("department", department\)[\s\S]*?\.eq\("period_kind", period\)[\s\S]*?\.eq\("period_start", start\)[\s\S]*?\.eq\("status", "submitted"\)[\s\S]*?\.returns<Plan\[\]>\(\)/);
  assert.doesNotMatch(query, /\.(?:single|maybeSingle)\(\)/);
  assert.match(page, /loadPlanSubmitters\(submittedPlans\.map\(\(plan\) => plan\.submitted_by \?\? ""\)\)/);
  const planAuthorIds = [...new Set([
    { department: "marketing", period: "week:2026-12-14", submitted_by: "hod-a" },
    { department: "marketing", period: "week:2026-12-14", submitted_by: "hod-b" },
  ].map((plan) => plan.submitted_by))];
  assert.deepEqual(planAuthorIds, ["hod-a", "hod-b"]);
  assert.match(page, /submittedPlans\.map\(\(plan\) =>/);
});

test("Employee Projects separates self-created tasks from received tasks",()=>{
  const React=require("react");
  const {renderToStaticMarkup}=require("react-dom/server");
  const {EmployeeProjects}=require(path.join(root,"src/app/dashboard/projects/employee-projects.tsx"));
  const task={task_id:targetId,record_type:"employee_task",title:"Assigned brief",due_date:null,status:"not_started",version:1,
    assignee_user_id:employeeId,assignee_name:"Employee",assignee_available:true,assigned_by_user_id:targetId,assigned_by_name:"HOD",
    is_assignee:true,is_assigner:false,can_update:true,can_edit:false,employee_reported_at:null,hod_completed_at:null,hod_completed_by:null};
  const own={...task,task_id:"own-task",title:"My own work",assigned_by_user_id:employeeId};
  const historical={...task,task_id:"historical-unknown",title:"Historical assignment",assigned_by_user_id:null,assigned_by_name:"Stale name must not be shown"};
  const render=(initialTasks,activeView)=>renderToStaticMarkup(React.createElement(EmployeeProjects,{initialTasks,people:[],userId:employeeId,loadError:false,role:"Employee",activeView}));
  const myView=render([task,own],"my-tasks");
  assert.match(myView,/My Tasks/);
  assert.match(myView,/My own work/);
  assert.doesNotMatch(myView,/Assigned brief/);
  const receivedView=render([task,own,historical],"assigned-to-me");
  assert.match(receivedView,/Assigned to Me/);
  assert.match(receivedView,/Assigned brief/);
  assert.match(receivedView,/Due · No due date/);
  assert.doesNotMatch(receivedView,/2026-\d{2}-\d{2}/);
  assert.match(receivedView,/Historical assignment/);
  assert.match(receivedView,/Assigner unknown/);
  assert.doesNotMatch(receivedView,/Stale name must not be shown/);
  assert.doesNotMatch(receivedView,/My own work/);
  assert.doesNotMatch(receivedView,/No assigned tasks yet/);
  assert.match(render([],"assigned-to-me"),/No assigned tasks yet/);
  assert.match(render([],"my-tasks"),/No tasks yet/);
  assert.doesNotMatch(render([],"my-tasks"),/you created|assigned to you/);
  const projects=read("src","app","dashboard","projects","page.tsx");
  assert.match(projects, /id: "archive", label: "Archive"/);
  assert.match(projects,/\{ id: "assigned-to-me", label: "Assigned to Me" \}/);
  assert.doesNotMatch(projects,/role === "Employee" \? \[\] : \[\{ id: "assigned-by-me"/);
  const actions=read("src","app","dashboard","projects","employee-projects.tsx");
  assert.match(actions,/className="eba-project-actions__primary"/);
  assert.match(actions,/Add task<\/button>/);
  assert.match(actions,/More task creation options/);
  assert.match(actions,/Add multiple tasks/);
  assert.match(actions,/role !== "Employee" && <button type="button" onClick=\{\(\) => openDialog\("employee"\)\} disabled=\{!assignees\.length\}>Assign task/);
  const {projectTaskScopes,projectTaskCounts}=require(path.join(root,"src/app/dashboard/projects/task-scope-model.ts"));
  const rows=[
    {task_id:"mine",record_type:"employee_task",assigned_by_user_id:employeeId,is_assignee:true,is_assigner:true},
    {task_id:"received",record_type:"employee_task",assigned_by_user_id:targetId,is_assignee:true,is_assigner:false},
    {task_id:"received",record_type:"employee_task",assigned_by_user_id:targetId,is_assignee:true,is_assigner:false},
    {task_id:"managed",record_type:"employee_task",assigned_by_user_id:employeeId,is_assignee:false,is_assigner:true},
    {task_id:"unknown",record_type:"employee_task",assigned_by_user_id:null,is_assignee:true,is_assigner:false},
  ];
  const scopes=projectTaskScopes(rows,employeeId);
  assert.deepEqual(scopes.myTasks.map(row=>row.task_id),["mine"]);
  assert.deepEqual(scopes.assignedToMe.map(row=>row.task_id),["received","received","unknown"]);
  assert.deepEqual(scopes.assignmentsManaged.map(row=>row.task_id),["managed"]);
  assert.deepEqual(projectTaskCounts(rows,employeeId),{myTasks:1,assignedToMe:2});
});

test("Editable task rows show one progress control with aligned touch-size controls",()=>{
  const React=require("react");
  const {renderToStaticMarkup}=require("react-dom/server");
  const {EmployeeProjects}=require(path.join(root,"src/app/dashboard/projects/employee-projects.tsx"));
  const html=renderToStaticMarkup(React.createElement(EmployeeProjects,{
    initialTasks:[{task_id:targetId,record_type:"employee_task",title:"Prepare launch",due_date:"2030-11-22",status:"in_progress",version:2,
      assignee_user_id:employeeId,assignee_name:"Alex",assignee_available:true,assigned_by_user_id:employeeId,assigned_by_name:"Alex",
      is_assignee:true,is_assigner:true,can_update:true,can_edit:true,employee_reported_at:null,hod_completed_at:null,hod_completed_by:null}],
    people:[{user_id:employeeId,display_name:"Alex"}],userId:employeeId,loadError:false,role:"Admin",
  }));
  assert.match(html,/class="eba-project-task-row" data-status="in_progress"/);
  assert.match(html,/aria-label="Progress for Prepare launch"/);
  assert.match(html,/aria-label="Edit task: Prepare launch"/);
  assert.doesNotMatch(html,/class="eba-project-task-row__status"/,"the progress select is the only visible status presentation when updates are allowed");
  assert.doesNotMatch(html,/Assigned by you/);
  assert.match(html,/Due · 22 Nov 2030/);
});

test("Employee Projects keeps navigation and Overview on the scoped shared route", () => {
  const navigation = read("src", "app", "dashboard", "navigation.tsx");
  const overview = read("src", "app", "dashboard", "page.tsx");
  const projects = read("src", "app", "dashboard", "projects", "page.tsx");
  const legacy = read("src", "app", "dashboard", "my-tasks", "page.tsx");
  assert.match(navigation, /\{ key: "projects", label: "Projects", href: "\/dashboard\/projects"/);
  assert.match(overview, /client\.rpc\("employee_project_list"\)/);
  assert.match(overview, /href: "\/dashboard\/projects"/);
  assert.match(projects, /requireOverviewAccess/);
  assert.match(legacy, /redirect\("\/dashboard\/projects"\)/);
});

test("Projects active lists exclude completed work and Archive filters authorized completed records", () => {
  const source = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  const page = read("src", "app", "dashboard", "projects", "page.tsx");
  assert.match(source, /const activeTasks = tasks\.filter\(\(task\) => task\.status !== "completed"\)/);
  assert.match(source, /const archivedTasks = tasks\.filter\(\(task\) => task\.status === "completed"\)/);
  assert.match(source, /employee_reported_at/);
  assert.match(source, /hod_completed_at/);
  assert.match(source, /status: result\.status/);
  assert.match(page, /value === "archive"/);
});


test("Delete route validates version, uses one actor-scoped RPC, and distinguishes authorization/conflict", async () => {
  const {route,calls}=fixture("Employee");
  const body={action:"delete_task",taskId:targetId,version:3};
  assert.equal((await post(route,{...body,version:0})).status,400);
  assert.equal(calls.length,0);
  assert.equal((await post(route,body)).status,200);
  assert.deepEqual(calls,[{name:"employee_project_task_delete",args:{p_task:targetId,p_expected_version:3}}]);
  assert.equal((await post(fixture("Employee",{employee_project_task_delete:{error:{code:"42501"}}}).route,body)).status,403);
  assert.equal((await post(fixture("Admin",{employee_project_task_delete:{error:{code:"40001"}}}).route,body)).status,409);
});
test("My Tasks own standalone has delete and edit while assigned or plan tasks cannot be deleted", () => {
  const React=require("react"), {renderToStaticMarkup}=require("react-dom/server");
  const {EmployeeProjects}=require(path.join(root,"src/app/dashboard/projects/employee-projects.tsx"));
  const own={task_id:requestId,record_type:"employee_task",title:"Own task",status:"not_started",version:1,assignee_user_id:employeeId,assigned_by_user_id:employeeId,is_assignee:true,is_assigner:true,can_update:true,can_edit:true,assignee_available:true};
  const assigned={...own,task_id:targetId,title:"Assigned task",assigned_by_user_id:targetId,is_assigner:false,can_edit:false};
  const plan={...own,task_id:employeeId,title:"Plan task",record_type:"department_plan"};
  const props={initialTasks:[own,assigned,plan],people:[],userId:employeeId,loadError:false,role:"Employee"};
  const html=renderToStaticMarkup(React.createElement(EmployeeProjects,props));
  assert.match(html,/Delete task: Own task/);
  assert.match(html,/Edit task: Own task/);
  assert.doesNotMatch(html,/Delete task: Plan task|Delete task: Assigned task/);
  const incoming=renderToStaticMarkup(React.createElement(EmployeeProjects,{...props,activeView:"assigned-to-me"}));
  assert.match(incoming,/Assigned task/);
  assert.doesNotMatch(incoming,/aria-label="Delete task:/);
});

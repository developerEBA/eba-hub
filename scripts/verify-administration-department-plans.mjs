import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const migration = read("supabase/migrations/20261218002200_admin_administration_department_plans.sql");

test("Administration appears in planning filters and submitted plan labels", () => {
  const projects = read("src/app/dashboard/projects/page.tsx");
  const names = read("src/app/dashboard/connect/model.ts");
  const performance = read("src/app/dashboard/insights/best-department-panel.tsx");
  assert.match(projects, /\["administration", "Administration"\]/);
  assert.match(names, /administration:\s*"Administration"/);
  assert.match(performance, /management && !departmentIds\.includes\("administration"\)/);
});

test("Admin can edit their own Administration draft while CEO/Admin read submitted plans", () => {
  const projects = read("src/app/dashboard/projects/page.tsx");
  const editor = read("src/app/dashboard/projects/hod-plan-editor.tsx");
  assert.match(projects, /role === "Admin" && department === "administration"/);
  assert.match(projects, /\.eq\("created_by", user\.id\)\.maybeSingle<Plan>\(\)/);
  assert.match(projects, /submittedPlans\.some\(\(plan\) => plan\.created_by === user\.id\)/);
  assert.match(projects, /HodPlanEditor[\s\S]*?role="Admin"/);
  assert.match(editor, /"HOD" \| "Employee" \| "Admin"/);
  assert.match(editor, /role !== "HOD" \? userId/);
});

test("Administration assignees stay aligned with the Admin-only server and database rule", () => {
  const assignees = read("src/app/dashboard/projects/assignees.ts");
  const editor = read("src/app/dashboard/projects/hod-plan-editor.tsx");
  assert.match(assignees, /Administration plans are Admin-owned/);
  assert.match(assignees, /includeAdminAccounts \? \["admin"\] : \["staff", "hod"\]/);
  assert.match(editor, /role === "Admin" \? "Assign each item to an active Admin\./);
  assert.match(migration, /admin_department_plan_account\(task_owner\)/);
  assert.match(migration, /m\.role='admin' and m\.status='active'/);
});

test("Admin-assigned submitted plan work remains available to Overview and Active Projects", () => {
  const overview = read("src/app/dashboard/page.tsx");
  const activeProjects = read("src/app/dashboard/projects/page.tsx");
  const tasks = read("supabase/migrations/20261218000200_task_assignment_completion_updates.sql");
  assert.match(overview, /client\.rpc\("employee_project_list"\)/);
  assert.match(overview, /client\.rpc\("employee_overview_open_tasks"\)/);
  assert.match(overview, /todayFocusAssignedTasks\(taskRows, user\.id\)/);
  assert.match(overview, /label: "Open Tasks",[\s\S]*?priorityTasks\.filter\(\(task\) => task\.status !== "completed"\)\.length/);
  assert.match(activeProjects, /department_plan_items\.assignee_user_id", userId/);
  assert.match(activeProjects, /department_plan_items\.status", \["not_started", "in_progress", "blocked"\]/);
  assert.match(tasks, /actor_role in\('ceo','admin'\)/);
  assert.match(tasks, /t\.assignee_user_id=person/);
});

test("Administration planning keeps mobile layout and follows Light/Dark/System appearance", () => {
  const css = read("src/app/dashboard/dashboard.css");
  const preference = read("src/app/dashboard/theme-preference.ts");
  assert.match(css, /@media \(max-width:48rem\)[\s\S]*?eba-project-plan-toolbar/);
  assert.match(css, /\[data-theme="dark"\] \.eba-project-plans/);
  assert.match(css, /\[data-theme="dark"\] \.hod-plan-dialog/);
  assert.match(preference, /value==="system"\?\(media\.matches\?"dark":"light"\)/);
});

test("The plan API keeps Admin editing server-authorized and role-scoped", () => {
  const api = read("src/app/dashboard/projects/api/route.ts");
  assert.match(api, /const administrator = access\.role === "Admin"/);
  assert.match(api, /body\.department !== "administration"/);
  assert.match(api, /loadPlanAssignees\(\[body\.department\], administrator\)/);
  assert.match(api, /"admin_department_plan_save"/);
  assert.match(api, /employee_department_plan_save/);
  assert.match(api, /hod_department_plan_save/);
});

test("Forward migration restricts Administration plan authoring and keeps historical workflows", () => {
  assert.match(migration, /department in \('graphics','development','communications','events','marketing','administration'\)/);
  assert.match(migration, /Admins read their own Administration plan drafts/);
  assert.match(migration, /status='draft' and department='administration' and created_by=\(select auth\.uid\(\)\)/);
  assert.match(migration, /m\.role='admin' and m\.status='active'/);
  assert.match(migration, /u\.email_confirmed_at is not null/);
  assert.match(migration, /not eba_private\.admin_department_plan_account\(task_owner\)/);
  assert.match(migration, /plan\.created_by is distinct from person/);
  assert.match(migration, /plan\.version is distinct from p_expected_version/);
  assert.match(migration, /hod_department_plan_requests/);
  assert.match(migration, /revoke all on function public\.admin_department_plan_save[\s\S]*?from public,anon,service_role/);
  assert.match(migration, /notify_department_plan_submission/);
  assert.match(migration, /capture_department_task_assigner/);
  assert.match(migration, /notify_department_item_assignment/);
  assert.match(migration, /relrowsecurity/);
  assert.doesNotMatch(migration, /drop trigger|disable row level security|grant all on table public\.department_plans/i);
});

test("Administration performance reporting is available only to management without widening staff nomination scopes", () => {
  assert.match(migration, /btrim\(p_department\)='administration'[\s\S]*m\.role in\('ceo','admin'\)/);
  assert.match(migration, /Nominate only a department assigned to your active account/);
  const panel = read("src/app/dashboard/insights/best-department-panel.tsx");
  assert.match(panel, /if \(management && !departmentIds\.includes\("administration"\)\)/);
});

test("Preflight and verification are read-only SQL", () => {
  for (const file of ["admin_administration_plans_preflight.sql", "admin_administration_plans_verification.sql"]) {
    const sql = read("supabase/checks", file);
    assert.doesNotMatch(sql, /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|alter\s+table|drop\s+table|create\s+(?:or\s+replace\s+)?function)\b/i, file);
  }
});

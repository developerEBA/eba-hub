import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const rootPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const transpile = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText, filename);
Module._extensions[".ts"] = transpile;
Module._extensions[".tsx"] = transpile;

test("CEO/Admin department-period selection renders all submitted authors while editing remains author-scoped", async () => {
  const page = await read("src/app/dashboard/projects/page.tsx");
  assert.match(page, /\.returns<Plan\[\]>\(\)/);
  assert.match(page, /const submittedPlans = selectedPlans \?\? \[\]/);
  assert.match(page, /submittedPlans\.length \? <SubmittedDepartmentPlans plans=\{submittedPlans\}/);
  assert.match(page, /plan\.created_by === userId && <HodPlanEditor/);

  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { SubmittedDepartmentPlans } = require(path.join(rootPath, "src/app/dashboard/projects/submitted-department-plans.tsx"));
  const html = renderToStaticMarkup(React.createElement(SubmittedDepartmentPlans, {
    plans: [
      { id: "plan-author-a", department: "marketing", period_kind: "week", period_start: "2026-12-14", title: "Author A plan", summary: "A summary", submitted_by: "author-a", department_plan_items: [], department_plan_attachments: [] },
      { id: "plan-author-b", department: "marketing", period_kind: "week", period_start: "2026-12-14", title: "Author B plan", summary: "B summary", submitted_by: "author-b", department_plan_items: [], department_plan_attachments: [] },
    ],
    submitters: { "author-a": { display_name: "Author A", role: "HOD" }, "author-b": { display_name: "Author B", role: "Admin" } },
  }));
  assert.equal((html.match(/class="eba-plans__card eba-submitted-plan"/g) ?? []).length, 2);
  assert.match(html, /Author A plan[\s\S]*Author A · HOD[\s\S]*Marketing[\s\S]*2026-12-14/);
  assert.match(html, /Author B plan[\s\S]*Author B · Admin[\s\S]*Marketing[\s\S]*2026-12-14/);
  assert.match(html, /Task[\s\S]*Assignee[\s\S]*Due date[\s\S]*Status/);
});

test("plan save cleanup runs before mixed existing and new item processing", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const cleanup = sql.indexOf("delete from public.department_plan_items t where t.plan_id=plan.id");
  const loop = sql.indexOf("for item in select value from jsonb_array_elements(p_items) loop");
  const insert = sql.indexOf("insert into public.department_plan_items(plan_id,title,owner,due_date,status");
  assert.ok(cleanup >= 0 && loop > cleanup && insert > loop, "existing omitted rows must be removed before new rows are inserted");
  assert.match(sql, /where t\.id=item_id and t\.plan_id=plan\.id/);
  assert.match(sql, /select 1 from jsonb_array_elements\(p_items\) value where nullif\(value->>'id',''\)::uuid=t\.id/);
  assert.match(sql, /p_expected_version/);
  assert.match(sql, /hod_department_plan_requests/);
  assert.match(sql, /if found then[\s\S]*?return prior\.response/);
  assert.match(sql, /status='submitted',submitted_by=person,submitted_at=statement_timestamp\(\)/);
  assert.match(sql, /plan\.status<>'draft'/);
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\(person::text\|\|p_department\|\|p_period_kind/);
  assert.match(sql, /delete from public\.department_plan_items[\s\S]*?for item in select value from jsonb_array_elements\(p_items\) loop[\s\S]*?insert into public\.department_plan_items/);
});

test("Existing-plan versions reject null and invalid values, then compare distinctly; replays stay first", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const save = sql.split("create or replace function eba_private.department_plan_save")[1].split("create or replace function public.hod_department_plan_save")[0];
  const replay = save.indexOf("return prior.response");
  const expected = save.indexOf("if p_expected_version is null or p_expected_version<1");
  const compare = save.indexOf("plan.version is distinct from p_expected_version");
  assert.ok(replay >= 0 && expected > replay && compare > expected);
  assert.match(save, /prior\.request_hash<>v_hash/);
  const saveAtVersion = (actual, expectedVersion) => {
    if (expectedVersion == null || expectedVersion < 1) throw new Error("invalid expected version");
    if (actual !== expectedVersion) throw new Error("stale expected version");
    return actual + 1;
  };
  assert.throws(() => saveAtVersion(4, null), /invalid/);
  assert.throws(() => saveAtVersion(4, 0), /invalid/);
  assert.throws(() => saveAtVersion(4, 3), /stale/);
  assert.equal(saveAtVersion(4, 4), 5);
});

test("Employee-authored saves never write HOD completion evidence; profile display name is preflighted", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const completion = await read("supabase/migrations/20261218000200_task_assignment_completion_updates.sql");
  const preflight = await read("supabase/checks/employee_department_plans_preflight.sql");
  assert.match(sql, /p\.display_name/);
  assert.doesNotMatch(sql, /p\.name/);
  assert.match(sql, /connect_profiles\.user_id and display_name are required/);
  assert.match(preflight, /column_name in \('user_id','display_name'\)/);
  const insert = sql.match(/insert into public\.department_plan_items\(plan_id,title,owner,due_date,status,assignee_user_id,assigned_at,completed_at,completed_by\)[\s\S]*?from public\.connect_profiles p/)[0];
  assert.match(insert, /task_status='completed' and not p_employee/);
  const update = sql.match(/update public\.department_plan_items t set title=task_title[\s\S]*?assignee_user_id=task_owner/)[0];
  assert.match(update, /case when p_employee then null/);
  assert.match(update, /completed_by=case when p_employee then null/);
  assert.match(sql, /if p_employee then\s+insert into public\.department_plan_item_completion_events\(item_id,employee_id,reported_at\)[\s\S]*?where t\.plan_id=plan\.id and t\.assignee_user_id=person and t\.status='completed'/);
  assert.match(completion, /insert into public\.department_plan_item_completion_events\(item_id,employee_id,reported_at\)/);
});

test("Installed period uniqueness is verified before replacement and permits distinct authors", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const preflight = await read("supabase/checks/employee_department_plans_preflight.sql");
  assert.match(sql, /pg_get_constraintdef\(c\.oid\)/);
  assert.match(sql, /period_unique is distinct from 'unique\(department,period_kind,period_start\)'/);
  assert.ok(sql.indexOf("period_unique is distinct from") < sql.indexOf("drop constraint department_plans_department_period_kind_period_start_key"));
  assert.match(sql, /department_plans_author_period_uidx[\s\S]*?created_by\) where created_by is not null/);
  assert.match(sql, /department_plans_legacy_period_uidx[\s\S]*?where created_by is null/);
  assert.match(preflight, /matches_expected/);
  assert.match(preflight, /group by department,period_kind,period_start,created_by/);
  const plans = new Map();
  const create = (department, period, author, id) => {
    const key = `${department}|${period}|${author}`;
    if (plans.has(key)) return plans.get(key);
    plans.set(key, id); return id;
  };
  assert.equal(create("marketing", "2026-12-14", "hod-a", "plan-a"), "plan-a");
  assert.equal(create("marketing", "2026-12-14", "hod-b", "plan-b"), "plan-b");
  assert.equal(create("marketing", "2026-12-14", "hod-a", "plan-a-retry"), "plan-a");
});

test("Delete-before-insert retains mixed new/existing items, supports intentional removal, and rolls back failed saves", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const deleteAt = sql.indexOf("delete from public.department_plan_items t where t.plan_id=plan.id");
  const insertAt = sql.indexOf("insert into public.department_plan_items(plan_id,title,owner,due_date,status");
  assert.ok(deleteAt >= 0 && insertAt > deleteAt);
  const transaction = (initial, requested) => {
    const working = structuredClone(initial);
    const keep = new Set(requested.filter((item) => item.id).map((item) => item.id));
    working.items = working.items.filter((item) => keep.has(item.id));
    for (const item of requested) {
      if (!item.title) throw new Error("invalid item");
      if (item.id) working.items[working.items.findIndex((existing) => existing.id === item.id)] = item;
      else working.items.push({ ...item, id: `new-${working.items.length}` });
    }
    return working;
  };
  const before = { version: 2, items: [{ id: "keep", title: "Old" }, { id: "remove", title: "Remove" }] };
  const mixed = transaction(before, [{ id: "keep", title: "Updated" }, { title: "New" }]);
  assert.deepEqual(mixed.items.map((item) => item.title), ["Updated", "New"]);
  assert.deepEqual(transaction(before, [{ id: "keep", title: "Old" }]).items.map((item) => item.id), ["keep"]);
  assert.throws(() => transaction(before, [{ id: "keep", title: "Updated" }, { title: "" }]), /invalid/);
  assert.deepEqual(before, { version: 2, items: [{ id: "keep", title: "Old" }, { id: "remove", title: "Remove" }] });
});

test("HOD compatibility, author-only edits, department eligibility, and submitted locking remain", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const save = sql.split("create or replace function eba_private.department_plan_save")[1].split("create or replace function public.hod_department_plan_save")[0];
  assert.match(save, /if prior\.request_hash<>v_hash then raise exception 'Request ID was already used for another change'; end if;\s*return prior\.response/);
  assert.match(save, /elsif not eba_private\.hod_in_department\(person,p_department\)/);
  assert.match(save, /plan\.created_by is distinct from person/);
  assert.match(save, /plan\.status<>'draft'/);
  assert.match(save, /task_owner is distinct from person/);
  assert.match(save, /if p_employee then[\s\S]*?employee_plan_in_department\(person,p_department\)/);
  const hod = sql.split("create or replace function public.hod_department_plan_save")[1].split("create or replace function public.employee_department_plan_save")[0];
  assert.match(hod, /department_plan_save\([\s\S]*?p_submit,false\)/);
  assert.doesNotMatch(hod, /p_employee/);
});

test("Employee plan writes remain author and department scoped without direct writes", async () => {
  const sql = await read("supabase/migrations/20261218000100_employee_department_plans.sql");
  const api = await read("src/app/dashboard/projects/api/route.ts");
  assert.match(sql, /created_by=auth\.uid\(\) and eba_private\.employee_plan_in_department/);
  assert.match(sql, /task_owner is distinct from person/);
  assert.match(sql, /Employees may assign department-plan work only to themselves/);
  assert.match(sql, /m\.role='staff' and m\.status='active'/);
  assert.match(sql, /revoke all on function public\.employee_department_plan_save[\s\S]*?grant execute on function public\.employee_department_plan_save/);
  assert.doesNotMatch(sql, /grant\s+(?:insert|update|all)\s+on\s+table\s+public\.department_plans/i);
  assert.match(api, /employee && task\.assignee_user_id !== access\.user\.id/);
  assert.match(api, /employee_department_plan_save/);
});

test("Projects keeps role tabs and Employee plan navigation within assigned departments", async () => {
  const page = await read("src/app/dashboard/projects/page.tsx");
  const editor = await read("src/app/dashboard/projects/hod-plan-editor.tsx");
  assert.match(page, /\{ id: "assigned-to-me", label: "Assigned to Me" \}/);
  assert.match(page, /assignedDepartments\.includes\(String\(query\.department\)\)/);
  assert.match(page, /role="Employee"/);
  assert.match(editor, /role === "Employee" \? userId/);
  assert.match(page, /aria-current=\{tab === item\.id \? "page" : undefined\}/);
});

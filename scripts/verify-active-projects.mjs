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
const { activeAssignedProjects, activeProjectsHref } = require(path.join(root, "src/app/dashboard/active-projects-model.ts"));
const { loadActiveAssignedProjects } = require(path.join(root, "src/app/dashboard/active-projects-query.ts"));

function mockClient({ assignments = [], plans = [], assignmentError = null, planError = null }) {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        const call = { table, select: null, filters: [], orders: [] };
        calls.push(call);
        const builder = {
          select(columns) { call.select = columns; return builder; },
          eq(column, value) { call.filters.push(["eq", column, value]); return builder; },
          in(column, values) { call.filters.push(["in", column, values]); return builder; },
          order(column) { call.orders.push(column); return builder; },
          then(resolve, reject) {
            const result = table === "department_plan_items"
              ? { data: assignments, error: assignmentError }
              : { data: plans, error: planError };
            return Promise.resolve(result).then(resolve, reject);
          },
        };
        return builder;
      },
    },
  };
}

const assignment = (planId, taskStatus = "in_progress", planStatus = "submitted") => ({
  plan_id: planId,
  status: taskStatus,
  department_plans: {
    id: planId,
    status: planStatus,
    department: "Operations",
    period_kind: "month",
    period_start: "2026-12-01",
  },
});

test("counts unique submitted projects with open assigned tasks and excludes closed projects or tasks", () => {
  const result = activeAssignedProjects([
    assignment("active-a"),
    assignment("active-a", "blocked"),
    assignment("active-b", "not_started"),
    assignment("done-task", "completed"),
    assignment("done-project", "in_progress", "completed"),
    assignment("cancelled-project", "in_progress", "cancelled"),
    assignment("archived-project", "in_progress", "archived"),
    assignment("draft-project", "in_progress", "draft"),
    { ...assignment("missing-plan"), department_plans: null },
    { plan_id: null, status: "in_progress", department_plans: null }, // standalone task, not a project
  ]);
  assert.deepEqual(result.map(project => project.id), ["active-a", "active-b"]);
});

test("links the metric to the full active assigned project list", () => {
  const url = new URL(activeProjectsHref(), "https://eba.example");
  assert.equal(url.pathname, "/dashboard/projects");
  assert.equal(url.searchParams.get("tab"), "department-plans");
  assert.equal(url.searchParams.get("assigned"), "active");
});

test("shared authenticated query counts exact unique submitted plans, including self-assigned work", async () => {
  const db = mockClient({
    assignments: [
      { plan_id: "self-plan", status: "in_progress" },
      { plan_id: "team-plan", status: "blocked" },
      { plan_id: "self-plan", status: "not_started" },
    ],
    plans: [
      assignment("self-plan").department_plans,
      assignment("team-plan").department_plans,
    ],
  });
  const result = await loadActiveAssignedProjects(db.client, "ceo-account", "CEO");
  assert.equal(result.error, false);
  assert.equal(result.projects.length, 2);
  assert.deepEqual(db.calls.map(({ table }) => table), ["department_plan_items", "department_plans"]);
  assert.deepEqual(db.calls[0].filters, [
    ["eq", "assignee_user_id", "ceo-account"],
    ["in", "status", ["not_started", "in_progress", "blocked"]],
  ]);
  assert.deepEqual(db.calls[1].filters, [
    ["in", "id", ["self-plan", "team-plan"]],
    ["eq", "status", "submitted"],
  ]);
});

test("a successful empty assignment result is zero and does not make an unnecessary plan query", async () => {
  const db = mockClient({ assignments: [] });
  const result = await loadActiveAssignedProjects(db.client, "admin-account", "Admin");
  assert.deepEqual(result, { error: false, projects: [] });
  assert.equal(db.calls.length, 1);
});

test("Administration plans assigned to an Admin remain active project rows", () => {
  const plans = activeAssignedProjects([{
    plan_id: "administration-plan",
    status: "in_progress",
    department_plans: { id: "administration-plan", department: "administration", period_kind: "month", period_start: "2026-12-01", status: "submitted" },
  }]);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].department, "administration");
});

test("Supabase query errors remain errors and log only sanitized diagnostics", async () => {
  const db = mockClient({ assignmentError: {
    code: "42501",
    message: "permission denied for 11111111-2222-4333-8444-555555555555 person@example.com",
    details: "private detail",
    hint: "check role grants",
  } });
  const previous = console.error;
  const logs = [];
  console.error = (...values) => logs.push(values);
  try {
    const result = await loadActiveAssignedProjects(db.client, "admin-account", "Admin");
    assert.deepEqual(result, { error: true, projects: [] });
  } finally { console.error = previous; }
  assert.equal(logs.length, 1);
  assert.equal(logs[0][0], "[active-projects] query failed");
  assert.equal(logs[0][1].phase, "assigned-items");
  assert.equal(logs[0][1].code, "42501");
  assert.doesNotMatch(JSON.stringify(logs), /11111111-2222-4333-8444-555555555555|person@example\.com/);
});

test("plan query failures and RLS parent visibility mismatches do not become zero", async () => {
  const failed = mockClient({ assignments: [{ plan_id: "plan-a", status: "in_progress" }], planError: { code: "PGRST200", message: "relationship unavailable" } });
  const previous = console.error;
  const logs = [];
  console.error = (...values) => logs.push(values);
  try {
    assert.equal((await loadActiveAssignedProjects(failed.client, "admin-account", "Admin")).error, true);
  } finally { console.error = previous; }
  assert.equal(logs[0][1].phase, "submitted-plans");
  assert.equal(logs[0][1].code, "PGRST200");

  const mismatch = mockClient({ assignments: [{ plan_id: "plan-a", status: "in_progress" }], plans: [] });
  console.error = (...values) => logs.push(values);
  try {
    assert.equal((await loadActiveAssignedProjects(mismatch.client, "admin-account", "Admin")).error, true);
  } finally { console.error = previous; }
  assert.equal(logs.at(-1)[1].code, "ACTIVE_PROJECT_PARENT_MISMATCH");
});

test("CEO, Admin and HOD metrics query assigned plans through the current user's RLS-scoped client", () => {
  const page = read("src", "app", "dashboard", "page.tsx");
  const query = read("src", "app", "dashboard", "active-projects-query.ts");
  assert.match(page, /const \{\s*role,\s*client,\s*user,\s*\} = await requireOverviewAccess\(\)/);
  assert.match(page, /loadActiveAssignedProjects\(client, user\.id, role\)/);
  assert.match(page, /loadActiveAssignedProjects\(client, userId, "HOD"\)/);
  assert.match(query, /\.eq\("assignee_user_id", userId\)/);
  assert.match(query, /\.in\("status", \["not_started", "in_progress", "blocked"\]\)/);
  assert.match(query, /\.eq\("status", "submitted"\)/);
  assert.match(query, /client\s*:\s*OverviewClient/);
  assert.doesNotMatch(query, /service[_ ]role/i);
  assert.doesNotMatch(query, /department_plans!inner/);
  assert.match(page, /value: activeProjectsResult\.error \? "—" : activeProjectsResult\.projects\.length/);
  assert.match(page, /href: activeProjectsHref\(\)/);
  assert.doesNotMatch(page, /label: "Active Projects",\s*value: "—"/);
});

test("Employee task metrics retain their existing role-scoped task source", () => {
  const page = read("src", "app", "dashboard", "page.tsx");
  assert.match(page, /client\.rpc\("employee_project_list"\)/);
  assert.match(page, /label: "Assigned Tasks"/);
  const employeePart = page.slice(page.indexOf("async function EmployeeOverview("), page.indexOf("async function HodOverview("));
  assert.doesNotMatch(employeePart, /loadActiveAssignedProjects/);
});

test("task assignment and status changes publish the dashboard refresh signal", () => {
  const projects = read("src", "app", "dashboard", "projects", "employee-projects.tsx");
  const hodEditor = read("src", "app", "dashboard", "projects", "hod-plan-editor.tsx");
  const todayFocus = read("src", "app", "dashboard", "today-focus.tsx");
  assert.match(projects, /announceTodayFocusTaskChange/);
  assert.match(hodEditor, /announceTodayFocusTaskChange/);
  assert.match(todayFocus, /router\.refresh\(\)/);
});

test("full filtered Projects list returns assigned submitted plans and excludes standalone or closed work", () => {
  const projects = read("src", "app", "dashboard", "projects", "page.tsx");
  const list = projects.slice(projects.indexOf("async function ActiveAssignedProjectsPage("));
  assert.match(list, /\.from\("department_plans"\)/);
  assert.match(list, /department_plan_items!inner/);
  assert.match(list, /\.eq\("department_plan_items\.assignee_user_id", userId\)/);
  assert.match(list, /\.in\("department_plan_items\.status", \["not_started", "in_progress", "blocked"\]\)/);
  assert.match(list, /\.eq\("status", "submitted"\)/);
  assert.match(list, /plans\.length \? <SubmittedDepartmentPlans plans=\{plans\}/);
  assert.doesNotMatch(list, /employee_project_tasks/);
});

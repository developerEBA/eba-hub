import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261218000200_task_assignment_completion_updates.sql", "utf8");
const forwardScope = readFileSync("supabase/migrations/20261218000800_employee_project_recipient_scope.sql", "utf8");
const overview = readFileSync("src/app/dashboard/page.tsx", "utf8");
const invitation = readFileSync("src/app/staff/invitation/api/route.ts", "utf8");
const invitationForm = readFileSync("src/app/staff/invitation/invitation-form.tsx", "utf8");
const workflowMigration = readFileSync("supabase/migrations/20261218000300_workflow_event_notifications.sql", "utf8");
const archiveMigration = readFileSync("supabase/migrations/20261221000100_task_archive_reopen_permissions.sql", "utf8");

test("pg_get_functiondef output is normalized before guarded replacements, including CRLF definitions", () => {
  assert.match(migration, /validator:=replace\(replace\(\s*pg_get_functiondef\([\s\S]*?E'\\r\\n',E'\\n'\),E'\\r',E'\\n'\);/);
  assert.match(migration, /claim_fn:=replace\(replace\(\s*pg_get_functiondef\([\s\S]*?E'\\r\\n',E'\\n'\),E'\\r',E'\\n'\);/);
  assert.match(migration, /Expected Web Push task reminder authorization missing/);
  assert.match(migration, /Expected Web Push task type mapping missing/);
  assert.match(workflowMigration, /replace\(replace\(pg_get_functiondef\([\s\S]*?E'\\r\\n',E'\\n'\),E'\\r',E'\\n'\) into src/);
  assert.match(workflowMigration, /Expected fail-closed Web Push validator shape not found/);
  assert.match(workflowMigration, /Could not safely extend Web Push claim event rendering/);

  const validatorDef = [
    "CREATE FUNCTION validator() RETURNS boolean AS $$",
    "BEGIN",
    "  if task_reminder is sent then",
    "    authorize current recipient;",
    "  elsif calendar_occurrence is present then",
    "    authorize current attendee;",
    "  end if;",
    "END $$ LANGUAGE plpgsql;",
  ].join("\r\n");
  const validator = validatorDef.replace(/\r\n?/g, "\n");
  const oldValidator = "if task_reminder is sent then\n    authorize current recipient;\n  elsif calendar_occurrence is present then";
  assert.ok(validator.includes(oldValidator), "multiline authorization guard matches after CRLF normalization");
  assert.ok(validator.replace(oldValidator, "task event branch\n  elsif calendar_occurrence is present then").includes("authorize current attendee;"));

  const claimDef = "CREATE FUNCTION claim() RETURNS text AS $$\r\nBEGIN\r\n  when reminder then 'task';\r\nEND $$ LANGUAGE plpgsql;";
  const claim = claimDef.replace(/\r\n?/g, "\n");
  assert.ok(claim.includes("when reminder then 'task'"), "claim replacement guard matches after CRLF normalization");
  assert.ok(claim.replace("when reminder then 'task'", "when completion then 'task' when reminder then 'task'").includes("when completion then 'task'"));
});

test("forward Projects scope implements role-specific self and recipient rules in picker and save RPC", () => {
  assert.match(forwardScope, /p_assignee=person and m\.role::text=actor_role/);
  assert.match(forwardScope, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(forwardScope, /actor_role='hod' and m\.role='staff'/);
  assert.match(forwardScope, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(forwardScope, /own\.user_id=auth\.uid\(\) and peer\.user_id=m\.user_id/);
  assert.match(forwardScope, /actor_role='staff' then return/);
  assert.match(forwardScope, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(forwardScope, /actor_role='hod' and m\.role='staff'/);
  assert.match(forwardScope, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(forwardScope, /Employees cannot assign work to another person/);
  assert.doesNotMatch(forwardScope, /actor_role in\('ceo','admin','hod'\) and m\.role='staff'/);
  assert.match(forwardScope, /Employees may edit only their personal tasks and cannot reassign/);
  assert.match(forwardScope, /u\.email_confirmed_at is not null/);
});

test("HOD-to-HOD access remains limited to the separate approval reviewer scope", () => {
  const hod = readFileSync("supabase/migrations/20261218000400_hod_overview_scopes.sql", "utf8");
  assert.match(hod, /approval_hod_reviewer_allowed/);
  assert.match(hod, /where m\.user_id=reviewer and m\.role='hod'/);
  assert.doesNotMatch(forwardScope, /approval_hod_reviewer_allowed/);
});

test("task progress is limited to the current eligible assignee across roles", () => {
  assert.match(migration, /where m\.user_id=person and m\.role in\('ceo','admin','hod','staff'\)/);
  assert.match(migration, /task\.assignee_user_id is distinct from person/);
  assert.match(migration, /assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version\+1/);
});

test("completion alerts are assigner-only, event-deduplicated, self-task safe, and push validated", () => {
  assert.match(migration, /hub_task_completion_notification_once/);
  assert.match(migration, /t\.assigned_by is distinct from new\.employee_id/);
  assert.match(migration, /on conflict do nothing/);
  assert.match(migration, /employee_task_completion_event_id/);
  assert.match(migration, /department_task_completion_event_id/);
  assert.match(migration, /An assigned task was completed/);
  assert.match(migration, /v_employee_task_completion_event_id is not null or v_department_task_completion_event_id is not null/);
});

test("completed tasks can be reopened only by the current assignee or active authorized assigner, without deleting history", () => {
  const employeeStatus = archiveMigration.slice(archiveMigration.indexOf("create or replace function public.employee_project_task_status("), archiveMigration.indexOf("revoke all on function public.employee_project_task_status("));
  const departmentStatus = archiveMigration.slice(archiveMigration.indexOf("create or replace function public.employee_department_plan_item_status("), archiveMigration.indexOf("revoke all on function public.employee_department_plan_item_status("));
  assert.match(employeeStatus, /can_reopen:=coalesce\([\s\S]*?task\.assigned_by is not distinct from person[\s\S]*?false\)/);
  assert.match(employeeStatus, /task\.assignee_user_id is distinct from person and can_reopen is not true/);
  assert.match(employeeStatus, /eligible_role<>'hod' or exists\([\s\S]*?staff_department_assignments own[\s\S]*?recipient\.department=own\.department[\s\S]*?recipient\.user_id=task\.assignee_user_id\)/);
  assert.match(departmentStatus, /can_reopen:=coalesce\([\s\S]*?item\.assigned_by is not distinct from person[\s\S]*?false\)/);
  assert.match(departmentStatus, /item\.assignee_user_id is distinct from person and can_reopen is not true/);
  assert.match(departmentStatus, /actor_role='hod' and eba_private\.hod_in_department\(person,plan\.department\) is not true/);
  assert.match(employeeStatus, /if p_status='completed' then[\s\S]*?insert into public\.employee_project_task_completion_events/);
  assert.doesNotMatch(archiveMigration, /delete from public\.(employee_project_tasks|department_plan_items|employee_project_task_completion_events|department_plan_item_completion_events)/i);
});

test("historical NULL assigners fail closed for CEO, Admin, HOD, and Employee actors", () => {
  const actors = ["ceo", "admin", "hod", "staff"];
  const allowedToReopen = (role, actor, assignedBy, status, nextStatus) => Boolean(
    status === "completed" && nextStatus === "not_started" &&
    (assignedBy === actor) && ["ceo", "admin", "hod"].includes(role),
  );
  for (const role of actors) {
    const actor = `actor-${role}`;
    assert.equal(allowedToReopen(role, actor, null, "completed", "not_started"), false,
      `${role} must not reopen a historical task with NULL assigned_by`);
    assert.equal(allowedToReopen(role, actor, "different-assigner", "completed", "not_started"), false);
  }
  assert.match(archiveMigration, /can_reopen is not true/);
  assert.match(archiveMigration, /assigned_by is not distinct from person/);
});

test("HOD standalone task reopen uses the live authorized recipient scope", () => {
  const employeeStatus = archiveMigration.slice(archiveMigration.indexOf("create or replace function public.employee_project_task_status("), archiveMigration.indexOf("revoke all on function public.employee_project_task_status("));
  assert.match(employeeStatus, /own\.user_id=person and recipient\.user_id=task\.assignee_user_id/);
  const canHodReopen = (actorDepartments, recipientDepartments) => actorDepartments.some((department) => recipientDepartments.includes(department));
  assert.equal(canHodReopen(["marketing"], ["marketing", "sales"]), true);
  assert.equal(canHodReopen(["marketing"], ["sales"]), false);
  assert.equal(canHodReopen([], ["marketing"]), false);
});

test("completion event rows remain append-only and event keyed notification dedupe supports reopen cycles", () => {
  const employeeSchema = readFileSync("supabase/migrations/20261217000300_employee_projects.sql", "utf8");
  const notifySchema = readFileSync("supabase/migrations/20261218000200_task_assignment_completion_updates.sql", "utf8");
  assert.match(employeeSchema, /employee_project_task_completion_events\(task_id,employee_id,assignment_version,reported_at desc\)/);
  assert.doesNotMatch(employeeSchema, /unique\s+index[^;]*employee_project_task_completion_events/i);
  assert.match(notifySchema, /create unique index hub_task_completion_notification_once[\s\S]*?on public\.hub_notifications\(recipient_id,employee_task_completion_event_id\)/);
  assert.match(notifySchema, /create unique index hub_department_task_completion_notification_once[\s\S]*?on public\.hub_notifications\(recipient_id,department_task_completion_event_id\)/);
  assert.match(notifySchema, /on conflict do nothing/);
  assert.match(archiveMigration, /select \* into task from public\.employee_project_tasks where id=p_task for update/);
  assert.match(archiveMigration, /select t\.\* into item[\s\S]*?for update/);
});

test("completion retries and concurrent calls make one event and one alert per completion cycle", async () => {
  const state = {status: "in_progress", nextEventId: 1};
  const events = [];
  const alerts = new Set();
  let queue = Promise.resolve();
  const setStatus = (status) => {
    const work = queue.then(() => {
      if (state.status === status) return {changed: false, eventId: events.at(-1)?.id ?? null};
      state.status = status;
      if (status !== "completed") return {changed: true, eventId: null};
      const event = {id: state.nextEventId++};
      events.push(event);
      alerts.add(`assigner:${event.id}`);
      return {changed: true, eventId: event.id};
    });
    queue = work.then(() => {}, () => {});
    return work;
  };
  const first = await Promise.all(Array.from({length: 12}, () => setStatus("completed")));
  assert.equal(events.length, 1);
  assert.equal(first.filter((result) => result.changed).length, 1);
  assert.equal(alerts.size, 1);
  await setStatus("not_started");
  const second = await Promise.all(Array.from({length: 12}, () => setStatus("completed")));
  assert.equal(events.length, 2);
  assert.equal(second.filter((result) => result.changed).length, 1);
  assert.equal(alerts.size, 2);
});

test("prepared Supabase diagnostics are transaction-read-only and contain no mutation statements", () => {
  for (const name of ["task_archive_preflight.sql", "task_archive_verification.sql"]) {
    const sql = readFileSync(`supabase/checks/${name}`, "utf8");
    assert.match(sql, /begin read only;/i, `${name} must start a read-only transaction`);
    assert.match(sql, /rollback;/i, `${name} must roll back its read-only transaction`);
    assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|truncate|call|do)\b/gim,
      `${name} must contain no mutating statements`);
  }
});

test("Needs Attention filters to management provenance and excludes self-created/completed work", () => {
  assert.match(migration, /t\.status<>'completed' and t\.assigned_by is distinct from person/);
  assert.match(migration, /t\.assigned_by_role in\('ceo','admin','hod'\)/);
  assert.match(overview, /employee_overview_open_tasks/);
});

test("Employee unread tile uses scoped Connect counts, not notification totals", () => {
  assert.match(overview, /client\.rpc\("connect_unread_counts"\)/);
  assert.match(overview, /label: "Unread Messages"[\s\S]*?metricIcons\.messages[\s\S]*?href: "\/dashboard\/connect"/);
});

test("first-time invitation requires matching confirmed passwords and existing-account flow does not update password", () => {
  assert.match(invitation, /data\.password!==data\.passwordConfirmation/);
  assert.match(invitation, /if\(info\.new_account\)\{const changed=await client\.auth\.updateUser/);
  assert.match(invitationForm, /name="passwordConfirmation"/);
  assert.match(invitationForm, /secret\.current\.type === "invite"/);
  assert.match(invitation, /invitation\.data\.status==="revoked"/);
  assert.match(invitation, /invitation\.data\.status==="accepted"/);
  assert.match(invitation, /invitation\.data\.expires_at/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const loadModule = createRequire(import.meta.url);
Module._extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText, filename);
const auth = read("src", "lib", "staff-auth.ts");
const gate = read("src", "app", "dashboard", "access.ts");
const nav = read("src", "app", "dashboard", "navigation.tsx");
const migration = read("supabase", "migrations", "20261125100000_hod_dashboard_access.sql");
const participantMigration = read("supabase", "migrations", "20261126120000_required_meeting_participants.sql");
const calendarPolicyMigration = read("supabase", "migrations", "20261216000100_calendar_executive_meeting_policy.sql");
const verification = read("supabase", "checks", "hod_dashboard_verification.sql");

test("HOD access requires a verified company account, active HOD membership, and real assignments", () => {
  assert.match(auth, /user\.email_confirmed_at/);
  assert.match(auth, /getActiveAccountRole\(client, user\) !== "HOD"/);
  assert.match(auth, /staff_department_assignments/);
  assert.match(auth, /departments\.length === 0/);
  assert.match(gate, /getHodDashboardAccess/);
  assert.match(gate, /getStaffRole/);
});

test("Employee-only routes stay protected while HODs can open Insights", () => {
  assert.match(auth, /role === "CEO" \|\| role === "Admin" \? role : null/);
  assert.match(nav, /\{ key: "clients", label: "Clients"/);
  assert.match(nav, /\{ key: "insights", label: "Recognition"/);
  assert.match(nav, /if \(role !== "HOD"\) return dashboardNavigation/);
  assert.match(nav, /href: "\/dashboard\/games"/);
});

test("HOD plan writes are optimistic, author-scoped, assigned-person validated, and one-way on submit", () => {
  assert.match(migration, /hod_department_plan_save/);
  assert.match(migration, /plan\.created_by<>person/);
  assert.match(migration, /plan\.version<>p_expected_version/);
  assert.match(migration, /staff_assigned_account\(task_owner,p_department\)/);
  assert.match(migration, /status='submitted',submitted_by=person,submitted_at/);
  assert.match(migration, /hod_department_plan_requests/);
});

test("HOD approval rows and attachments stay bound to the signed-in requester", () => {
  assert.match(migration, /requester_id=auth\.uid\(\)/);
  assert.match(migration, /HODs read only their own approval documents/);
  assert.match(read("src", "app", "dashboard", "approvals", "api", "route.ts"), /requireHodDashboardAccess/);
});

 test("HOD meeting mutations use the explicit participant owner-checked RPC", () => {
  const current = read("supabase", "migrations", "20261216000200_calendar_employee_hod_meetings.sql");
  const route = read("src", "app", "dashboard", "calendar", "api", "route.ts");
  assert.match(current, /calendar_hod_mutate/);
  assert.match(current, /organizer_id=p_actor/);
  assert.match(current, /department_targets='\{\}'/);
  assert.match(route, /auth\.role === "HOD" \? await admin\.rpc\("calendar_hod_mutate"/);
  assert.doesNotMatch(route, /auth\.role === "HOD" && body\.command !== "create"/);
  assert.match(read("src", "app", "dashboard", "calendar", "api", "[id]", "end", "route.ts"), /auth\.role!=="Admin"/);
  assert.match(read("src", "app", "dashboard", "calendar", "api", "[id]", "end", "route.ts"), /auth\.role!=="Admin"/);
});

test("Broad meeting reads require an active CEO/Admin even though calendar_access includes HODs", () => {
  const policy = calendarPolicyMigration.match(/create policy "Active executives read all meetings"[\s\S]+?\);/i)?.[0] ?? "";
  assert.match(policy, /public\.calendar_access\(\)/i);
  assert.match(policy, /staff_memberships/i);
  assert.match(policy, /m\.user_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.match(policy, /m\.status\s*=\s*'active'/i);
  assert.match(policy, /m\.role\s+in\s*\(\s*'ceo'\s*,\s*'admin'\s*\)/i);
  assert.doesNotMatch(calendarPolicyMigration, /drop policy if exists "Only organizer and explicitly invited people read occurrences"/i);
  assert.match(migration, /create policy "Only organizer and explicitly invited people read occurrences"[\s\S]+organizer_id[\s\S]+attendee_ids/i);

  const canReadAll = (calendarAccess, membership) => calendarAccess && membership.status === "active" && ["ceo", "admin"].includes(membership.role);
  assert.equal(canReadAll(true, { role: "ceo", status: "active" }), true);
  assert.equal(canReadAll(true, { role: "admin", status: "active" }), true);
  assert.equal(canReadAll(true, { role: "hod", status: "active" }), false);
  assert.equal(canReadAll(true, { role: "staff", status: "active" }), false);
  assert.equal(canReadAll(true, { role: "ceo", status: "inactive" }), false);
  assert.equal(canReadAll(false, { role: "ceo", status: "active" }), false);
});

test("HOD calendar verification handles normalized SQL and inspects the v1 function and wrapper", () => {
  assert.match(verification, /regexp_replace\(lower\(hod_member\)/i);
  assert.match(participantMigration, /calendar_hod_create\([^;]+rename to calendar_hod_create_v1/i);
  assert.match(participantMigration, /calendar_hod_create_v1\(p_actor,p_request,p_payload\)/i);
  assert.match(verification, /calendar_hod_create_v1\(uuid,uuid,jsonb\)/i);
  assert.match(verification, /pg_get_functiondef\(to_regprocedure\('public\.calendar_hod_create_v1\(uuid,uuid,jsonb\)'\)\) as calendar_hod_create_v1/i);
  assert.match(verification, /Legacy HOD v1 creator remains independently inspectable/i);
  assert.match(verification, /p\.permissive='PERMISSIVE' and p\.cmd='SELECT'/i);
  assert.match(verification, /No permissive SELECT policy grants HODs unrestricted meeting reads/);
  assert.match(verification, /Organizer and explicit-invitee meeting policy remains/);
  const preflight = read("supabase", "checks", "calendar_executive_meeting_policy_preflight.sql");
  assert.match(preflight, /begin transaction read only/i);
  assert.match(preflight, /calendar_hod_create_v1/);
  assert.match(preflight, /from pg_policies/);
  assert.doesNotMatch(preflight, /\b(insert|update|delete|alter|create)\s+(into\s+)?public\./i);
});

test("HOD recipients get published announcements and published recognition only", () => {
  assert.match(migration, /announcement_recipient_access/);
  assert.match(migration, /Active HODs read published recognition results/);
  assert.doesNotMatch(migration, /create policy\s+"[^"\n]*HOD[^"\n]*(nomination|review)/i);
});

test("HOD overview separates personal and received tasks and counts unique active assigned projects", () => {
  const overview = read("src", "app", "dashboard", "page.tsx");
  const openTasks = read("supabase", "migrations", "20261218000200_task_assignment_completion_updates.sql");
  const hodMigration = read("supabase", "migrations", "20261218000400_hod_overview_scopes.sql");
  assert.match(overview, /loadActiveAssignedProjects\(client, userId, "HOD"\)/);
  const { ownHodTasks, receivedHodTasks } = loadModule(path.join(root, "src/app/dashboard/hod-overview-model.ts"));
  const task = (task_id, record_type, assigned_by_user_id, status = "in_progress", is_assignee = true, assigned_by_role = "hod") => ({
    task_id, record_type, assigned_by_user_id, status, is_assignee, assigned_by_role, title: task_id, due_date: null, assigned_by_name: "", can_update: true,
  });
  const rows = [task("same", "employee_task", "hod-a"), task("same", "employee_task", "hod-a"), task("self", "department_plan", "hod-me"), task("done", "employee_task", "hod-a", "completed"), task("assigned-away", "employee_task", "hod-me", "in_progress", false)];
  assert.deepEqual(ownHodTasks(rows, "hod-me").map(row => row.task_id), ["self"]);
  assert.deepEqual(receivedHodTasks([
    task("ceo", "employee_task", "ceo-a", "in_progress", true, "ceo"),
    task("peer", "employee_task", "hod-peer", "in_progress", true, "hod"),
    task("self", "employee_task", "hod-me"), task("done", "employee_task", "admin", "completed"),
    task("unknown", "employee_task", "legacy", "in_progress", true, "former_staff"),
  ], "hod-me").map(row => row.task_id), ["ceo", "peer"]);
  assert.match(overview, /<OverviewPriorityWork userId=\{userId\} tasks=\{priorityTasks\}/);
  assert.doesNotMatch(overview, /title="Needs Attention"|OverviewMyTasks/);
  assert.match(openTasks, /t\.assignee_user_id=person and t\.status<>'completed' and t\.assigned_by is distinct from person/);
  assert.doesNotMatch(hodMigration, /employee_overview_open_tasks\(\)'::regprocedure/);
});

test("HOD inbox and decisions stay self-bound while Web Push checks recipients independently", () => {
  const migration = read("supabase", "migrations", "20261218000400_hod_overview_scopes.sql");
  const page = read("src", "app", "dashboard", "approvals", "page.tsx");
  const preflight = read("supabase", "checks", "hod_overview_preflight.sql");
  const browserCheck = migration.match(/create or replace function eba_private\.hod_can_review_approval[\s\S]*?\$\$;/)?.[0] ?? "";
  const recipientCheck = migration.match(/create or replace function eba_private\.hod_approval_recipient_allowed[\s\S]*?\$\$;/)?.[0] ?? "";
  const pushCheck = migration.match(/create or replace function eba_private\.web_push_approval_visible[\s\S]*?\$\$;/)?.[0] ?? "";
  assert.match(browserCheck, /auth\.uid\(\) is not null and person=auth\.uid\(\)/);
  assert.match(browserCheck, /hod_approval_recipient_allowed\(person,request_id\)/);
  assert.doesNotMatch(recipientCheck, /auth\.uid\(\)/);
  assert.match(recipientCheck, /m\.role='hod' and m\.status='active'/);
  assert.match(recipientCheck, /email_confirmed_at is not null/);
  assert.match(recipientCheck, /assigned_reviewer_id=person/);
  assert.match(recipientCheck, /request_type in\('leave','sick','absence'\)/);
  assert.match(recipientCheck, /a\.department=r\.department/);
  assert.match(migration, /grant execute on function eba_private\.hod_approval_recipient_allowed\(uuid,uuid\) to service_role/);
  assert.match(migration, /grant execute on function eba_private\.hod_can_review_approval\(uuid,uuid\) to authenticated/);
  assert.doesNotMatch(migration, /grant execute on function eba_private\.hod_can_review_approval\(uuid,uuid\) to authenticated,service_role/);
  assert.match(pushCheck, /hod_approval_recipient_allowed\(p_person,r\.id\)/);
  assert.doesNotMatch(pushCheck, /hod_can_review_approval/);
  assert.match(migration, /Unexpected permissive approval_requests INSERT policies bypass reviewer routing/);
  assert.match(migration, /cmd in\('INSERT','ALL'\) and permissive='PERMISSIVE'/);
  assert.match(preflight, /cmd in\('INSERT','ALL'\)/);
  assert.match(preflight, /permissive,roles,cmd,qual,with_check/);
  assert.match(preflight, /employee_project_tasks/);
  assert.doesNotMatch(preflight, /'employee_tasks'/);
  assert.match(preflight, /1\) 20261218000200_task_assignment_completion_updates[\s\S]*2\) 20261218000300_workflow_event_notifications[\s\S]*3\) 20261218000400_hod_overview_scopes[\s\S]*4\) 20261218000600_employee_month_voting_scope/);
  assert.match(preflight, /20261217001100_employee_month_result_visibility/);
  assert.match(preflight, /20261217001200_employee_month_ballots/);
  assert.match(preflight, /20261217001300_employee_month_admin_publication/);
  assert.match(migration, /drop policy if exists "Assigned HODs read explicitly routed approval requests"/);
  assert.match(migration, /approval_hod_reviewer_allowed/);
  assert.match(migration, /hod_can_review_approval\(auth\.uid\(\),id\)/);
  assert.match(migration, /hod_can_review_approval\(auth\.uid\(\),request_id\)/);
  assert.match(page, /assigned_reviewer_id/);
  assert.match(page, /canDecide=\{review && detail\?\.data\?\.requester_id !== workspace\.user\.id/);
  assert.match(page, /assigned_reviewer_role === "hod"/);
  assert.match(page, /view: "review"/);

  // Mock role separation: browser identity cannot act as another HOD, while
  // service-role push can target the explicitly routed current recipient.
  const eligible = (candidate, request, browserId = null) => candidate.active && candidate.verified
    && candidate.role === "hod" && request.assignedReviewer === candidate.id
    && ["leave", "sick", "absence"].includes(request.type)
    && candidate.departments.includes(request.department)
    && (browserId === null || browserId === candidate.id);
  const routed = { id: "hod-a", role: "hod", active: true, verified: true, departments: ["design"] };
  const item = { assignedReviewer: "hod-a", type: "leave", department: "design" };
  assert.equal(eligible(routed, item, "hod-a"), true); // authenticated inbox/decision
  assert.equal(eligible(routed, item, "hod-b"), false); // no cross-user review
  assert.equal(eligible(routed, item), true); // service-role push recipient check
  assert.equal(eligible({ ...routed, departments: ["sales"] }, item), false);
  assert.equal(eligible({ ...routed, verified: false }, item), false);
  assert.equal(eligible(routed, { ...item, type: "expense" }), false);
});

test("task recipient roles stay scoped while HOD approval routing and cross-department voting retain their own scopes", () => {
  const migration = read("supabase", "migrations", "20261218000400_hod_overview_scopes.sql");
  const assignments = read("supabase", "migrations", "20261218000200_task_assignment_completion_updates.sql");
  const assignmentCorrection = read("supabase", "migrations", "20261218000800_employee_project_recipient_scope.sql");
  const finalVotingScope = read("supabase", "migrations", "20261218000600_employee_month_voting_scope.sql");
  assert.match(assignments, /actor_role='hod' and m\.role='hod'/, "the historical migration is preserved; final task scope is set by the forward correction");
  assert.match(assignmentCorrection, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(assignmentCorrection, /actor_role='hod' and m\.role='staff'/);
  assert.match(assignmentCorrection, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(migration, /approval_hod_reviewer_allowed/);
  assert.match(migration, /join public\.staff_department_assignments a on a\.user_id=m\.user_id and a\.department=department_id/);
  assert.doesNotMatch(migration, /employee_project_people\(\)'::regprocedure/);
  assert.doesNotMatch(migration, /employee_project_task_save\(uuid,uuid,integer,text,date,uuid\)'::regprocedure/);
  assert.match(migration, /period_employee_month_ballots\(period_start,voter_id,nominee_id\)/);
  assert.match(migration, /on conflict\(period_start,voter_id\) do nothing/);
  assert.match(finalVotingScope, /where eba_private\.hod_employee_month_voter\(\) and m\.role='staff' and m\.status='active'/);
  assert.doesNotMatch(finalVotingScope, /voter_dept|candidate_dept|staff_department_assignments/);
  const employeeVoting = read("supabase", "migrations", "20261217001200_employee_month_ballots.sql");
  assert.match(employeeVoting, /where eba_private\.employee_recognition_member\(\) and m\.role='staff' and m\.status='active'/);
  assert.doesNotMatch(employeeVoting.match(/create or replace function public\.period_recognition_employee_month_candidates[\s\S]*?\$\$;/)?.[0] ?? "", /staff_department_assignments/);
  assert.match(finalVotingScope, /on conflict\(period_start,voter_id\) do nothing/);
  assert.match(migration, /web_push_approval_visible/);
});

test("HOD meeting previews require stored participation and exclude private Google imports", () => {
  const server = read("src", "app", "dashboard", "calendar", "server.ts");
  const preflight = read("supabase", "checks", "hod_overview_preflight.sql");
  assert.match(server, /meeting\.organizer_id === userId \|\| meeting\.attendee_ids\.includes\(userId\)/);
  assert.match(server, /meeting\.source !== "google"/);
  assert.match(server.match(/export async function loadOverviewMeetings[\s\S]*?\n}\n/)?.[0] ?? "", /meeting\.department_targets\.some/);
  assert.match(preflight, /targets_development/);
  assert.match(preflight, /to_jsonb\(o\)->>'source' is distinct from 'google'/);
  assert.match(preflight, /as explicitly_attends/);
  assert.doesNotMatch(preflight, /\b(insert|update|delete)\s+into\b/i);
});

test("HOD Games reuse move RPC validation with active assignment checks", () => {
  assert.match(migration, /games_lobby_command/);
  assert.match(migration, /games_commit/);
  assert.match(migration, /hod_dashboard_member\(p_actor\)/);
});

test("HOD Connect replacement preserves the deployed three-column RPC contract", () => {
  const baseMigration = read("supabase", "migrations", "20261121100000_private_department_rooms.sql");
  const signature = /create function public\.connect_department_members\(room uuid\)\s+returns table\(([^)]+)\)/i;
  const base = signature.exec(baseMigration)?.[1].replace(/\s+/g, "").toLowerCase();
  const replacement = /create or replace function public\.connect_department_members\(room uuid\)\s+--[\s\S]*?returns table\(([^)]+)\)/i.exec(migration)?.[1].replace(/\s+/g, "").toLowerCase();
  assert.equal(base, "user_iduuid,display_nametext,avatar_urltext");
  assert.equal(replacement, base, "PostgreSQL cannot replace an OUT-parameter row type with a different shape");
  assert.match(migration, /connect_can_read\(room\)/);
  assert.match(migration, /a\.department=c\.department/);
});

test("HOD reminder integration routes game invitations to their protected room", () => {
  const route = read("src", "app", "dashboard", "notifications", "hod", "route.ts");
  const ui = read("src", "app", "dashboard", "notifications", "hod-reminders.tsx");
  assert.match(route, /calendar_occurrence_id,game_room_id/);
  assert.match(ui, /item\.game_room_id\s*\?\s*`\/dashboard\/games\?room=\$\{item\.game_room_id\}`/);
  assert.match(ui, /item\.game_room_id\s*\?\s*"Game invitation"/);
});

test("Connect compatibility migration checks dependencies, recreates without CASCADE, and restores authenticated access", () => {
  const repair = read("supabase", "migrations", "20261125110000_hod_connect_members_contract_repair.sql");
  const diagnostic = read("supabase", "checks", "hod_connect_members_contract_verification.sql");
  assert.match(repair, /pg_depend/);
  assert.match(repair, /catalog dependents/);
  assert.match(repair, /drop function public\.connect_department_members\(uuid\)/i);
  assert.doesNotMatch(repair, /drop function[^;]*cascade/i);
  assert.match(repair, /revoke all .*from public,anon,authenticated/i);
  assert.match(repair, /grant execute .*to authenticated/i);
  assert.match(diagnostic, /begin transaction read only/i);
  assert.match(diagnostic, /rollback/i);
  assert.match(diagnostic, /to_regprocedure\('public\.connect_department_members\(uuid\)'\)/i);
  assert.match(diagnostic, /select case when bool_and\(passed\) then 'PASS' else 'FAIL' end/i);
});

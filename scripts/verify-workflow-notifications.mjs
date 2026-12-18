import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("workflow producer migration covers event types, version keys, actor exclusion and recipient rechecks", async () => {
  const sql = await read("supabase/migrations/20261218000300_workflow_event_notifications.sql");
  const publisher = await read("supabase/migrations/20261121120000_announcements.sql");
  const webPush = await read("supabase/migrations/20261217001800_web_push_outbox.sql");
  for (const type of ["plan_submitted", "task_assigned", "announcement_published", "meeting_changed", "meeting_withdrawn", "game_response"]) {
    assert.match(sql, new RegExp(`'${type}'`));
  }
  assert.match(sql, /unique\(event_type,record_id,revision,recipient_id\)/);
  assert.match(sql, /target_path text not null check\(target_path ~ '\^\/dashboard/);
  assert.match(sql, /select e\.target_path from public\.workflow_notification_events/);
  assert.match(sql, /p_actor=p_recipient/);
  assert.match(sql, /m\.role in\('ceo','admin'\)/);
  assert.match(sql, /t\.assignment_version=e\.revision/);
  assert.match(sql, /i\.assigned_by_role in\('ceo','admin','hod'\)/);
  assert.match(sql, /r\.audience_type='company' or exists\(select 1 from public\.staff_department_assignments/);
  assert.match(sql, /p_person=any\(o\.attendee_ids\)/);
  assert.match(sql, /i\.status in\('accepted','declined','expired'\)/);
  assert.match(sql, /workflow_event_visible_to_self\(workflow_event_id\)/);
  assert.match(sql, /workflow_event_recipient_current\(eba_private\.web_push_try_bigint/);
  assert.match(sql, /Could not safely extend Web Push claim event rendering/);
  assert.match(sql, /pg_get_functiondef\('public\.web_push_claim_outbox\(integer\)'::regprocedure\)/);
  assert.match(webPush, /q\.claim_token=p_claim_token/);
  assert.match(sql, /old_check/);
  assert.match(sql, /m\.user_id is distinct from new\.requester_id/);
  assert.match(sql, /new\.reviewer_id is distinct from new\.requester_id/);
  assert.match(sql, /department_task_recipient_access\(i\.id,p_person\)/);
  assert.match(sql, /meeting_withdrawn/);
  assert.match(sql, /o\.version=e\.revision/);
  assert.match(sql, /o\.source is distinct from 'google'/);
  assert.match(sql, /coalesce\(new\.attendee_ids,'\{\}'::uuid\[\]\)/);
  assert.match(sql, /coalesce\(old\.attendee_ids,'\{\}'::uuid\[\]\)/);
  assert.match(sql, /tab=assigned-to-me#task-%s/);
  assert.match(sql, /new\.action<>'published'/);
  assert.match(publisher, /values\(new_id,1,person,'created'\),\(new_id,1,person,'published'\)/);
  assert.match(publisher, /values\(rec\.id,rec\.current_revision,person,'published'\)/);
  assert.match(sql, /17000700[\s\S]*17001400/);
});

test("department assignment inbox and Web Push use the same recipient-ID eligibility", async () => {
  const task = await read("supabase/migrations/20261218000200_task_assignment_completion_updates.sql");
  const workflow = await read("supabase/migrations/20261218000300_workflow_event_notifications.sql");
  const preflight = await read("supabase/checks/workflow_notifications_preflight.sql");
  assert.match(task, /department_task_recipient_access\(p_item uuid,p_person uuid\)/);
  const access = task.slice(task.indexOf("create or replace function eba_private.department_task_recipient_access"), task.indexOf("revoke all on function eba_private.department_task_recipient_access"));
  assert.match(access, /p_person/);
  assert.match(access, /m\.role='hod' and eba_private\.hod_in_department\(p_person,p\.department\)/);
  assert.match(access, /m\.role='staff' and exists\(select 1 from public\.staff_department_assignments/);
  assert.doesNotMatch(access, /auth\.uid\(\)/);
  assert.match(workflow, /department_task_recipient_access\(i\.id,p_person\)/);
  assert.match(workflow, /workflow_event_recipient_current\(eba_private\.web_push_try_bigint/);
  assert.match(preflight, /17000700/);
  assert.match(preflight, /17001400/);
});

test("meeting transitions notify current invitees and send content-free withdrawals", async () => {
  const sql = await read("supabase/migrations/20261218000300_workflow_event_notifications.sql");
  const withdrawalTest = await read("supabase/tests/workflow_meeting_withdrawal.sql");
  const verification = await read("supabase/checks/workflow_notifications_verification.sql");
  const trigger = sql.slice(sql.indexOf("create function eba_private.notify_meeting_changes"), sql.indexOf("revoke all on function eba_private.notify_meeting_changes"));
  const emitter = sql.slice(sql.indexOf("create function eba_private.emit_workflow_notification"), sql.indexOf("revoke all on function eba_private.emit_workflow_notification"));
  assert.match(trigger, /foreach attendee in array current_attendees/);
  assert.match(trigger, /foreach attendee in array coalesce\(/);
  assert.match(trigger, /emit_workflow_notification\('meeting_withdrawn'/);
  assert.match(emitter, /p_type='meeting_withdrawn' then target:='\/dashboard\/calendar'/);
  assert.match(trigger, /if new\.source='google' or \(tg_op='UPDATE' and old\.source='google'\) then return new/);
  const transition = (before, after) => ({ current: after.filter(id => id !== "organizer"), withdrawn: before.filter(id => !after.includes(id) && id !== "organizer") });
  assert.deepEqual(transition([], []), { current: [], withdrawn: [] });
  assert.deepEqual(transition([], ["organizer", "new-invitee"]), { current: ["new-invitee"], withdrawn: [] });
  assert.deepEqual(transition(["organizer", "old-invitee"], ["organizer"]), { current: [], withdrawn: ["old-invitee"] });
  assert.match(sql, /return e\.target_path='\/dashboard\/calendar' and exists\([\s\S]*o\.version=e\.revision[\s\S]*p_person<>o\.organizer_id and not \(p_person=any/);
  assert.match(withdrawalTest, /event_type='meeting_withdrawn'[\s\S]*recipient_id='f3000000-0000-4000-8000-000000000002'/);
  assert.match(withdrawalTest, /if event_count<>1/);
  assert.match(withdrawalTest, /if inbox_count<>1/);
  assert.match(withdrawalTest, /recipient_id='f3000000-0000-4000-8000-000000000001'/);
  assert.match(withdrawalTest, /target_path<>'\/dashboard\/calendar'/);
  assert.match(withdrawalTest, /array\['title','agenda','starts_at','ends_at','join_url'\]/);
  assert.match(verification, /emit_workflow_notification\(text,uuid,bigint,uuid,uuid\)/);
  assert.match(verification, /meeting_withdrawn.*dashboard\/calendar/s);
});

test("notification links resolve to current task, plan, announcement, meeting and game UI", async () => {
  const sql = await read("supabase/migrations/20261218000300_workflow_event_notifications.sql");
  const projects = await read("src/app/dashboard/projects/page.tsx");
  const taskUi = await read("src/app/dashboard/projects/employee-projects.tsx");
  const planUi = await read("src/app/dashboard/projects/submitted-department-plans.tsx");
  const announcements = await read("src/app/dashboard/announcements/history-list.tsx");
  const calendar = await read("src/app/dashboard/calendar/page.tsx");
  const games = await read("src/app/dashboard/games/page.tsx");
  assert.match(sql, /tab=assigned-to-me#task-%s/);
  assert.match(projects, /id: "assigned-to-me", label: "Assigned to Me"/);
  assert.match(taskUi, /id=\{`task-\$\{task\.task_id\}`\}/);
  assert.match(planUi, /id=\{`plan-\$\{plan\.id\}`\}/);
  assert.match(announcements, /id=\{`announcement-\$\{entry\.id\}`\}/);
  assert.match(calendar, /initialMeetingId=\{meeting/);
  assert.match(games, /roomId = typeof room === "string"/);
});

test("Projects recipient scope follows role eligibility while HOD reviewer routing remains separate", async () => {
  const base = await read("supabase/migrations/20261218000200_task_assignment_completion_updates.sql");
  const scope = await read("supabase/migrations/20261218000400_hod_overview_scopes.sql");
  const correction = await read("supabase/migrations/20261218000800_employee_project_recipient_scope.sql");
  assert.match(correction, /actor_role in\('ceo','admin'\) and m\.role in\('staff','hod','admin'\)/);
  assert.match(correction, /actor_role='hod' and m\.role='staff'/);
  assert.match(correction, /actor_role='hod' and m\.role='hod' and exists\(/);
  assert.match(correction, /p_assignee=person and m\.role::text=actor_role/);
  assert.match(correction, /Employees cannot assign work to another person/);
  assert.match(scope, /approval_hod_reviewer_allowed/);
  assert.match(scope, /join public\.staff_department_assignments a on a\.user_id=m\.user_id and a\.department=department_id/);
  assert.match(base, /actor_role='staff' and \(task\.assignee_user_id is distinct from person/);
});

test("combined workflow preflight is read-only and lists the Games and HOD-scope dependencies", async () => {
  const preflight = await read("supabase/checks/task_workflow_rollout_preflight.sql");
  assert.match(preflight, /begin transaction read only/i);
  assert.match(preflight, /rollback/i);
  assert.match(preflight, /20261217000700[\s\S]*20261217001400[\s\S]*20261217001800/);
  assert.match(preflight, /20261218000100[\s\S]*20261218000200[\s\S]*20261218000300[\s\S]*20261218000400/);
  assert.doesNotMatch(preflight, /^\s*(insert|update|delete|alter|create|drop)\s/im);
});

test("existing chat notifications still suppress alerts for the currently viewed room", async () => {
  const sql = await read("supabase/migrations/20261217001700_connect_active_chat_notifications.sql");
  assert.match(sql, /not eba_private\.connect_user_is_viewing\(p\.user_id, new\.conversation_id\)/);
  assert.match(sql, /not eba_private\.connect_user_is_viewing\(member\.user_id, new\.conversation_id\)/);
  assert.match(sql, /member\.user_id<>new\.sender_id/);
});

test("plan submissions share the compact renderer across both authorized dashboard paths", async () => {
  const component = await read("src/app/dashboard/projects/submitted-department-plans.tsx");
  const page = await read("src/app/dashboard/projects/page.tsx");
  const bellClient = await read("src/app/dashboard/notifications/bell-client.tsx");
  assert.match(component, /<th scope="col">Task<\/th>[\s\S]*<th scope="col">Assignee<\/th>[\s\S]*<th scope="col">Due date<\/th>[\s\S]*<th scope="col">Status<\/th>/);
  assert.match(component, /id=\{`plan-\$\{plan\.id\}`\}/);
  assert.match(component, /<summary>View details<\/summary>/);
  assert.match(component, /department_plan_attachments\.length > 0/);
  assert.match(page, /plan\.status === "submitted"\) return <SubmittedDepartmentPlans/);
  assert.match(page, /submittedPlans\.length \? <SubmittedDepartmentPlans plans=\{submittedPlans\}/);
  assert.match(page, /plan\.created_by === userId && <HodPlanEditor/);
  assert.match(bellClient, /href=\{item\.href\}/);
});

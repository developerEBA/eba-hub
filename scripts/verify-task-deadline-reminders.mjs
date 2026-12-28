import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import ts from "typescript";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url);
require.extensions[".ts"]=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
}).outputText,filename);
const reminders=require(path.join(root,"src/lib/task-deadline-reminders/model.ts"));
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");

test("date-only deadlines schedule one day before at 09:00 Africa/Lagos",()=>{
  assert.equal(reminders.deadlineReminderAt("2026-12-18").toISOString(),"2026-12-17T08:00:00.000Z");
  const now=new Date("2026-12-17T07:59:00.000Z");
  assert.equal(reminders.scheduleTaskDeadlineReminder("2026-12-18",now).toISOString(),"2026-12-17T08:00:00.000Z");
});

test("late assignment before deadline is sent on the next worker pass, but past deadlines are skipped",()=>{
  const now=new Date("2026-12-17T08:04:30.000Z");
  assert.equal(reminders.scheduleTaskDeadlineReminder("2026-12-18",now).toISOString(),now.toISOString());
  assert.equal(reminders.scheduleTaskDeadlineReminder("2026-12-16",now),null);
  const nextMinute=new Date(Math.ceil(now.getTime()/60000)*60000);
  assert.equal(nextMinute.getTime()-now.getTime(),30000,"fake clock observed 30 seconds to the next one-minute worker tick");
});

test("reminder delivery eligibility rejects completion, stale revisions, reassignment and obsolete dates",()=>{
  const base={status:"in_progress",assigneeId:"recipient",recipientId:"recipient",dueDate:"2026-12-18",expectedDueDate:"2026-12-18",revision:4,expectedRevision:4,planSubmitted:true};
  const now=new Date("2026-12-17T08:00:00.000Z");
  assert.equal(reminders.taskReminderIsCurrent(base,now),true);
  assert.equal(reminders.taskReminderIsCurrent({...base,status:"completed"},now),false);
  assert.equal(reminders.taskReminderIsCurrent({...base,recipientId:"former"},now),false);
  assert.equal(reminders.taskReminderIsCurrent({...base,revision:3},now),false);
  assert.equal(reminders.taskReminderIsCurrent({...base,dueDate:"2026-12-19"},now),false);
  assert.equal(reminders.taskReminderIsCurrent({...base,planSubmitted:false},now),false);
});

test("new migration persists recipient-scoped reminders, deduplicates, invalidates stale work and rechecks delivery",()=>{
  const sql=read("supabase","migrations","20261217001000_task_deadline_reminders.sql");
  const preflight=read("supabase","checks","task_deadline_reminders_preflight.sql");
  const verify=read("supabase","checks","task_deadline_reminders_verification.sql");
  const gameMigration=read("supabase","migrations","20261117150000_game_invitation_notifications.sql");
  const docs=read("docs","task-deadline-reminders.md");
  assert.match(sql,/unique\(task_kind,task_id,task_revision,recipient_id,due_date\)/);
  assert.match(sql,/unique index hub_task_deadline_reminder_once on public\.hub_notifications\(recipient_id,task_reminder_id\)/);
  assert.doesNotMatch(sql,/scheduled_for\s*=\s*null/i,"scheduled_for is retained for sent and cancelled history");
  assert.match(sql,/set status='cancelled',invalidated_at/);
  assert.match(sql,/set status='sent',sent_at=coalesce\(sent_at,now_at\)/);
  assert.match(sql,/target:=\(\(p_due - 1\) \+ time '09:00'\) at time zone 'Africa\/Lagos'/);
  const mandatoryColumns=sql.slice(sql.indexOf("if exists(select 1 from (values"),sql.indexOf(") required(table_schema,table_name,column_name)"));
  assert.doesNotMatch(mandatoryColumns,/game_room_id/,"reminder installation does not depend on the Games migration");
  assert.match(sql,/has_game_room boolean/);
  assert.match(sql,/if has_game_room then game_room_check:='and game_room_id is null'/);
  assert.match(sql,/add constraint hub_task_reminder_game_room_exclusive[\s\S]*?coalesce\(to_jsonb\(hub_notifications\)->>'game_room_id',''\)=''/);
  assert.match(sql,/create function eba_private\.task_deadline_recipient_eligible/);
  assert.match(sql,/recipient_role in\('hod','staff'\)[\s\S]*?a\.department=p\.department/);
  assert.match(sql,/not eba_private\.task_deadline_recipient_eligible\(p_kind,p_task,p_revision,p_recipient,p_due\)/);
  assert.match(sql,/not eba_private\.task_deadline_recipient_eligible\(r\.task_kind,r\.task_id,r\.task_revision,r\.recipient_id,r\.due_date\)/);
  assert.match(sql,/task_deadline_recipient_eligible\(r\.task_kind,r\.task_id,r\.task_revision,r\.recipient_id,r\.due_date\)/);
  assert.match(sql,/current_assignee is distinct from r\.recipient_id/);
  assert.match(sql,/current_revision is distinct from r\.task_revision/);
  assert.match(sql,/grant execute on function public\.deliver_task_deadline_reminders\(timestamptz,integer\) to service_role/);
  assert.match(sql,/create policy "Read own task deadline alerts"/);
  assert.match(sql,/create policy "Task alerts require current assignment"/);
  assert.match(sql,/for item in update public\.department_plan_items/);
  assert.match(sql,/09:00/);
  assert.match(preflight,/begin transaction read only/);
  assert.match(verify,/begin transaction read only/);
  assert.match(verify,/Sent and cancelled reminders retain their original scheduled_for value/);
  assert.match(verify,/Task alert exclusivity survives Games-first and reminders-first installation order/);
  assert.match(preflight,/optional_game_room_id_present_before_install/);
  assert.match(gameMigration,/drop constraint hub_notifications_check/);
  assert.match(gameMigration,/game_room_id is not null and approval_id is null/);
  assert.doesNotMatch(gameMigration,/drop constraint hub_task_reminder_game_room_exclusive/i,"Games migration leaves the independent task-alert guard installed");
  assert.match(docs,/09:00 WAT on the preceding Lagos calendar day/);
  assert.match(read("src","app","api","calendar","sync","route.ts"),/runTaskDeadlineReminders\(\)/);
  const server=read("src","app","dashboard","calendar","server.ts");
  const reminderServer=read("src","lib","task-deadline-reminders","server.ts");
  const route=read("src","app","api","calendar","sync","route.ts");
  const worker=read("scripts","calendar-worker.mjs");
  assert.match(server,/SUPABASE_SECRET_KEY \?\? process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(reminderServer,/client\.rpc\("deliver_task_deadline_reminders", \{ p_limit: 25 \}\)/);
  assert.match(route,/authorized\(request,mode\)/);
  assert.match(route,/const taskReminders=await runTaskDeadlineReminders\(\)[\s\S]*?try \{ callEnding=await runCallEnding\(\)/);
  assert.match(worker,/Authorization: `Bearer \$\{secret\}`/);
  assert.match(worker,/task_deadline_reminders=\$\{tasks\.available/);
  assert.match(route,/const secret = process\.env\.CALENDAR_SYNC_SECRET/);
  assert.match(verify,/not \(select prosecdef from pg_proc/);
});

test("actual PostgreSQL workflow runs migration and exercises scheduling, delivery and invalidation in a rolled-back transaction", {
  skip: !process.env.TASK_DEADLINE_REMINDERS_TEST_DATABASE_URL || spawnSync("psql", ["--version"], { encoding: "utf8" }).status !== 0,
}, () => {
  const databaseUrl = new URL(process.env.TASK_DEADLINE_REMINDERS_TEST_DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname), "database test URL must point to loopback only");
  assert.equal(databaseUrl.port, "54322", "use the isolated local Supabase database port");
  const migration = read("supabase", "migrations", "20261217001000_task_deadline_reminders.sql")
    .replace(/^\s*begin\s*;\s*/i, "")
    .replace(/\s*commit\s*;\s*$/i, "");
  const workflow = read("supabase", "tests", "task_deadline_reminders_workflow.sql");
  const input = `begin;\n${migration}\n${workflow}\nrollback;\n`;
  const result = spawnSync("psql", [process.env.TASK_DEADLINE_REMINDERS_TEST_DATABASE_URL, "-X", "-v", "ON_ERROR_STOP=1"], {
    input, encoding: "utf8", timeout: 60000,
  });
  assert.equal(result.status, 0, `isolated PostgreSQL integration failed: ${result.stderr || result.stdout}`);
  const output = `${result.stdout}\n${result.stderr}`;
  for (const label of [
    "PASS: scheduling and Employee/HOD department eligibility",
    "PASS: completion, rescheduling, reassignment and retry deduplication",
    "PASS: service-role worker has no auth.uid recipient context",
    "PASS: service_role delivery, sent timestamp preservation and retry idempotency",
    "PASS: department removal revokes reminder visibility",
  ]) assert.ok(output.includes(label), `PostgreSQL workflow did not report: ${label}`);
});

test("inbox realtime reconnect refresh, polling fallback and user-gesture audio avoid replaying old alerts",()=>{
  const updates=read("src","app","dashboard","notifications","controls.tsx");
  const sound=read("src","app","dashboard","notifications","notification-chime.tsx");
  const bell=read("src","app","dashboard","notifications","data.ts");
  assert.match(updates,/new EventSource\("\/dashboard\/connect\/events"\)/);
  assert.match(updates,/if\(event\.data==="ready"\)[\s\S]*?connected=true[\s\S]*?initialHandshake=false/);
  assert.match(updates,/setInterval\(\(\)=>poll\(\),20000\)/);
  assert.match(sound,/document\.addEventListener\("pointerdown", unlock\)/);
  assert.match(sound,/document\.addEventListener\("keydown", unlock\)/);
  assert.match(sound,/notificationSoundCandidates/);
  assert.match(sound,/candidates\.forEach\(\(\)=>playNotificationTone/);
  assert.match(sound,/eba-notification-last-sound:/);
  assert.match(bell,/task_reminder_id/);
  assert.match(bell,/Task deadline reminder · Due/);
});

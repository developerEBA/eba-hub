// Optional, isolated PGlite fixture. No database URL, production connection,
// Docker, or staff records. Set PGLITE_MODULE to a local v0.3.15 index.js.
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../supabase/"+p,import.meta.url),"utf8");
test("actual historical reminder migration and Most Improved CHECK execute existing SQL regression fixtures on synthetic PGlite prerequisites",{skip:!process.env.PGLITE_MODULE},async()=>{
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const notices=[];
const onNotice=n=>{notices.push(n.message);console.log(n.message)};
const db=await PGlite.create();
try{
await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create schema eba_private;
grant usage on schema auth,eba_private to authenticated,anon,service_role;
create table auth.users(id uuid primary key,aud text,role text,email text,encrypted_password text,email_confirmed_at timestamptz,created_at timestamptz,updated_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.staff_memberships(user_id uuid primary key,role text,status text);
create table public.staff_department_assignments(user_id uuid,department text);
create table public.department_plans(id uuid primary key,department text,period_kind text,period_start date,title text,status text);
create table public.department_plan_items(id uuid primary key,plan_id uuid references public.department_plans(id),title text,owner text,due_date date,status text,assignee_user_id uuid);
create table public.employee_project_tasks(id uuid primary key,assignee_user_id uuid,due_date date,status text);
create table public.hub_notifications(id bigint generated always as identity primary key,recipient_id uuid,approval_id uuid,message_id bigint,conversation_id uuid,client_message_id bigint,calendar_occurrence_id uuid,calendar_revision integer,calendar_lead_minutes integer,created_at timestamptz default now(),read_at timestamptz,constraint hub_notifications_check check(approval_id is not null or message_id is not null or client_message_id is not null or calendar_occurrence_id is not null));
alter table public.hub_notifications enable row level security;
grant select on public.hub_notifications to authenticated;
grant all on public.hub_notifications to service_role;
grant select on public.department_plan_items,public.department_plans,public.employee_project_tasks to service_role;
`);
const reminder=read("migrations/20261217001000_task_deadline_reminders.sql").replace(/^\s*begin\s*;\s*/i,"").replace(/\s*commit\s*;\s*$/i,"");
await db.exec("begin;"+reminder+read("tests/task_deadline_reminders_workflow.sql")+"rollback;",{onNotice});
for(const text of ["PASS: scheduling and Employee/HOD department eligibility","PASS: completion, rescheduling, reassignment and retry deduplication","PASS: service-role worker has no auth.uid recipient context","PASS: service_role delivery, sent timestamp preservation and retry idempotency","PASS: department removal revokes reminder visibility"])assert(notices.includes(text),text);
console.log("Task-deadline actual migration + unmodified workflow fixture PASS 5/5");
await db.exec(`create table public.period_recognition_nominations(award_type text,period_start date,contributor_ids uuid[],what_they_did text,collaboration text,who_benefited text,what_changed text,evidence_date date,evidence_url text,submitted_by uuid,before_date date,after_date date,before_evidence text,after_evidence text)`);
const repair=read("migrations/20261122140000_most_improved_evidence_constraint_repair.sql");
const actualRepair=repair.slice(repair.indexOf("alter table public.period_recognition_nominations\n  drop constraint"),repair.lastIndexOf("commit;"));
await db.exec(actualRepair);
const chk=await db.query("select convalidated,pg_get_constraintdef(oid) definition from pg_constraint where conname='period_recognition_improvement_evidence_check'");
console.log("Actual historical CHECK:",chk.rows[0]);
assert.equal(chk.rows[0].convalidated,true);
await db.exec(read("tests/most_improved_evidence_constraint.sql").replace(/^\\set[^\n]*\n/,""),{onNotice});
for(const label of ["missing before_date","missing after_date","missing before_evidence","missing after_evidence","blank before_evidence","blank after_evidence","overlong before_evidence","overlong after_evidence","reversed dates","before date before selected month","before date after selected month","after date before selected month","after date after selected month"]) assert(notices.includes("PASS: rejected "+label),label);
assert(notices.includes("PASS: valid in-month before/after evidence was accepted"));
console.log("Most Improved historical CHECK + exact existing regression fixture PASS 14/14");
}finally{await db.close()}
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {pathToFileURL} from "node:url";
const root=new URL("../supabase/migrations/",import.meta.url);
const read=n=>readFileSync(new URL(n,root),"utf8");
const migration=read(readdirSync(root).find(n=>n.endsWith("_lock_completed_project_tasks_and_soft_delete.sql")));
function fn(sql,name){
 const start=sql.toLowerCase().search(new RegExp("create (?:or replace )?function "+name.replace(".","\\.")+"\\(","i"));
 assert(start>=0,name); const tail=sql.slice(start), m=tail.match(/\bas\s+(\$\w*\$)/i); assert(m,name);
 return tail.slice(0,tail.indexOf(m[1],m.index+m[0].length)+m[1].length)+";";
}
test("actual database task deletion, locks, and roles with synthetic rows", {skip:!process.env.PGLITE_MODULE},async()=>{
 const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
 const db=await PGlite.create(), q=async(sql,args=[]) => (await db.query(sql,args)).rows;
 try{
 await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create schema eba_private;
grant usage on schema auth,eba_private to authenticated,anon,service_role;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.staff_memberships(user_id uuid primary key,role text,status text);
create table public.staff_department_assignments(user_id uuid,department text);
create table public.connect_profiles(user_id uuid,display_name text);
create table public.department_plans(id uuid primary key,status text,department text,title text,period_kind text,period_start date);
create table public.department_plan_items(id uuid primary key,plan_id uuid,title text,due_date date,status text,assignee_user_id uuid,assigned_by uuid,assigned_by_role text,completed_at timestamptz,completed_by uuid,created_at timestamptz,deadline_reminder_revision integer default 1);
create table public.department_plan_item_completion_events(id bigint generated always as identity primary key,item_id uuid not null references public.department_plan_items(id),employee_id uuid not null references auth.users(id),reported_at timestamptz not null default statement_timestamp(),event_kind text not null check(event_kind='employee_reported'));
alter table public.department_plan_item_completion_events enable row level security;
revoke all on public.department_plan_item_completion_events from public,anon,authenticated;
create table public.employee_project_tasks(id uuid primary key default gen_random_uuid(),title text,due_date date,status text default 'not_started',assigned_by uuid,assignee_user_id uuid,assignment_version integer default 1,version integer default 1,created_at timestamptz default now(),updated_at timestamptz default now(),assigned_by_role text,deadline_reminder_revision integer default 1);
create table public.employee_project_task_requests(actor_id uuid,request_id uuid,request_hash text,task_id uuid references public.employee_project_tasks(id),primary key(actor_id,request_id));
create table public.employee_project_task_completion_events(id bigint generated always as identity,task_id uuid references public.employee_project_tasks(id),employee_id uuid,assignment_version integer,reported_at timestamptz default now());
create table public.task_deadline_reminders(task_kind text,task_id uuid,status text,invalidated_at timestamptz);
create table public.hub_notifications(id bigint,recipient_id uuid,employee_task_completion_event_id bigint,department_task_completion_event_id bigint);
create table public.workflow_notification_events(id bigint,recipient_id uuid,target_path text,event_type text,record_id uuid,revision bigint,actor_id uuid);
create function eba_private.hod_in_department(p_user uuid,p_department text) returns boolean language sql as $$select exists(select 1 from public.staff_department_assignments a where a.user_id=p_user and a.department=p_department)$$;
create function eba_private.employee_task_completion_access(uuid) returns boolean language sql as $$select true$$;
create function eba_private.department_task_recipient_access(uuid,uuid) returns boolean language sql as $$select true$$;
create function eba_private.connect_is_active(uuid) returns boolean language sql as $$select true$$;
alter table public.employee_project_tasks enable row level security;
revoke all on public.employee_project_tasks from public,authenticated,anon;
`);
 const phase=read("20261227180304_eba_hub_security_phase2b_current_hod_and_recognition_guards.sql");
 const scope=read("20261218000200_task_assignment_completion_updates.sql");
 const archive=read("20261221000100_task_archive_reopen_permissions.sql");
 for(const [sql,name] of [[phase,"eba_private.employee_project_actor"],[scope,"eba_private.employee_project_recipient"],[phase,"public.employee_overview_open_tasks"],[phase,"public.employee_project_task_save"],[phase,"public.employee_project_task_status"],[archive,"public.employee_department_plan_item_status"],[read("20261223000100_project_task_creation_timestamps.sql"),"public.employee_project_list"],[read("20261217001000_task_deadline_reminders.sql"),"eba_private.task_deadline_member"],[read("20261217001000_task_deadline_reminders.sql"),"eba_private.task_deadline_recipient_eligible"],[read("20261218000300_workflow_event_notifications.sql"),"eba_private.workflow_event_recipient_current"],[read("20261218001000_private_personal_calendar_entries.sql"),"public.staff_access_deactivate"],[read("20261218001000_private_personal_calendar_entries.sql"),"public.staff_access_deactivation_impact"],[read("20261218001000_private_personal_calendar_entries.sql"),"public.notification_task_completion_targets"]]) await db.exec(fn(sql,name));
 // Historical validator was assembled dynamically: recreate the exact
 // completion predicate in isolation, not the entire historical worker.
 await db.exec(`create function eba_private.web_push_recipient_is_current(p_notification jsonb,p_person uuid,p_flag boolean) returns boolean language plpgsql as $$
 begin return exists(select 1 from public.hub_notifications n where n.recipient_id=p_person and exists(select 1 from public.employee_project_task_completion_events e where e.id=n.employee_task_completion_event_id and e.employee_id<>p_person)); end $$;`);
 await db.exec(migration);
 await db.exec(fn(scope,"eba_private.notify_department_task_completion"));
 await db.exec("create trigger notify_department_task_completion after insert on public.department_plan_item_completion_events for each row execute function eba_private.notify_department_task_completion()");
 const uid=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
 const [employee,admin,hod,inactive,ceo]=[1,2,3,4,5].map(uid);
 for(const [id,role] of [[employee,"staff"],[admin,"admin"],[hod,"hod"],[inactive,"staff"],[ceo,"ceo"]]){
 await q("insert into auth.users values($1,$2,now(),null,null,'{}')",[id,id+"@enibrand.com"]);
 await q("insert into public.staff_memberships values($1,$2,$3)",[id,role,id===inactive?"inactive":"active"]);
 }
 await q("insert into public.staff_department_assignments values($1,'graphics')",[hod]);
 const own=uid(11),assigned=uid(12),completed=uid(13),plan=uid(14),planTask=uid(15),inactiveTask=uid(16);
 for(const [id,from,to,status] of [[own,employee,employee,"not_started"],[assigned,admin,employee,"not_started"],[completed,hod,hod,"completed"],[inactiveTask,inactive,inactive,"not_started"]]) await q("insert into public.employee_project_tasks(id,title,due_date,assigned_by,assignee_user_id,status,assigned_by_role) values($1,'Synthetic',current_date+1,$2,$3,$4,'admin')",[id,from,to,status]);
 await q("insert into public.employee_project_task_requests values($1,$2,'hash',$3)",[employee,uid(21),own]);
 await q("insert into public.employee_project_task_completion_events(task_id,employee_id,assignment_version) values($1,$2,1)",[completed,hod]);
 await q("insert into public.department_plans values($1,'submitted','graphics','Plan','week',current_date)",[plan]);
 await q("insert into public.department_plan_items(id,plan_id,title,status,assignee_user_id,assigned_by,created_at) values($1,$2,'Plan task','completed',$3,$3,now())",[planTask,plan,admin]);
 await q("insert into public.task_deadline_reminders values('employee_task',$1,'scheduled',null)",[own]);
 const actor=async id=>{await db.exec("reset role;set role authenticated");await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const del=(id,version=1)=>q("select public.employee_project_task_delete($1,$2) result",[id,version]);
 const list=()=>q("select * from public.employee_project_list()");
 await actor(employee);assert.equal((await list()).length,2);
 await assert.rejects(del(assigned),e=>e.code==="42501");
 await assert.rejects(del(own,2),e=>e.code==="40001");
 assert.equal((await del(own))[0].result.deleted,true);assert.equal((await del(own))[0].result.deleted,true);
 assert.deepEqual((await list()).map(t=>t.task_id),[assigned]);
 await assert.rejects(q("select public.employee_project_task_status($1,'completed')",[own]),e=>e.code==="42501");
 await assert.rejects(q("select public.employee_project_task_save($1,$2,2,'Edited',null,$3)",[uid(22),own,employee]),/deleted tasks/);
 await actor(ceo);await assert.rejects(del(assigned),e=>e.code==="42501");
 await actor(admin);await del(assigned);await assert.rejects(del(planTask),e=>e.code==="42501");
 await assert.rejects(q("select public.employee_department_plan_item_status($1,'not_started')",[planTask]),/read-only/);
 await actor(hod);assert.equal((await list())[0].can_edit,false);assert.equal((await list())[0].can_update,false);
 await assert.rejects(q("select public.employee_project_task_status($1,'not_started')",[completed]),/read-only/);
 await assert.rejects(q("select public.employee_project_task_save($1,$2,1,'Edited',null,$3)",[uid(23),completed,hod]),/cannot be edited/);
 await del(completed);await actor(inactive);await assert.rejects(del(inactiveTask),e=>e.code==="42501");
 await db.exec("reset role");
 // Reproduce the real hosted NOT NULL error on an authorized synthetic plan item.
 const focusItems=[uid(30),uid(31),uid(32),uid(33)];
 await q("insert into public.staff_department_assignments values($1,'graphics')",[employee]);
 for(const [index,assignee] of [employee,hod,admin,ceo].entries()){
   await q("insert into public.department_plan_items(id,plan_id,title,status,assignee_user_id,assigned_by,created_at) values($1,$2,'Synthetic focus task','not_started',$3,$4,now())",[focusItems[index],plan,assignee,assignee===admin?ceo:admin]);
 }
 const complete=id=>q("select public.employee_department_plan_item_status($1,'completed') result",[id]);
 await actor(employee);
 await assert.rejects(complete(focusItems[0]),e=>e.code==="23502" && /event_kind/.test(e.message));
 await db.exec("reset role");
 assert.equal((await q("select status from public.department_plan_items where id=$1",[focusItems[0]]))[0].status,"not_started");
 assert.equal((await q("select count(*)::int n from public.department_plan_item_completion_events"))[0].n,0);
 await db.exec(read(readdirSync(root).find(n=>n.endsWith("_department_completion_event_default.sql"))));
 for(const [index,assignee] of [employee,hod,admin,ceo].entries()){
   await actor(assignee);
   await assert.rejects(complete(focusItems[(index+1)%4]),e=>e.code==="42501");
   const saved=(await complete(focusItems[index]))[0].result;
   assert.equal(saved.status,"completed");assert.equal(saved.changed,true);
   assert.equal((await complete(focusItems[index]))[0].result.changed,false);
   assert.equal((await list()).find(t=>t.task_id===focusItems[index]).status,"completed");
   await assert.rejects(q("select public.employee_department_plan_item_status($1,'not_started')",[focusItems[index]]),/read-only/);
 }
 await db.exec("reset role");
 const eventRows=await q("select event_kind,count(*)::int n from public.department_plan_item_completion_events group by event_kind");
 assert.deepEqual(eventRows,[{event_kind:"employee_reported",n:4}]);
 assert.equal((await q("select count(*)::int n from public.hub_notifications where department_task_completion_event_id is not null"))[0].n,4);
 assert.equal((await q("select has_table_privilege('authenticated','public.department_plan_item_completion_events','INSERT') ok"))[0].ok,false);
 assert.equal((await q("select count(*)::int n from public.employee_project_tasks where deleted_at is not null"))[0].n,3);
 assert.equal((await q("select count(*)::int n from public.employee_project_task_requests"))[0].n,1);
 assert.equal((await q("select count(*)::int n from public.employee_project_task_completion_events"))[0].n,1);
 assert.equal((await q("select status from public.task_deadline_reminders"))[0].status,"cancelled");
 assert.equal((await q("select eba_private.task_deadline_recipient_eligible('employee_task',$1,2,$2,current_date+1) ok",[own,employee]))[0].ok,false);
 assert.equal((await q("select has_function_privilege('anon','public.employee_project_task_delete(uuid,integer)','EXECUTE') ok"))[0].ok,false);
 assert.equal((await q("select has_function_privilege('service_role','public.employee_project_task_delete(uuid,integer)','EXECUTE') ok"))[0].ok,false);
 }finally{await db.close();}
});

-- Combined read-only preflight for 20261218000200 and 20261218000300.
-- Complete dependency order: Calendar 20261216000100, 16000200; task,
-- approvals, Connect and Projects 20261217000100-00600; Games base
-- 20261217000700; announcements 20261217000800; provenance and reminders
-- 20261217000900-01000; recognition 20261217001100-01300; Games challenges
-- 20261217001400; announcement/Connect probes and active-chat notification
-- migrations 20261217001500, 01600, 01700; Web Push 20261217001800;
-- employee plans 20261218000100; task updates 20261218000200; workflow
-- notifications 20261218000300; HOD peer scope 20261218000400; Employee Month
-- scope 20261218000600; Games expiry/push 20261218000700; Projects and Games
-- forward scope corrections 20261218000800-00900.
-- The 00400 dependency on 01100-01300 is retained for its HOD Overview changes.
-- 00800 narrows standalone task recipients to verified Employees (except
-- self-assignment); 00400's HOD-to-HOD rule applies only to approval reviewers.
-- 00900 adds the current invitee eligibility check after Games push migration.
begin transaction read only;

select current_database() as database_name,current_user as inspected_as;

with required_objects(kind,name,present,stage) as (
  values
    ('table','public.hub_notifications',to_regclass('public.hub_notifications') is not null,'00200 baseline'),
    ('table','public.employee_project_task_completion_events',to_regclass('public.employee_project_task_completion_events') is not null,'00200 baseline'),
    ('table','public.department_plan_item_completion_events',to_regclass('public.department_plan_item_completion_events') is not null,'00200 baseline'),
    ('table','public.department_plan_items',to_regclass('public.department_plan_items') is not null,'00200 baseline'),
    ('table','public.department_plans',to_regclass('public.department_plans') is not null,'00200 baseline'),
    ('table','public.approval_requests',to_regclass('public.approval_requests') is not null,'00300 prerequisite'),
    ('table','public.calendar_occurrences',to_regclass('public.calendar_occurrences') is not null,'00300 prerequisite'),
    ('table','public.announcement_audit',to_regclass('public.announcement_audit') is not null,'00300 prerequisite'),
    ('table','public.game_invites',to_regclass('public.game_invites') is not null,'00300 prerequisite'),
    ('table','public.workflow_notification_events',to_regclass('public.workflow_notification_events') is not null,'installed by 00300'),
    ('function','eba_private.employee_project_actor(uuid)',to_regprocedure('eba_private.employee_project_actor(uuid)') is not null,'00200 baseline'),
    ('function','eba_private.employee_task_completion_access(uuid)',to_regprocedure('eba_private.employee_task_completion_access(uuid)') is not null,'00200 baseline'),
    ('function','eba_private.hod_in_department(uuid,text)',to_regprocedure('eba_private.hod_in_department(uuid,text)') is not null,'00200 baseline'),
    ('function','eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)',to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is not null,'00200 prerequisite'),
    ('function','public.web_push_claim_outbox(integer)',to_regprocedure('public.web_push_claim_outbox(integer)') is not null,'00200 prerequisite'),
    ('function','eba_private.connect_is_active(uuid)',to_regprocedure('eba_private.connect_is_active(uuid)') is not null,'00300 prerequisite'),
    ('function','eba_private.announcement_recipient_access(uuid,integer)',to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is not null,'00300 prerequisite'),
    ('function','eba_private.workflow_event_recipient_current(bigint,uuid)',to_regprocedure('eba_private.workflow_event_recipient_current(bigint,uuid)') is not null,'installed by 00300'),
    ('function','eba_private.department_task_recipient_access(uuid,uuid)',to_regprocedure('eba_private.department_task_recipient_access(uuid,uuid)') is not null,'installed by 00200')
)
select kind,name,stage,case when present then 'PRESENT' else 'MISSING' end as state
from required_objects order by stage,kind,name;

select table_name,column_name,data_type,is_nullable
from information_schema.columns
where (table_schema='public' and table_name in('hub_notifications','department_plans','department_plan_items',
    'employee_project_tasks','calendar_occurrences','game_invites','announcement_audit')
    and column_name in('recipient_id','read_at','employee_task_completion_event_id','department_task_completion_event_id',
      'workflow_event_id','status','submitted_by','version','assigned_by','assigned_by_role','assigned_at',
      'assignee_user_id','assignment_version','attendee_ids','source','organizer_id','invited_by','responded_at','action'))
   or (table_schema='auth' and table_name='users' and column_name in('email','email_confirmed_at','deleted_at','banned_until'))
order by table_schema,table_name,column_name;

select conname,pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid=to_regclass('public.hub_notifications')
  and conname='hub_notifications_check';

select schemaname,tablename,policyname,permissive,cmd,qual,with_check
from pg_policies where (schemaname='public' and tablename in('hub_notifications','workflow_notification_events'))
order by tablename,policyname;

select n.nspname as schema_name,p.proname as function_name,p.oid::regprocedure as signature,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname='public' and p.proname in('employee_project_people','employee_project_task_save','employee_overview_open_tasks'))
   or (n.nspname='eba_private' and p.proname in('department_task_recipient_access','workflow_event_recipient_current',
       'web_push_recipient_is_current','notify_meeting_changes','notify_announcement_published'))
   or (n.nspname='public' and p.proname in('web_push_claim_outbox','web_push_finish_outbox'))
order by schema_name,function_name;

select t.tgname,c.relname as table_name,pg_get_triggerdef(t.oid) as definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname='public'
  and c.relname in('department_plans','department_plan_items','employee_project_tasks','calendar_occurrences','announcement_audit','game_invites')
order by c.relname,t.tgname;

-- This reports the publisher's real audit action before 00300 is installed.
do $$ declare row record;
begin
  if to_regclass('public.announcement_audit') is null then
    raise notice 'announcement_audit is missing';
  else
    for row in execute 'select action,count(*) as rows from public.announcement_audit group by action order by action' loop
      raise notice 'announcement_audit action %, rows %',row.action,row.rows;
    end loop;
  end if;
end $$;

-- Verify the post-00200 today-focus source remains independent from the
-- management-assigned-only overview RPC used by Needs Attention.
select to_regprocedure('public.employee_project_list()') as personal_and_received_task_list,
       to_regprocedure('public.employee_overview_open_tasks()') as needs_attention_rpc;

select column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public' and table_name='web_push_outbox'
  and column_name in('status','claim_token','locked_until','attempts') order by column_name;

rollback;

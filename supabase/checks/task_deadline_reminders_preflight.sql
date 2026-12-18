begin transaction read only;
select current_database() as database_name,current_user as inspected_as;

select name,present from (values
  ('department_plan_items',to_regclass('public.department_plan_items') is not null),
  ('department_plans',to_regclass('public.department_plans') is not null),
  ('employee_project_tasks',to_regclass('public.employee_project_tasks') is not null),
  ('hub_notifications',to_regclass('public.hub_notifications') is not null),
  ('staff_memberships',to_regclass('public.staff_memberships') is not null),
  ('staff_department_assignments',to_regclass('public.staff_department_assignments') is not null),
  ('auth.users',to_regclass('auth.users') is not null)
) required(name,present) order by name;

select table_schema,table_name,column_name,data_type,is_nullable,column_default
from information_schema.columns
where (table_schema,table_name) in (('public','department_plan_items'),('public','department_plans'),('public','employee_project_tasks'),('public','hub_notifications'),('public','staff_memberships'),('public','staff_department_assignments'),('auth','users'))
  and column_name in('id','plan_id','assignee_user_id','due_date','status','deadline_reminder_revision','recipient_id','approval_id','message_id','conversation_id','client_message_id','calendar_occurrence_id','calendar_revision','calendar_lead_minutes','user_id','role','email','email_confirmed_at','deleted_at','banned_until')
order by table_schema,table_name,ordinal_position;

select exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='game_room_id')
  as optional_game_room_id_present_before_install;

select c.conname,pg_get_constraintdef(c.oid) as notification_payload_constraint
from pg_constraint c where c.conrelid=to_regclass('public.hub_notifications') and c.contype='c';

select policyname,permissive,cmd,roles,qual,with_check
from pg_policies where schemaname='public' and tablename='hub_notifications' order by policyname;

select t.tgname,c.relname as table_name,pg_get_triggerdef(t.oid) as trigger_definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname='public' and c.relname in('department_plan_items','department_plans','employee_project_tasks','hub_notifications')
order by c.relname,t.tgname;

select to_regprocedure('eba_private.connect_is_active(uuid)') as notification_membership_helper,
       to_regprocedure('public.employee_project_list()') as scoped_task_list,
       to_regprocedure('eba_private.employee_task_completion_access(uuid)') as employee_plan_task_access,
       to_regprocedure('eba_private.hod_in_department(uuid,text)') as hod_current_department_access,
       to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)') as task_reminder_worker;

-- Review the authorization definitions and policies whose scope this migration
-- must match. No task rows or membership data are changed by this check.
select p.oid::regprocedure as function_signature,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname,p.proname) in (
  ('eba_private','employee_task_completion_access'),
  ('eba_private','hod_dashboard_member'),
  ('eba_private','hod_in_department'),
  ('eba_private','employee_project_actor')
) order by 1::text;

select schemaname,tablename,policyname,permissive,cmd,roles,qual,with_check
from pg_policies where schemaname='public' and tablename in('department_plans','department_plan_items')
order by tablename,policyname;
rollback;

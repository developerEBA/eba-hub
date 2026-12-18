begin transaction read only;
select current_database() as database_name,current_user as inspected_as;

select to_regclass('public.employee_project_tasks') as standalone_tasks,
       to_regclass('public.employee_project_task_requests') as idempotency_requests,
       to_regclass('public.employee_project_task_completion_events') as completion_events,
       to_regclass('public.department_plans') as department_plans,
       to_regclass('public.department_plan_items') as plan_items,
       to_regclass('public.department_plan_item_completion_events') as plan_completion_events,
       to_regclass('public.staff_memberships') as memberships,
       to_regclass('auth.users') as auth_users,
       to_regprocedure('eba_private.employee_project_actor(uuid)') as project_actor,
       to_regprocedure('eba_private.employee_task_completion_access(uuid)') as plan_task_access,
       to_regprocedure('public.employee_project_list()') as project_list,
       to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') as task_save,
       to_regprocedure('public.employee_project_task_status(uuid,text)') as task_status,
       to_regprocedure('public.employee_department_plan_item_status(uuid,text)') as plan_task_status,
       to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') as hod_plan_save;

with required(table_schema,table_name,column_name) as (
 values
 ('public','employee_project_tasks','id'),('public','employee_project_tasks','title'),('public','employee_project_tasks','status'),
 ('public','employee_project_tasks','assigned_by'),('public','employee_project_tasks','assignee_user_id'),('public','employee_project_tasks','version'),
 ('public','employee_project_task_requests','actor_id'),('public','employee_project_task_requests','request_id'),
 ('public','employee_project_task_completion_events','task_id'),('public','employee_project_task_completion_events','employee_id'),('public','employee_project_task_completion_events','reported_at'),
 ('public','department_plans','id'),('public','department_plans','status'),
 ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','assignee_user_id'),
 ('public','department_plan_items','assigned_by'),('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
 ('public','department_plan_item_completion_events','item_id'),('public','department_plan_item_completion_events','employee_id'),('public','department_plan_item_completion_events','reported_at'),
 ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
 ('public','connect_profiles','user_id'),('public','connect_profiles','display_name'),
 ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
)
select r.table_schema,r.table_name,r.column_name,case when c.column_name is null then 'MISSING' else 'PRESENT' end as state
from required r left join information_schema.columns c using(table_schema,table_name,column_name)
order by r.table_schema,r.table_name,r.column_name;

-- These columns are created by the forward migration when absent. Existing
-- completion rows receive legacy generation 0 and are retained unmodified otherwise.
select expected.table_name,'assignment_version'::text as column_name,
  case when exists(select 1 from information_schema.columns c where c.table_schema='public'
    and c.table_name=expected.table_name and c.column_name='assignment_version')
    then 'PRESENT' else 'WILL BE ADDED BY FORWARD MIGRATION' end as state
from (values ('employee_project_tasks'),('employee_project_task_completion_events')) expected(table_name);

-- These are the only recipient candidates. CEO/Admin/HOD are permitted to
-- assign work but are not offered as recipients; each may still self-assign.
select m.role,count(*) as active_verified_company_accounts
from public.staff_memberships m join auth.users u on u.id=m.user_id
where m.status='active' and m.role in('ceo','admin','hod','staff')
  and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
group by m.role order by m.role;

-- Inspect current routine definitions and deployed task/event generation data.
select p.oid::regprocedure as routine,pg_get_function_result(p.oid) as result_type,pg_get_functiondef(p.oid) as definition
from pg_proc p where p.oid in (
  to_regprocedure('public.employee_project_list()'),
  to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'),
  to_regprocedure('public.employee_project_task_status(uuid,text)')
);

select policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename in('employee_project_tasks','employee_project_task_completion_events')
order by tablename,policyname;
rollback;

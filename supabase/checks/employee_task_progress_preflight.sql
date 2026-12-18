begin transaction read only;
select current_database() as database_name,current_user as inspected_as;
select to_regclass('public.department_plans') as plans,
       to_regclass('public.department_plan_items') as plan_items,
       to_regclass('public.staff_memberships') as memberships,
       to_regclass('public.staff_department_assignments') as assignments,
       to_regclass('auth.users') as auth_users;

with required(table_schema,table_name,column_name) as (
 values
 ('public','department_plans','id'),('public','department_plans','department'),('public','department_plans','status'),
 ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','status'),
 ('public','department_plan_items','assignee_user_id'),('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
 ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
 ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
 ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
)
select r.table_schema,r.table_name,r.column_name,
  case when c.column_name is null then 'MISSING' else 'PRESENT' end as state
from required r left join information_schema.columns c using(table_schema,table_name,column_name)
order by r.table_schema,r.table_name,r.column_name;

select p.status,count(*) as tasks,
       count(*) filter(where t.assignee_user_id is not null) as assigned_tasks,
       count(*) filter(where t.status='completed') as completed_tasks,
       count(*) filter(where t.completed_at is not null or t.completed_by is not null) as existing_hod_completion_evidence
from public.department_plans p join public.department_plan_items t on t.plan_id=p.id
group by p.status order by p.status;
select count(*) as invalid_assignee_links
from public.department_plan_items t join public.department_plans p on p.id=t.plan_id
left join public.staff_memberships m on m.user_id=t.assignee_user_id and m.role in('staff','hod') and m.status='active'
left join public.staff_department_assignments a on a.user_id=t.assignee_user_id and a.department=p.department
where t.assignee_user_id is not null and (m.user_id is null or a.user_id is null);

-- Inspect every current task trigger and its body before migration; the Employee
-- RPC only writes status and must not invoke an unexpected completion writer.
select t.tgname,pg_get_triggerdef(t.oid) as trigger_definition,
       p.oid::regprocedure as trigger_function,pg_get_functiondef(p.oid) as trigger_function_definition
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where not t.tgisinternal and t.tgrelid=to_regclass('public.department_plan_items')
order by t.tgname;

select policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename in('department_plans','department_plan_items')
order by tablename,policyname;
select routine_schema,routine_name,grantee,privilege_type
from information_schema.routine_privileges
where (routine_schema,routine_name) in(('eba_private','hod_dashboard_member'),('eba_private','hod_in_department'),
 ('public','calendar_access'),('public','hod_department_plan_save'))
order by routine_schema,routine_name,grantee;
rollback;

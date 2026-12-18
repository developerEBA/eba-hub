begin transaction read only;
select current_database() as database_name,current_user as inspected_as;

select to_regclass('public.department_plans') as department_plans,
       to_regclass('public.department_plan_items') as plan_items,
       to_regclass('public.department_plan_item_completion_events') as task_completion_events,
       to_regclass('public.staff_memberships') as memberships,
       to_regclass('public.staff_department_assignments') as department_assignments,
       to_regclass('public.connect_profiles') as profiles,
       to_regclass('auth.users') as auth_users,
       to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') as hod_plan_save,
       to_regprocedure('public.employee_department_plan_item_status(uuid,text)') as employee_task_status,
       to_regprocedure('eba_private.employee_task_completion_access(uuid)') as employee_task_access;

with required(table_schema,table_name,column_name) as (
 values
 ('public','department_plans','id'),('public','department_plans','status'),('public','department_plans','department'),
 ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','title'),
 ('public','department_plan_items','due_date'),('public','department_plan_items','status'),('public','department_plan_items','assignee_user_id'),
 ('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
 ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
 ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
 ('public','connect_profiles','user_id'),('public','connect_profiles','display_name'),
 ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
)
select r.table_schema,r.table_name,r.column_name,
 case when c.column_name is null then 'MISSING' else 'PRESENT' end as state
from required r left join information_schema.columns c using(table_schema,table_name,column_name)
order by r.table_schema,r.table_name,r.column_name;

-- Inspect old and current plan work records. No historical assigner is inferred.
select p.status,count(*) as task_count,
       count(*) filter(where t.assignee_user_id is not null) as assigned_count,
       count(*) filter(where t.assignee_user_id is not null and to_jsonb(t)->>'assigned_by' is null) as historical_assigner_unrecorded,
       count(*) filter(where t.completed_at is not null or t.completed_by is not null) as existing_hod_completion_evidence
from public.department_plans p join public.department_plan_items t on t.plan_id=p.id
group by p.status order by p.status;

-- Report assignment rows that fail the target department's existing active-member rule.
select count(*) as invalid_department_task_assignees
from public.department_plan_items t join public.department_plans p on p.id=t.plan_id
left join public.staff_memberships m on m.user_id=t.assignee_user_id and m.role in('staff','hod') and m.status='active'
left join public.staff_department_assignments a on a.user_id=t.assignee_user_id and a.department=p.department
where t.assignee_user_id is not null and (m.user_id is null or a.user_id is null);

-- The Employee Projects recipient directory and save RPC accept only active,
-- verified company memberships whose database role is staff. Other active
-- company roles remain eligible to assign work but are not recipients.
select m.role,count(*) as active_verified_company_accounts
from public.staff_memberships m join auth.users u on u.id=m.user_id
where m.status='active' and m.role in('ceo','admin','hod','staff')
  and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
group by m.role order by m.role;

-- Inspect all existing item triggers before adding the assigner-capture trigger.
select t.tgname,pg_get_triggerdef(t.oid) as trigger_definition,
       p.oid::regprocedure as trigger_function,pg_get_functiondef(p.oid) as trigger_function_definition
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where not t.tgisinternal and t.tgrelid=to_regclass('public.department_plan_items')
order by t.tgname;

select policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in('department_plans','department_plan_items') order by tablename,policyname;
rollback;

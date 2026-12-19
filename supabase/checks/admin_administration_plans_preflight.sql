-- READ ONLY: inspect prerequisites for 20261218002200_admin_administration_department_plans.sql.
select 'department-plan prerequisites' as check_group,
       to_regclass('public.department_plans') is not null as department_plans,
       to_regclass('public.department_plan_items') is not null as department_plan_items,
       to_regclass('public.hod_department_plan_requests') is not null as request_idempotency,
       to_regclass('public.best_department_nominations') is not null as performance_nominations,
       to_regprocedure('eba_private.department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean,boolean)') is not null as shared_plan_save,
       to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is not null as task_progress,
       to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is not null as performance_workflow,
       to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is null as admin_rpc_not_already_installed,
       to_regprocedure('eba_private.admin_department_plan_actor()') is null as admin_actor_helper_not_already_installed;

select n.nspname as schema_name, c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('department_plans','department_plan_items','hod_department_plan_requests')
order by c.relname;

select c.conname, pg_get_constraintdef(c.oid) as constraint_definition
from pg_constraint c
where c.conrelid=to_regclass('public.department_plans') and c.contype='c'
order by c.conname;

select indexname, indexdef from pg_indexes
where schemaname='public' and tablename='department_plans'
  and indexname in ('department_plans_author_period_uidx','department_plans_legacy_period_uidx');

select table_name, column_name from information_schema.columns
where table_schema='public'
  and ((table_name='department_plans' and column_name in ('department','period_kind','period_start','title','summary','status','version','created_by','submitted_by','submitted_at'))
    or (table_name='department_plan_items' and column_name in ('plan_id','title','owner','due_date','status','assignee_user_id','assigned_by','assigned_by_role','assigned_at','completed_at','completed_by'))
    or (table_name='hod_department_plan_requests' and column_name in ('actor_id','request_id','request_hash','response')))
order by table_name,column_name;

select t.tgname, p.proname as trigger_function from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where t.tgrelid=to_regclass('public.department_plans') and not t.tgisinternal
  and t.tgname='notify_department_plan_submission'
union all
select t.tgname, p.proname as trigger_function from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where t.tgrelid=to_regclass('public.department_plan_items') and not t.tgisinternal
  and t.tgname in ('capture_department_task_assigner','notify_department_item_assignment');

select 'assignment provenance and task notification triggers exist' as check_name,
       (select count(*) from pg_trigger where tgrelid=to_regclass('public.department_plan_items')
         and not tgisinternal and tgname in ('capture_department_task_assigner','notify_department_item_assignment'))=2 as passed;

-- This migration relies on the existing management policy for submitted plans;
-- it adds only a narrowly scoped Admin-owned Administration draft policy.
select schemaname,tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public' and tablename='department_plans'
  and policyname='Active CEOs and Admins can read submitted plans';

select 'submitted-plan management read policy exists' as check_name,
       exists(select 1 from pg_policies
         where schemaname='public' and tablename='department_plans'
           and policyname='Active CEOs and Admins can read submitted plans'
           and cmd='SELECT' and roles && array['authenticated']::name[]
           and qual ilike '%submitted%' and qual ilike '%admin%' and qual ilike '%ceo%') as passed;

select 'migration dependencies' as check_group,
       to_regprocedure('public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as employee_plan_save,
       to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as hod_plan_save,
       to_regprocedure('public.employee_project_list()') is not null as task_list,
       to_regprocedure('eba_private.best_department_member()') is not null as performance_authorization,
       to_regclass('public.connect_profiles') is not null as member_profiles;

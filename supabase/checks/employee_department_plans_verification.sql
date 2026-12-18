-- Read-only post-migration verification for 20261218000100_employee_department_plans.sql.
select
  to_regclass('public.department_plans_author_period_uidx') is not null as author_period_unique_index_exists,
  to_regprocedure('public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as employee_save_rpc_exists,
  to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as hod_save_rpc_exists,
  to_regprocedure('eba_private.department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean,boolean)') is not null as shared_save_helper_exists,
  to_regprocedure('eba_private.employee_plan_in_department(uuid,text)') is not null as employee_department_scope_exists;

select policyname,cmd,qual,with_check
from pg_policies
where schemaname='public' and tablename='department_plans'
  and policyname='Employees read only their department plan drafts and submissions';

select
  has_table_privilege('authenticated','public.department_plans','INSERT') as authenticated_can_insert_plan_rows,
  has_table_privilege('authenticated','public.department_plans','UPDATE') as authenticated_can_update_plan_rows,
  has_function_privilege('anon','public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)','EXECUTE') as anonymous_can_call_employee_save,
  has_function_privilege('authenticated','public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)','EXECUTE') as authenticated_can_call_employee_save;

select indexdef from pg_indexes
where schemaname='public' and indexname in ('department_plans_author_period_uidx','department_plans_legacy_period_uidx');

select
  not exists(select 1 from pg_constraint where conrelid='public.department_plans'::regclass
    and conname='department_plans_department_period_kind_period_start_key') as department_period_constraint_replaced,
  (select count(*) from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name in ('user_id','display_name'))=2 as supported_profile_name_available,
  exists(select 1 from pg_indexes where schemaname='public' and indexname='department_plans_author_period_uidx'
    and indexdef ilike '%(department, period_kind, period_start, created_by)%' and indexdef ilike '%WHERE (created_by IS NOT NULL)%') as author_period_index_includes_author,
  exists(select 1 from pg_indexes where schemaname='public' and indexname='department_plans_legacy_period_uidx'
    and indexdef ilike '%(department, period_kind, period_start)%' and indexdef ilike '%WHERE (created_by IS NULL)%') as legacy_period_slot_is_unique;

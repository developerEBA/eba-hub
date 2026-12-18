-- Read-only preflight for 20261218000100_employee_department_plans.sql.
-- Do not run as part of the Projects UI change without an approved DB window.
select
  to_regclass('public.department_plans') is not null as department_plans_exists,
  to_regclass('public.department_plan_items') is not null as plan_items_exists,
  to_regclass('public.department_plan_item_completion_events') is not null as employee_completion_reports_exist,
  to_regclass('public.hod_department_plan_requests') is not null as idempotency_table_exists,
  to_regprocedure('eba_private.hod_in_department(uuid,text)') is not null as hod_scope_helper_exists,
  to_regprocedure('eba_private.employee_project_recipient(uuid)') is not null as employee_scope_helper_exists,
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plans' and column_name='created_by') as plan_author_column_exists,
  (select count(*) from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name in ('user_id','display_name'))=2 as profile_display_columns_exist;

select table_name,column_name from information_schema.columns
where table_schema='public' and table_name='department_plan_item_completion_events'
  and column_name in ('item_id','employee_id','reported_at')
order by column_name;

-- Confirm the installed constraint the migration expects to replace. The
-- migration fails closed unless this exact unique constraint is present.
select c.conname,c.contype,pg_get_constraintdef(c.oid) as installed_definition,
  lower(regexp_replace(pg_get_constraintdef(c.oid),'[[:space:]]','','g'))='unique(department,period_kind,period_start)' as matches_expected
from pg_constraint c
where c.conrelid='public.department_plans'::regclass
  and c.conname='department_plans_department_period_kind_period_start_key';

-- Every current author (including the single legacy null-author slot) must be
-- unique by department and period before adding the replacement index.
select department,period_kind,period_start,created_by,count(*) as plan_count
from public.department_plans
group by department,period_kind,period_start,created_by
having count(*)>1;

-- Existing HOD request records are retained so retries can be recognized.
select count(*) as prior_hod_save_requests from public.hod_department_plan_requests;

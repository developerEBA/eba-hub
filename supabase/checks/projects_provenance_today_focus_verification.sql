-- Read-only post-migration verification for 20261217000900.
select item,ok from (values
  ('standalone assigner role snapshot column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='assigned_by_role' and data_type='text')),
  ('department task assigner role snapshot column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='assigned_by_role' and data_type='text')),
  ('standalone provenance trigger',exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid where not t.tgisinternal and c.oid='public.employee_project_tasks'::regclass and t.tgname='capture_employee_project_assigner' and p.proname='capture_employee_project_assigner')),
  ('department provenance trigger remains installed',exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid where not t.tgisinternal and c.oid='public.department_plan_items'::regclass and t.tgname='capture_department_task_assigner' and p.proname='capture_department_task_assigner')),
  ('overview task RPC exists',to_regprocedure('public.employee_overview_open_tasks()') is not null),
  ('save RPC keeps authenticated execute only',has_function_privilege('authenticated','public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)','EXECUTE') and not has_function_privilege('anon','public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)','EXECUTE')),
  ('focus RPC keeps authenticated execute only',has_function_privilege('authenticated','public.employee_overview_open_tasks()','EXECUTE') and not has_function_privilege('anon','public.employee_overview_open_tasks()','EXECUTE')),
  ('save RPC prevents Employee assignment and reassignment',position('actor_role=''staff'' and p_assignee is distinct from person' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0 and position('task.assignee_user_id is distinct from p_assignee' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0),
  ('focus RPC rechecks active verified membership',position('auth.uid()' in pg_get_functiondef('public.employee_overview_open_tasks()'::regprocedure))>0 and position('email_confirmed_at' in pg_get_functiondef('public.employee_overview_open_tasks()'::regprocedure))>0 and position('status=''active''' in pg_get_functiondef('public.employee_overview_open_tasks()'::regprocedure))>0),
  ('focus RPC remains task-owner scoped',position('t.assignee_user_id=person' in pg_get_functiondef('public.employee_overview_open_tasks()'::regprocedure))>0),
  ('provenance snapshot is nullable and has no inferred default',
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='assigned_by_role' and is_nullable='YES' and column_default is null)
    and exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='assigned_by_role' and is_nullable='YES' and column_default is null))
) checks(item,ok);

select 'department_plan_items' as source,count(*) as rows_with_unknown_historical_assigner_role
from public.department_plan_items where assigned_by is not null and assigned_by_role is null
union all
select 'employee_project_tasks',count(*)
from public.employee_project_tasks where assigned_by_role is null;

select p.oid::regprocedure as function_name,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in('employee_project_task_save','employee_overview_open_tasks')
order by 1::text;

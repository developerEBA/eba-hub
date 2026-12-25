-- Read-only preflight. No records are modified.
begin read only;
select
  to_regprocedure('public.employee_project_list()') is not null as rpc_exists,
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='created_at') as plan_item_created_at_exists,
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='created_at') as employee_task_created_at_exists,
  has_function_privilege('authenticated','public.employee_project_list()','EXECUTE') as authenticated_can_execute,
  not has_function_privilege('anon','public.employee_project_list()','EXECUTE') as anon_cannot_execute;
rollback;

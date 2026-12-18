-- Read-only post-migration verification for the Employee Connect runtime gate.
begin read only;
select to_regprocedure('public.employee_connect_access()') is not null as access_probe_installed,
 case when to_regprocedure('public.employee_connect_access()') is null then false
 else position('connect_is_active' in pg_get_functiondef('public.employee_connect_access()'::regprocedure))>0
  and position('role=''staff''' in pg_get_functiondef('public.employee_connect_access()'::regprocedure))>0 end as probe_is_active_staff_scoped;
select has_function_privilege('authenticated','public.employee_connect_access()','EXECUTE') as authenticated_probe_execution,
       not has_function_privilege('anon','public.employee_connect_access()','EXECUTE') as anonymous_probe_denied;
rollback;

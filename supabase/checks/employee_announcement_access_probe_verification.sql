-- Read-only post-migration verification for the Employee Announcements runtime gate.
begin read only;
select to_regprocedure('public.announcement_employee_access()') is not null as access_probe_installed,
 case when to_regprocedure('public.announcement_employee_access()') is null then false
 else position('employee_announcement_member' in pg_get_functiondef('public.announcement_employee_access()'::regprocedure))>0 end as probe_uses_active_employee_gate;
select has_function_privilege('authenticated','public.announcement_employee_access()','EXECUTE') as authenticated_probe_execution,
       not has_function_privilege('anon','public.announcement_employee_access()','EXECUTE') as anonymous_probe_denied;
rollback;

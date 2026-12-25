-- Read-only verification of the RPC return contract and grants.
begin read only;
select p.oid::regprocedure as function_name,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       exists(select 1 from unnest(coalesce(p.proconfig,array[]::text[])) setting where setting like 'search_path=%' and regexp_replace(setting,'^search_path=','') in ('','""')) as restricted_empty_search_path,
       pg_get_function_result(p.oid) as returned_fields,
       has_function_privilege('postgres',p.oid,'EXECUTE') as postgres_can_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_can_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_can_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_can_execute,
       coalesce((select bool_or(x.grantee=0 and x.privilege_type='EXECUTE') from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x),false) as public_can_execute
from pg_proc p
where p.oid = to_regprocedure('public.employee_project_list()');
select count(*) as department_plan_items_missing_creation_time
from public.department_plan_items where created_at is null;
rollback;

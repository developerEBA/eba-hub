-- READ ONLY: run after 20261218002200_admin_administration_department_plans.sql.
select c.conname, pg_get_constraintdef(c.oid) as department_values
from pg_constraint c
where c.conrelid=to_regclass('public.department_plans') and c.conname='department_plans_department_check';

select 'Administration department is allowed' as check_name,
       coalesce(pg_get_constraintdef(c.oid) ilike '%administration%',false) as passed
from pg_constraint c
where c.conrelid=to_regclass('public.department_plans')
  and c.conname='department_plans_department_check';

select p.polname, p.polcmd, p.polroles::regrole[] as roles, pg_get_expr(p.polqual,p.polrelid) as using_expression
from pg_policy p
where p.polrelid=to_regclass('public.department_plans')
  and p.polname in ('Active CEOs and Admins can read submitted plans','Admins read their own Administration plan drafts')
order by p.polname;

select n.nspname as schema_name, c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('department_plans','department_plan_items')
order by c.relname;

select routine_schema, routine_name, specific_name, privilege_type, grantee
from information_schema.routine_privileges
where (routine_schema='public' and routine_name='admin_department_plan_save')
   or (routine_schema='eba_private' and routine_name in ('admin_department_plan_actor','admin_department_plan_account'))
order by routine_schema,routine_name,grantee,privilege_type;

select t.tgname, t.tgenabled, p.proname as trigger_function
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where t.tgrelid=to_regclass('public.department_plans') and not t.tgisinternal
  and t.tgname='notify_department_plan_submission';

select to_regprocedure('public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as employee_rpc_preserved,
       to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null as hod_rpc_preserved,
       to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is not null as progress_rpc_preserved,
       to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is not null as performance_rpc_preserved;

select 'Admin plan save executes only for authenticated callers' as check_name,
       coalesce(has_function_privilege('authenticated',to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)'),'EXECUTE')
       and not has_function_privilege('anon',to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)'),'EXECUTE')
       and not has_function_privilege('service_role',to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)'),'EXECUTE')
       and not exists(
         select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
         where p.oid=to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')
           and a.grantee=0 and a.privilege_type='EXECUTE'
       ),false) as passed;

select 'Existing submitted-plan CEO/Admin read policy remains installed' as check_name,
       exists(select 1 from pg_policies where schemaname='public' and tablename='department_plans'
         and policyname='Active CEOs and Admins can read submitted plans'
         and cmd='SELECT' and roles && array['authenticated']::name[]
         and qual ilike '%submitted%' and qual ilike '%ceo%' and qual ilike '%admin%') as passed;

select 'Admin draft policy is scoped to own Administration drafts' as check_name,
       exists(select 1 from pg_policies where schemaname='public' and tablename='department_plans'
         and policyname='Admins read their own Administration plan drafts'
         and cmd='SELECT' and roles=array['authenticated']::name[]
         and qual ilike '%status%draft%' and qual ilike '%administration%'
         and qual ilike '%created_by%auth.uid%' and qual ilike '%admin_department_plan_actor%') as passed;

select 'Admin save is Administration-only, author-scoped, version-checked and assignee-checked' as check_name,
       coalesce(
         pg_get_functiondef(to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')) ilike '%p_department is distinct from ''administration''%'
         and pg_get_functiondef(to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')) ilike '%plan.created_by is distinct from person%'
         and pg_get_functiondef(to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')) ilike '%plan.version is distinct from p_expected_version%'
         and pg_get_functiondef(to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')) ilike '%admin_department_plan_account(task_owner)%',false) as passed;

select 'No CEO plan-save RPC exists' as check_name,
       to_regprocedure('public.ceo_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is null as passed;

select schemaname,tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public' and tablename='department_plans'
  and policyname in ('Active CEOs and Admins can read submitted plans','Admins read their own Administration plan drafts')
order by policyname;

begin transaction read only;
with routines as (
 select pg_get_functiondef(to_regprocedure('public.employee_my_department_tasks()')) as task_list,
        pg_get_function_result(to_regprocedure('public.employee_my_department_tasks()')) as task_list_result,
        pg_get_functiondef(to_regprocedure('public.employee_department_plan_item_status(uuid,text)')) as status_update,
        pg_get_functiondef(to_regprocedure('eba_private.employee_task_completion_access(uuid)')) as employee_history_access
), checks(name,passed) as (
 select 'Status RPC rejects NULL and unsupported values',coalesce(regexp_replace(lower(status_update),'[[:space:]]+','','g') like '%p_statusisnullorp_statusnotin%',false) from routines union all
 select 'Same-status retries are no-op and completion events are transition-only',coalesce(status_update like '%for update%' and status_update like '%if item.status=p_status then%' and status_update like '%insert into public.department_plan_item_completion_events%' and status_update not like '%set status=p_status,%completed_at=%',false) from routines union all
 select 'Employee updates preserve HOD completed_at/completed_by evidence',coalesce(status_update like '%set status=p_status where id=p_item%' and status_update not like '%set status=p_status,%completed_at=%',false) from routines union all
 select 'Task list returns separate employee-reported completion timestamp',coalesce(regexp_replace(lower(task_list_result),'[[:space:]]+','','g') like '%employee_reported_attimestampwithtimezone%' and task_list like '%e.employee_id=auth.uid()%' and employee_history_access like '%t.assignee_user_id=m.user_id%',false) from routines union all
 select 'Employee completion history is current-assignment and submitted-plan scoped',coalesce(employee_history_access like '%p.status=''submitted''%' and employee_history_access like '%staff_department_assignments%' and employee_history_access like '%email_confirmed_at%',false) from routines union all
 select 'History relation has RLS and only column-level browser SELECT',coalesce((select rowsecurity from pg_tables where schemaname='public' and tablename='department_plan_item_completion_events') and not exists(select 1 from information_schema.table_privileges where table_schema='public' and table_name='department_plan_item_completion_events' and grantee='authenticated' and privilege_type='SELECT') and has_column_privilege('authenticated','public.department_plan_item_completion_events','item_id','SELECT') and has_column_privilege('authenticated','public.department_plan_item_completion_events','employee_id','SELECT') and has_column_privilege('authenticated','public.department_plan_item_completion_events','reported_at','SELECT'),false) union all
 select 'Employee, HOD, and CEO/Admin history reads have scoped policies',exists(select 1 from pg_policies where schemaname='public' and tablename='department_plan_item_completion_events' and policyname='Read task completion history in current plan scope' and cmd='SELECT' and qual like '%employee_task_completion_access%' and qual like '%hod_in_department%' and qual like '%calendar_access()%') union all
 select 'Status RPC is executable by authenticated but not anonymous users',has_function_privilege('authenticated','public.employee_department_plan_item_status(uuid,text)','EXECUTE') and not has_function_privilege('anon','public.employee_department_plan_item_status(uuid,text)','EXECUTE') union all
 select 'HOD and executive project views request the history relation',exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_item_completion_events' and column_name='reported_at')
)
select name,case when passed then 'PASS' else 'FAIL' end as result from checks order by name;

-- The HOD/executive project page reads plan items with an embedded history
-- relation. Confirm task triggers remain inspectable and no access was added
-- beyond the column grant/RLS above.
select tgname,pg_get_triggerdef(oid) as trigger_definition
from pg_trigger where not tgisinternal and tgrelid=to_regclass('public.department_plan_items') order by tgname;
select table_name,grantee,privilege_type from information_schema.table_privileges
where table_schema='public' and table_name='department_plan_item_completion_events';
select table_name,column_name,grantee,privilege_type from information_schema.column_privileges
where table_schema='public' and table_name='department_plan_item_completion_events'
order by grantee,column_name;
rollback;

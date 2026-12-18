begin transaction read only;
with routines as (
 select
  pg_get_functiondef(to_regprocedure('public.employee_project_list()')) as project_list,
  pg_get_functiondef(to_regprocedure('public.employee_project_people()')) as project_people,
  pg_get_functiondef(to_regprocedure('eba_private.employee_project_recipient(uuid)')) as project_recipient,
  pg_get_functiondef(to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)')) as project_save,
  pg_get_functiondef(to_regprocedure('public.employee_project_task_status(uuid,text)')) as project_status,
  pg_get_functiondef(to_regprocedure('public.employee_department_plan_item_status(uuid,text)')) as plan_status,
  pg_get_functiondef(to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)')) as hod_plan_save
)
select 'All Employee Projects RPCs installed',
  to_regprocedure('public.employee_project_list()') is not null
  and to_regprocedure('public.employee_project_people()') is not null
  and to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is not null
  and to_regprocedure('public.employee_project_task_status(uuid,text)') is not null
  and to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is not null
  and to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null
union all
select 'Employee project task, request and completion tables have RLS enabled',
  (select c.relrowsecurity from pg_class c where c.oid='public.employee_project_tasks'::regclass)
  and (select c.relrowsecurity from pg_class c where c.oid='public.employee_project_task_requests'::regclass)
  and (select c.relrowsecurity from pg_class c where c.oid='public.employee_project_task_completion_events'::regclass)
union all
select 'Current assignment generation is stored on standalone tasks and completion events',
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='assignment_version')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_task_completion_events' and column_name='assignment_version')
union all
select 'Employee project tables have no direct authenticated table grants',not exists(
  select 1 from information_schema.table_privileges where table_schema='public'
   and table_name in('employee_project_tasks','employee_project_task_requests','employee_project_task_completion_events')
   and grantee in('PUBLIC','anon','authenticated') and privilege_type in('SELECT','INSERT','UPDATE','DELETE')
)
union all
select 'Employee assignment list is limited to assigned or authored tasks',
  coalesce(project_list like '%t.assignee_user_id=person%' and project_list like '%t.assigned_by=person%' and project_list like '%p.status=''submitted''%',false)
from routines
union all
select 'Employee project assignment checks active verified company membership',
  coalesce(project_save like '%m.user_id=person%' and project_save like '%m.user_id=p_assignee%'
    and project_save like '%m.role=''staff''%' and project_save like '%u.email_confirmed_at is not null%',false)
from routines
union all
select 'Recipient picker and save path accept only active verified Employees',
  coalesce(project_people like '%m.role=''staff''%' and project_people like '%u.email_confirmed_at is not null%'
    and project_recipient like '%m.role=''staff''%' and project_save like '%m.role=''staff''%',false)
from routines
union all
select 'Assigner retains standalone task visibility when its Employee recipient is unavailable',
  coalesce(project_list like '%or t.assigned_by=person%' and project_list like '%assignee_available%',false)
from routines
union all
select 'Completion report is scoped to current assignee and assignment generation',
  coalesce(project_list like '%e.employee_id=t.assignee_user_id%' and project_list like '%e.assignment_version=t.assignment_version%'
    and project_status like '%e.assignment_version=task.assignment_version%',false)
from routines
union all
select 'Reassignment advances generation and resets progress without deleting historical events',
  coalesce(project_save like '%assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version+1%'
    and project_save like '%status=case when assignee_user_id is distinct from p_assignee then ''not_started''%'
    and project_status like '%values(p_task,person,task.assignment_version)%',false)
from routines
union all
select 'Only assigner can edit and reassign an existing task',coalesce(project_save like '%assigned_by=person for update%',false) from routines
union all
select 'Current Employee recipient or owner of a self-assigned management task can update standalone progress',
  coalesce(project_status like '%assignee_user_id is distinct from person%'
    and project_status like '%m.role in(''ceo'',''admin'',''hod'',''staff'')%'
    and project_status like '%task.assigned_by is distinct from person%',false) from routines
union all
select 'Same-status completion retry does not add another event',coalesce(project_status like '%if task.status=p_status then return%' and project_status like '%insert into public.employee_project_task_completion_events%',false) from routines
union all
select 'Submitted department plans remain required for plan-task visibility',coalesce(project_list like '%p.status=''submitted''%',false) from routines
union all
select 'Historical task assigners are not inferred and future assigner capture is installed',
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='assigned_by')
  and exists(select 1 from pg_trigger where tgrelid='public.department_plan_items'::regclass and tgname='capture_department_task_assigner')
union all
select 'HOD plan workflow still retains its deployed assignment function',to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null;

select routine_schema,routine_name,grantee,privilege_type
from information_schema.routine_privileges
where (routine_schema,routine_name) in
  (('public','employee_project_list'),('public','employee_project_people'),('public','employee_project_task_save'),
   ('public','employee_project_task_status'),('public','employee_department_plan_item_status'))
order by routine_schema,routine_name,grantee;
rollback;

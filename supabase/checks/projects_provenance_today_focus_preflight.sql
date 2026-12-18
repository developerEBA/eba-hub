-- Read-only inspection before 20261217000900_projects_provenance_and_today_focus.sql.
select item,installed from (values
  ('public.employee_project_tasks',to_regclass('public.employee_project_tasks') is not null),
  ('public.employee_project_task_requests',to_regclass('public.employee_project_task_requests') is not null),
  ('public.employee_project_task_completion_events',to_regclass('public.employee_project_task_completion_events') is not null),
  ('public.department_plan_items',to_regclass('public.department_plan_items') is not null),
  ('public.department_plans',to_regclass('public.department_plans') is not null),
  ('public.department_plan_item_completion_events',to_regclass('public.department_plan_item_completion_events') is not null),
  ('public.staff_memberships',to_regclass('public.staff_memberships') is not null),
  ('public.staff_department_assignments',to_regclass('public.staff_department_assignments') is not null),
  ('public.connect_profiles',to_regclass('public.connect_profiles') is not null),
  ('auth.users',to_regclass('auth.users') is not null),
  ('eba_private.employee_project_actor(uuid)',to_regprocedure('eba_private.employee_project_actor(uuid)') is not null),
  ('eba_private.employee_project_recipient(uuid)',to_regprocedure('eba_private.employee_project_recipient(uuid)') is not null),
  ('eba_private.employee_task_completion_access(uuid)',to_regprocedure('eba_private.employee_task_completion_access(uuid)') is not null),
  ('eba_private.hod_in_department(uuid,text)',to_regprocedure('eba_private.hod_in_department(uuid,text)') is not null),
  ('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)',to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is not null)
) checks(item,installed);

select table_name,column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public' and table_name in('employee_project_tasks','department_plan_items')
  and column_name in('id','title','due_date','status','assigned_by','assignee_user_id','assignment_version','version','assigned_by_role')
order by table_name,ordinal_position;

select t.tgname as trigger_name,c.relname as table_name,p.proname as function_name,pg_get_triggerdef(t.oid) as definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname='public' and c.relname in('department_plan_items','employee_project_tasks')
order by c.relname,t.tgname;

select p.oid::regprocedure as function_name,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname='public' and p.proname in('employee_project_list','employee_project_task_save','hod_department_plan_save'))
   or (n.nspname='eba_private' and p.proname in('capture_department_task_assigner','employee_task_completion_access','hod_in_department'))
order by 1::text;

-- Existing assigned_by UUIDs are recorded provenance. Role snapshots added by
-- the forward migration intentionally stay NULL for those historical rows;
-- current memberships are NOT evidence of the role held at assignment time.
do $$ declare total bigint; known bigint;
begin
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='assigned_by') then
    execute 'select count(*),count(*) filter(where assigned_by is not null) from public.department_plan_items' into total,known;
    raise notice 'department_plan_items rows %, rows with a recorded assigner %',total,known;
  else
    raise notice 'department_plan_items.assigned_by is absent; historical assigner provenance is unavailable';
  end if;
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='assigned_by') then
    execute 'select count(*),count(*) filter(where assigned_by is not null) from public.employee_project_tasks' into total,known;
    raise notice 'employee_project_tasks rows %, rows with a recorded assigner %',total,known;
  else
    raise notice 'employee_project_tasks.assigned_by is absent; historical assigner provenance is unavailable';
  end if;
end $$;

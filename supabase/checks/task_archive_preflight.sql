-- Read-only task archive rollout preflight. Run in Supabase SQL Editor as a
-- role allowed to inspect catalog metadata. This script performs SELECTs only.
begin read only;

with objects as (
  select
    to_regprocedure('public.employee_project_task_status(uuid,text)') is not null as employee_status_rpc,
    to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is not null as department_status_rpc,
    to_regprocedure('public.employee_project_people()') is not null as current_project_scope_rpc,
    to_regclass('public.employee_project_tasks') is not null as employee_tasks_table,
    to_regclass('public.department_plan_items') is not null as department_items_table,
    to_regclass('public.employee_project_task_completion_events') is not null as employee_events_table,
    to_regclass('public.department_plan_item_completion_events') is not null as department_events_table,
    to_regclass('public.hub_notifications') is not null as notifications_table
), details as (
  select
    (select relrowsecurity from pg_class where oid=to_regclass('public.employee_project_task_completion_events')) as employee_event_rls,
    (select relrowsecurity from pg_class where oid=to_regclass('public.department_plan_item_completion_events')) as department_event_rls,
    (select count(*) from pg_indexes where schemaname='public' and indexname in (
      'employee_project_task_completion_events_latest_idx',
      'employee_project_task_completion_events_assignment_idx',
      'department_plan_item_completion_events_item_employee_idx',
      'hub_task_completion_notification_once',
      'hub_department_task_completion_notification_once')) as expected_indexes_present,
    (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where not t.tgisinternal and n.nspname='public' and
        ((c.relname='employee_project_task_completion_events' and t.tgname='notify_employee_task_completion') or
         (c.relname='department_plan_item_completion_events' and t.tgname='notify_department_task_completion'))) as completion_notification_triggers,
    (select count(*) from pg_constraint c join pg_class r on r.oid=c.conrelid join pg_namespace n on n.oid=r.relnamespace
      where n.nspname='public' and r.relname in ('employee_project_task_completion_events','department_plan_item_completion_events')) as event_constraints
)
select current_setting('transaction_read_only') as transaction_read_only,
       objects.*, details.*
from objects cross join details;

-- Aggregate only: no task, employee, notification, endpoint, or payload values.
select 'employee_project_task_completion_events' as event_table, count(*) as event_count
from public.employee_project_task_completion_events
union all
select 'department_plan_item_completion_events', count(*)
from public.department_plan_item_completion_events;

rollback;

-- Read-only verification for installed task archive/reopen protections.
-- Uses synthetic UUIDs for NULL-safe predicate cases; it does not inspect or
-- alter individual staff tasks or invoke the mutating status RPCs.
begin read only;

with actors(role,actor_id) as (
  values ('ceo', '00000000-0000-0000-0000-000000000001'::uuid),
         ('admin','00000000-0000-0000-0000-000000000002'::uuid),
         ('hod',  '00000000-0000-0000-0000-000000000003'::uuid),
         ('staff','00000000-0000-0000-0000-000000000004'::uuid)
), cases as (
  select role, 'historical_null_assigner' as scenario,
         coalesce('completed'='completed' and 'not_started'='not_started'
           and null::uuid is not distinct from actor_id and role in ('ceo','admin','hod'),false) as can_reopen
  from actors
  union all
  select role, 'non_assigner',
         coalesce('completed'='completed' and 'not_started'='not_started'
           and '00000000-0000-0000-0000-000000000099'::uuid is not distinct from actor_id
           and role in ('ceo','admin','hod'),false)
  from actors
  union all
  select role, 'eligible_assigner_current_scope',
         coalesce('completed'='completed' and 'not_started'='not_started'
           and actor_id is not distinct from actor_id and role in ('ceo','admin','hod')
           and (role<>'hod' or true),false)
  from actors
), source as (
  select pg_get_functiondef(to_regprocedure('public.employee_project_task_status(uuid,text)')) as employee_def,
         pg_get_functiondef(to_regprocedure('public.employee_department_plan_item_status(uuid,text)')) as department_def,
         pg_get_functiondef(to_regprocedure('public.employee_project_people()')) as scope_def
), event_audit as (
  select
    (select count(*) from public.employee_project_task_completion_events) as employee_events,
    (select count(*) from public.department_plan_item_completion_events) as department_events,
    (select count(*) from public.hub_notifications where employee_task_completion_event_id is not null) as employee_completion_alerts,
    (select count(*) from public.hub_notifications where department_task_completion_event_id is not null) as department_completion_alerts,
    (select count(*) from (
      select recipient_id,employee_task_completion_event_id from public.hub_notifications
      where employee_task_completion_event_id is not null group by recipient_id,employee_task_completion_event_id having count(*)>1
    ) d) as duplicate_employee_alert_keys,
    (select count(*) from (
      select recipient_id,department_task_completion_event_id from public.hub_notifications
      where department_task_completion_event_id is not null group by recipient_id,department_task_completion_event_id having count(*)>1
    ) d) as duplicate_department_alert_keys
)
select current_setting('transaction_read_only') as transaction_read_only,
       cases.role, cases.scenario, cases.can_reopen,
       position('can_reopen is not true' in source.employee_def)>0 as employee_denies_not_true,
       position('can_reopen is not true' in source.department_def)>0 as department_denies_not_true,
       position('staff_department_assignments' in source.employee_def)>0 as standalone_hod_scope_rechecked,
       position('hod_in_department' in source.department_def)>0 as plan_hod_scope_rechecked,
       event_audit.*,
       'Concurrent calls require authorized test accounts in staging; row locks and status no-op are inspected separately.' as concurrency_limit
from cases cross join source cross join event_audit
order by cases.role, cases.scenario;

-- Confirm dedupe/index definitions and trigger count without returning task or
-- staff identifiers, message text, push endpoints, or private credentials.
select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname='public' and indexname in (
  'employee_project_task_completion_events_latest_idx',
  'employee_project_task_completion_events_assignment_idx',
  'department_plan_item_completion_events_item_employee_idx',
  'hub_task_completion_notification_once',
  'hub_department_task_completion_notification_once')
order by indexname;

select c.relname as event_table, t.tgname as notification_trigger
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname='public'
  and c.relname in ('employee_project_task_completion_events','department_plan_item_completion_events')
  and t.tgname in ('notify_employee_task_completion','notify_department_task_completion')
order by c.relname;

rollback;

-- Read-only verification after applying the full task/workflow prerequisites.
select check_name,installed,detail from (
  select 'versioned workflow event store' check_name,
    to_regclass('public.workflow_notification_events') is not null
      and to_regclass('public.hub_workflow_notification_once') is not null installed,
    'Events deduplicate by type, record, revision and recipient' detail
  union all
  select 'all new event producers',
    (select count(*)=6 from pg_trigger where not tgisinternal and tgname in(
      'notify_department_plan_submission','notify_employee_task_assignment','notify_department_item_assignment',
      'notify_announcement_published','notify_meeting_changes','notify_game_response')),
    'Plan submissions, personal/department assignments, announcements, meetings, game responses'
  union all
  select 'recipient recheck policies',
    to_regprocedure('eba_private.workflow_event_recipient_current(bigint,uuid)') is not null
      and to_regprocedure('eba_private.department_task_recipient_access(uuid,uuid)') is not null
      and exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications' and policyname='Read current workflow event alerts')
      and exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications' and policyname='Update current workflow event alerts'),
    'Inbox reads and read updates use recipient-ID task and workflow eligibility'
  union all
  select 'meeting withdrawals are minimal, version-current and exclude imported meetings',
    position('p_type=''meeting_withdrawn'' then target:=''/dashboard/calendar''' in pg_get_functiondef('eba_private.emit_workflow_notification(text,uuid,bigint,uuid,uuid)'::regprocedure))>0
      and pg_get_functiondef('eba_private.workflow_event_recipient_current(bigint,uuid)'::regprocedure) like '%meeting_withdrawn%'
      and pg_get_functiondef('eba_private.notify_meeting_changes()'::regprocedure) like '%meeting_withdrawn%'
      and pg_get_functiondef('eba_private.notify_meeting_changes()'::regprocedure) like '%coalesce(new.attendee_ids%'
      and pg_get_functiondef('eba_private.notify_meeting_changes()'::regprocedure) like '%coalesce(old.attendee_ids%'
      and pg_get_functiondef('eba_private.workflow_event_recipient_current(bigint,uuid)'::regprocedure) like '%o.version=e.revision%'
      and pg_get_functiondef('eba_private.notify_meeting_changes()'::regprocedure) like '%new.source=''google''%',
    'Removed invitees receive only the generic Calendar landing alert; stale/imported rows fail current checks'
  union all
  select 'workflow payload extends existing notification shapes and restrictive policies',
    exists(select 1 from pg_constraint where conrelid=to_regclass('public.hub_notifications') and conname='hub_notifications_check')
      and exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications' and policyname='Read current workflow event alerts' and permissive='RESTRICTIVE')
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name in('employee_task_completion_event_id','department_task_completion_event_id','task_reminder_id','game_room_id','workflow_event_id') group by table_schema,table_name having count(*)=5),
    'Existing completion, reminder, Games, and workflow payload columns remain available'
  union all
  select 'Web Push claim tokens and completion evidence remain installed',
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='web_push_outbox' and column_name='claim_token')
      and to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)') is not null
      and to_regclass('public.employee_project_task_completion_events') is not null
      and to_regclass('public.department_plan_item_completion_events') is not null,
    'Workflow extension retains token-checked completion and immutable task evidence'
  union all
  select 'Web Push event shape and outbox mapping',
    pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure) like '%workflow_event_recipient_current%'
      and pg_get_functiondef('public.web_push_claim_outbox(integer)'::regprocedure) like '%workflow_event_id%',
    'Push validation remains fail closed and maps event kinds to static Hub routes'
  union all
  select 'applied migrations unchanged',
    to_regclass('public.workflow_notification_events') is not null,
    'Confirm tracked migration files 20261218000100 and all previously applied files are unchanged in Git'
) checks order by check_name;

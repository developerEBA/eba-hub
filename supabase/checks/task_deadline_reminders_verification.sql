begin transaction read only;
with routines as (
  select
    pg_get_functiondef(to_regprocedure('eba_private.task_deadline_member(uuid)')) as member_fn,
    pg_get_functiondef(to_regprocedure('eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)')) as eligible_fn,
    pg_get_functiondef(to_regprocedure('eba_private.task_deadline_reminder_visible(bigint)')) as visible_fn,
    pg_get_functiondef(to_regprocedure('eba_private.sync_task_deadline_reminder(text,uuid,integer,uuid,date,boolean,boolean)')) as schedule_fn,
    pg_get_functiondef(to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)')) as delivery_fn,
    pg_get_functiondef(to_regprocedure('eba_private.bump_task_deadline_revision()')) as revision_fn
), checks(name,passed) as (
  select 'Persistent reminder queue and task notification reference exist',
    to_regclass('public.task_deadline_reminders') is not null
    and exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='task_reminder_id')
    and exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name='deadline_reminder_revision')
    and exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name='deadline_reminder_revision')
  union all
  select 'Task alert exclusivity survives Games-first and reminders-first installation order',
    exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass
      and conname='hub_task_reminder_game_room_exclusive' and convalidated)
    and (
      not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='game_room_id')
      or coalesce((select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check'),'') ilike '%game_room_id%'
    )
  union all
  select 'Installed Games migration still preserves the game invitation alert shape',
    not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='game_room_id')
    or coalesce((select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check'),'') ilike '%game_room_id%'
  union all
  select 'Reminder target is 09:00 WAT on the preceding Lagos date, with date-only semantics',
    replace(regexp_replace(lower(schedule_fn),'\s+','','g'),'::date','') ilike '%((p_due-1)+time''09:00'')attimezone''africa/lagos''%'
  from routines
  union all
  select 'Sent and cancelled reminders retain their original scheduled_for value',
    (select is_nullable='NO' from information_schema.columns where table_schema='public' and table_name='task_deadline_reminders' and column_name='scheduled_for')
    and schedule_fn not ilike '%scheduled_for=null%'
    and delivery_fn not ilike '%scheduled_for=null%'
  from routines
  union all
  select 'Task changes invalidate pending reminders and use a new revision',
    revision_fn ilike '%assignee_user_id%' and revision_fn ilike '%due_date%' and revision_fn ilike '%completed%'
    and exists(select 1 from pg_trigger where not tgisinternal and tgname='department_task_deadline_revision')
    and exists(select 1 from pg_trigger where not tgisinternal and tgname='employee_task_deadline_revision')
  from routines
  union all
  select 'Standalone and submitted-plan tasks are scheduled by triggers',
    exists(select 1 from pg_trigger where not tgisinternal and tgname='department_item_deadline_reminder')
    and exists(select 1 from pg_trigger where not tgisinternal and tgname='employee_task_deadline_reminder')
    and exists(select 1 from pg_trigger where not tgisinternal and tgname='department_plan_deadline_reminders')
  union all
  select 'Department-plan eligibility rechecks role, verification, current same-department assignment, and submitted plan',
    eligible_fn ilike '%staff_department_assignments%'
    and eligible_fn ilike '%a.department=p.department%'
    and eligible_fn ilike '%recipient_role in(''hod'',''staff'')%'
    and eligible_fn ilike '%p.status=''submitted''%'
    and eligible_fn ilike '%email_confirmed_at is not null%'
    and eligible_fn ilike '%banned_until%'
  from routines
  union all
  select 'Delivery rechecks current recipient eligibility using the queued recipient ID',
    delivery_fn ilike '%assignee_user_id%' and delivery_fn ilike '%due_date%' and delivery_fn ilike '%deadline_reminder_revision%'
    and delivery_fn ilike '%task_deadline_recipient_eligible%'
    and delivery_fn ilike '%r.recipient_id%'
    and delivery_fn ilike '%current_status=''completed''%'
  from routines
  union all
  select 'Reminder visibility rechecks the current recipient and plan department',
    visible_fn ilike '%task_deadline_recipient_eligible%'
    and eligible_fn ilike '%staff_department_assignments%' and eligible_fn ilike '%a.department=p.department%'
  from routines
  union all
  select 'Authenticated reminder reads are limited to the current recipient/task assignment',
    has_column_privilege('authenticated','public.task_deadline_reminders','id','SELECT')
    and exists(select 1 from pg_policies where schemaname='public' and tablename='task_deadline_reminders' and policyname='Read own current task deadline reminders' and qual ilike '%auth.uid%task_deadline_reminder_visible%')
    and exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications' and policyname='Task alerts require current assignment' and permissive='RESTRICTIVE')
  union all
  select 'Only the service worker can invoke reminder delivery',
    has_function_privilege('service_role','public.deliver_task_deadline_reminders(timestamptz,integer)','EXECUTE')
    and not has_function_privilege('authenticated','public.deliver_task_deadline_reminders(timestamptz,integer)','EXECUTE')
    and not (select prosecdef from pg_proc where oid=to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)'))
  union all
  select 'Realtime publication includes the recipient inbox table',
    exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='hub_notifications')
  union all
  select 'The existing authenticated notification channel is recipient-filtered',
    pg_get_functiondef(to_regprocedure('eba_private.task_deadline_reminder_visible(bigint)')) ilike '%recipient_id=auth.uid%'
  from routines
)
select name,case when passed then 'PASS' else 'FAIL' end as result from checks order by name;

select task_kind,status,count(*) as reminders,
       min(scheduled_for) as next_scheduled_for,
       count(*) filter(where status='scheduled') as pending_count,
       count(*) filter(where status='sent') as sent_count,
       count(*) filter(where status='cancelled') as cancelled_count
from public.task_deadline_reminders group by task_kind,status order by task_kind,status;

select p.oid::regprocedure as function_signature,p.prosecdef as security_definer,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname,p.proname) in (('public','deliver_task_deadline_reminders'),('eba_private','task_deadline_member'),('eba_private','task_deadline_recipient_eligible'),('eba_private','task_deadline_reminder_visible'),('eba_private','sync_task_deadline_reminder'))
order by 1::text;
rollback;

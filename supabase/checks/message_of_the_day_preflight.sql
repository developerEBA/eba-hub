-- Read-only prerequisites check before installing 20261222000100.
begin read only;
with required_columns(table_schema,table_name,column_name) as (
  values
    ('public','good_vibes_messages','id'),('public','good_vibes_messages','message'),
    ('public','good_vibes_settings','first_delay_minutes'),('public','good_vibes_settings','second_delay_minutes'),
    ('public','good_vibes_settings','followup_min_minutes'),('public','good_vibes_settings','work_start'),('public','good_vibes_settings','work_end'),('public','good_vibes_settings','max_daily_notifications'),
    ('public','good_vibes_preferences','user_id'),('public','good_vibes_preferences','muted'),
    ('public','good_vibes_state','user_id'),('public','good_vibes_state','schedule_day'),('public','good_vibes_state','next_delivery_at'),
    ('public','good_vibes_state','deliveries_today'),('public','good_vibes_state','push_cycle'),
    ('public','good_vibes_message_usage','user_id'),('public','good_vibes_message_usage','channel'),('public','good_vibes_message_usage','period'),('public','good_vibes_message_usage','cycle'),('public','good_vibes_message_usage','message_id'),
    ('public','good_vibes_push_outbox','recipient_id'),('public','good_vibes_push_outbox','subscription_id'),('public','good_vibes_push_outbox','sequence'),
    ('public','good_vibes_push_outbox','scheduled_day'),('public','good_vibes_push_outbox','status'),('public','good_vibes_push_outbox','available_at'),
    ('public','web_push_subscriptions','id'),('public','web_push_subscriptions','user_id'),
    ('public','staff_memberships','user_id'),('public','staff_memberships','status')
), columns_check as (
  select count(*) filter(where c.column_name is null) as missing_count,
         coalesce(jsonb_agg(jsonb_build_object('table',r.table_schema||'.'||r.table_name,'column',r.column_name)) filter(where c.column_name is null),'[]'::jsonb) as missing_columns
  from required_columns r left join information_schema.columns c
    on c.table_schema=r.table_schema and c.table_name=r.table_name and c.column_name=r.column_name
), constraints_check as (
  select
    exists(select 1 from pg_constraint c where c.conrelid=to_regclass('public.good_vibes_push_outbox') and c.contype in('u','p')
      and (select array_agg(a.attname order by k.ordinality) from unnest(c.conkey) with ordinality k(attnum,ordinality) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum)=array['recipient_id','sequence']::name[]) as outbox_conflict_key,
    exists(select 1 from pg_constraint c where c.conrelid=to_regclass('public.good_vibes_message_usage') and c.contype='p'
      and (select array_agg(a.attname order by k.ordinality) from unnest(c.conkey) with ordinality k(attnum,ordinality) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum)=array['user_id','channel','period','cycle','message_id']::name[]) as usage_conflict_key
), dependencies as (
  select jsonb_build_object(
    'good_vibes_messages',to_regclass('public.good_vibes_messages') is not null,
    'good_vibes_settings',to_regclass('public.good_vibes_settings') is not null,
    'good_vibes_preferences',to_regclass('public.good_vibes_preferences') is not null,
    'good_vibes_state',to_regclass('public.good_vibes_state') is not null,
    'good_vibes_message_usage',to_regclass('public.good_vibes_message_usage') is not null,
    'good_vibes_push_outbox',to_regclass('public.good_vibes_push_outbox') is not null,
    'web_push_subscriptions',to_regclass('public.web_push_subscriptions') is not null,
    'staff_memberships',to_regclass('public.staff_memberships') is not null,
    'auth_users',to_regclass('auth.users') is not null,
    'worker_wakeup_state',to_regclass('eba_private.vercel_worker_wakeup_state') is not null,
    'good_vibes_schedule_due',to_regprocedure('public.good_vibes_schedule_due(integer)') is not null,
    'good_vibes_recovery_cron_function',to_regprocedure('eba_private.recover_good_vibes()') is not null,
    'worker_post_rpc',to_regprocedure('eba_private.post_vercel_notification_worker(text)') is not null,
    'good_vibes_next_work_time',to_regprocedure('eba_private.good_vibes_next_work_time(timestamptz)') is not null,
    'good_vibes_mute_rpc',to_regprocedure('public.good_vibes_set_muted(boolean)') is not null,
    'legacy_daily_entry_rpc',to_regprocedure('public.good_vibes_dashboard_entry()') is not null,
    'good_vibes_recovery_cron_active',exists(select 1 from cron.job j where j.jobname='eba-hub-good-vibes-recovery' and j.active and j.schedule='* * * * *' and j.command='select eba_private.recover_good_vibes();'),
    'good_vibes_worker_mode_enabled',exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='good-vibes-only' and s.enabled),
    'active_account_check',to_regprocedure('eba_private.connect_is_active(uuid)') is not null
  ) as value
)
select jsonb_build_object(
  'transaction_read_only',current_setting('transaction_read_only'),
  'database_timezone',current_setting('TimeZone'),
  'good_vibes_library',jsonb_build_object(
    'count',(select count(*) from public.good_vibes_messages),
    'unique_ids',(select count(distinct id) from public.good_vibes_messages),
    'daily_eligible_count',(select count(*) from public.good_vibes_messages where daily_eligible)),
  'required_columns',jsonb_build_object('missing_count',columns_check.missing_count,'missing',columns_check.missing_columns),
  'conflict_constraints',jsonb_build_object('outbox_recipient_sequence',constraints_check.outbox_conflict_key,'usage_primary_key',constraints_check.usage_conflict_key),
  'dependencies',dependencies.value
) as preflight
from columns_check cross join constraints_check cross join dependencies;
rollback;

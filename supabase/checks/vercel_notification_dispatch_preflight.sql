-- READ ONLY. Safe to run before any optional extension/schema is installed.
-- It never emits Cron command text, Vault values, HTTP headers, or notification content.
select jsonb_build_object(
  'runtime', jsonb_build_object(
    'current_user', current_user,
    'server_version', current_setting('server_version'),
    'server_version_num', current_setting('server_version_num'),
    'pg_cron_version', (select e.extversion from pg_catalog.pg_extension e where e.extname='pg_cron'),
    'pg_cron_10s_30s_compatible', coalesce((
      select split_part(e.extversion,'.',1)::integer>1
        or (split_part(e.extversion,'.',1)::integer=1 and split_part(e.extversion,'.',2)::integer>=5)
      from pg_catalog.pg_extension e where e.extname='pg_cron'
    ),false) and current_setting('server_version_num')::integer>=150001,
    'cron_schema_usage', case when to_regnamespace('cron') is null then false else has_schema_privilege(current_user,to_regnamespace('cron'),'USAGE') end,
    'cron_named_schedule_execute', case when to_regprocedure('cron.schedule(text,text,text)') is null then false else has_function_privilege(current_user,to_regprocedure('cron.schedule(text,text,text)'),'EXECUTE') end
  ),
  'feature_objects', jsonb_build_object(
    'web_push_outbox', to_regclass('public.web_push_outbox') is not null,
    'web_push_subscriptions', to_regclass('public.web_push_subscriptions') is not null,
    'web_push_claim', to_regprocedure('public.web_push_claim_outbox(integer)') is not null,
    'web_push_finish', to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)') is not null,
    'web_push_recipient_guard', to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is not null,
    'unread_count', to_regprocedure('public.web_push_unread_notification_count(uuid)') is not null,
    'task_reminder_table', to_regclass('public.task_deadline_reminders') is not null,
    'task_reminder_delivery', to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)') is not null,
    'task_reminder_eligibility', to_regprocedure('eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)') is not null,
    'good_vibes_outbox', to_regclass('public.good_vibes_push_outbox') is not null,
    'good_vibes_state', to_regclass('public.good_vibes_state') is not null,
    'good_vibes_preferences', to_regclass('public.good_vibes_preferences') is not null,
    'good_vibes_settings', to_regclass('public.good_vibes_settings') is not null,
    'good_vibes_messages', to_regclass('public.good_vibes_messages') is not null,
    'good_vibes_schedule', to_regprocedure('public.good_vibes_schedule_due(integer)') is not null,
    'good_vibes_claim', to_regprocedure('public.good_vibes_claim_push(integer)') is not null,
    'good_vibes_finish', to_regprocedure('public.good_vibes_finish_push(bigint,uuid,text,text)') is not null,
    'good_vibes_set_muted', to_regprocedure('public.good_vibes_set_muted(boolean)') is not null,
    'active_membership_guard', to_regprocedure('eba_private.connect_is_active(uuid)') is not null,
    'vault_view', to_regclass('vault.decrypted_secrets') is not null,
    'pg_net_post', to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null,
    'pg_net_queue', to_regclass('net.http_request_queue') is not null,
    'pg_net_response_log', to_regclass('net._http_response') is not null,
    'pgcrypto_hmac', to_regprocedure('extensions.hmac(bytea,bytea,text)') is not null,
    'cron_jobs', to_regclass('cron.job') is not null,
    'cron_run_log', to_regclass('cron.job_run_details') is not null
  ),
  'required_feature_columns_present', jsonb_build_object(
    'web_push_outbox', (select count(*)=9 from information_schema.columns where table_schema='public' and table_name='web_push_outbox' and column_name in ('event_type','status','available_at','locked_until','created_at','sent_at','notification_id','recipient_id','subscription_id')),
    'web_push_subscriptions', (select count(*)=5 from information_schema.columns where table_schema='public' and table_name='web_push_subscriptions' and column_name in ('id','user_id','endpoint','p256dh','auth_key')),
    'task_reminders', (select count(*)=3 from information_schema.columns where table_schema='public' and table_name='task_deadline_reminders' and column_name in ('status','scheduled_for','recipient_id')),
    'good_vibes_outbox', (select count(*)=6 from information_schema.columns where table_schema='public' and table_name='good_vibes_push_outbox' and column_name in ('recipient_id','subscription_id','status','available_at','locked_until','scheduled_day')),
    'good_vibes_state', (select count(*)=4 from information_schema.columns where table_schema='public' and table_name='good_vibes_state' and column_name in ('user_id','schedule_day','next_delivery_at','deliveries_today')),
    'good_vibes_preferences', (select count(*)=2 from information_schema.columns where table_schema='public' and table_name='good_vibes_preferences' and column_name in ('user_id','muted')),
    'good_vibes_settings', (select count(*)=4 from information_schema.columns where table_schema='public' and table_name='good_vibes_settings' and column_name in ('singleton','work_start','work_end','max_daily_notifications')),
    'good_vibes_messages', (select count(*)=6 from information_schema.columns where table_schema='public' and table_name='good_vibes_messages' and column_name in ('id','message','category','daily_eligible','time_of_day','enabled'))
  ),
  'good_vibes_200_message_library', case when to_regclass('public.good_vibes_messages') is null then 'TABLE_MISSING' else
    query_to_xml($q$select count(*)=200 and count(distinct id)=200 and count(*) filter(where daily_eligible)=50
      and count(*) filter(where id ~ '^gv-(00[1-9]|0[1-9][0-9]|1[0-9][0-9]|200)$')=200
      and min(id)='gv-001' and max(id)='gv-200' and bool_and(length(btrim(message))>0) as complete
      from public.good_vibes_messages$q$,false,true,'')::text end,
  'migration_history_informational', case
    when to_regclass('supabase_migrations.schema_migrations') is null
      or not exists(select 1 from information_schema.columns where table_schema='supabase_migrations' and table_name='schema_migrations' and column_name='version')
      or not has_table_privilege(current_user,to_regclass('supabase_migrations.schema_migrations'),'SELECT') then
    jsonb_build_object('available',false,'status','informational: schema_migrations is unavailable; live schema checks remain authoritative')
    else jsonb_build_object('available',true,'good_vibes_01600_recorded',
      query_to_xml($q$select exists(select 1 from supabase_migrations.schema_migrations where version='20261218001600') as recorded$q$,false,true,'')::text) end,
  'worker_function_acl_and_security', query_to_xml($q$select n.nspname as function_schema,p.proname as function_name,
      p.prosecdef as security_definer,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
      has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_execute
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
      where p.oid in (to_regprocedure('public.web_push_claim_outbox(integer)'),to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)'),
        to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'),to_regprocedure('public.good_vibes_schedule_due(integer)'),
        to_regprocedure('public.good_vibes_claim_push(integer)'),to_regprocedure('public.good_vibes_finish_push(bigint,uuid,text,text)'),
        to_regprocedure('public.good_vibes_set_muted(boolean)'),
        to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)'),to_regprocedure('eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)'))
      order by n.nspname,p.proname$q$,false,true,'')::text,
  'good_vibes_mute_rpc_permissions', case when to_regprocedure('public.good_vibes_set_muted(boolean)') is null then 'FUNCTION_MISSING' else
    query_to_xml($q$select
      has_function_privilege('authenticated',to_regprocedure('public.good_vibes_set_muted(boolean)'),'EXECUTE') as authenticated_execute,
      has_function_privilege('anon',to_regprocedure('public.good_vibes_set_muted(boolean)'),'EXECUTE') as anon_execute,
      has_function_privilege('service_role',to_regprocedure('public.good_vibes_set_muted(boolean)'),'EXECUTE') as service_role_execute$q$,false,true,'')::text end,
  'vault_values_valid_without_returning_values', case when to_regclass('vault.decrypted_secrets') is null then 'VAULT_UNAVAILABLE' else
    query_to_xml($q$select
      exists(select 1 from vault.decrypted_secrets where name='eba_hub_vercel_origin' and decrypted_secret='https://eba-hub.vercel.app') as approved_origin,
      exists(select 1 from vault.decrypted_secrets where name='eba_hub_calendar_sync_secret'
        and length(decrypted_secret)>=32 and decrypted_secret=btrim(decrypted_secret) and decrypted_secret !~ '[[:space:]]') as worker_secret_valid$q$,false,true,'')::text end,
  'pg_net_api_role_access', case when to_regclass('net.http_request_queue') is null or to_regclass('net._http_response') is null then 'PG_NET_UNAVAILABLE' else
    query_to_xml($q$select role_name,
      has_table_privilege(role_name,'net.http_request_queue','SELECT') as can_read_request_queue,
      has_table_privilege(role_name,'net._http_response','SELECT') as can_read_response_log
      from (values('anon'::name),('authenticated'::name),('service_role'::name)) r(role_name)$q$,false,true,'')::text end,
  'pg_net_outbound_integrations', query_to_xml($q$select n.nspname as function_schema,p.proname as function_name,
      p.prosecdef as security_definer,has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
      where p.prosrc ilike '%net.http_post%' and n.nspname not in ('pg_catalog','information_schema')
      order by n.nspname,p.proname$q$,false,true,'')::text,
  'scheduler_inventory_redacted', case when to_regclass('cron.job') is null then 'CRON_UNAVAILABLE' else
    query_to_xml($q$select jobid,jobname,schedule,active,username,
      command ilike '%/api/calendar/sync%' as calls_calendar_sync,
      command ilike '%/api/calendar/sync%' and command not ilike '%work-push-only%'
        and command not ilike '%task-reminders-only%' and command not ilike '%good-vibes-only%'
        and command not ilike '%web-push-only%' as generic_sync_may_overlap,
      command ilike '%work-push-only%' as work_push_mode,
      command ilike '%task-reminders-only%' as task_reminder_mode,
      command ilike '%good-vibes-only%' as good_vibes_mode,
      command ilike '%web-push-only%' as combined_web_push_mode
      from cron.job order by jobid$q$,false,true,'')::text end,
  'scheduler_recent_run_aggregates', case when to_regclass('cron.job_run_details') is null then 'CRON_RUN_LOG_UNAVAILABLE' else
    query_to_xml($q$select j.jobname,d.status,count(*) as runs,max(d.start_time) as latest,
      percentile_cont(.95) within group(order by d.end_time-d.start_time) as p95_duration
      from cron.job j left join cron.job_run_details d on d.jobid=j.jobid and d.start_time>now()-interval '7 days'
      group by j.jobname,d.status order by j.jobname,d.status$q$,false,true,'')::text end
) as read_only_notification_dispatch_preflight;

-- Baseline prerequisites and security state; these catalog reads are safe if tables are absent.
select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,
  has_table_privilege('anon',c.oid,'SELECT') as anon_select,
  has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select,
  has_table_privilege('service_role',c.oid,'SELECT') as service_role_select
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
where (n.nspname='public' and c.relname in ('web_push_outbox','web_push_subscriptions','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages','task_deadline_reminders'))
   or (n.nspname='net' and c.relname in ('http_request_queue','_http_response'))
order by n.nspname,c.relname;

-- Policies for installed queue/preference tables only; policy expressions are omitted.
select schemaname,tablename,policyname,permissive,roles,cmd
from pg_catalog.pg_policies
where (schemaname='public' and tablename in ('web_push_outbox','web_push_subscriptions','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages','task_deadline_reminders'))
order by schemaname,tablename,policyname;

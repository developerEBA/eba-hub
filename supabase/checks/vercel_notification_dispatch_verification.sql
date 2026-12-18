-- READ ONLY. Run after install, first before activation and again after activation.
-- This script never returns Cron command text, Vault values, HTTP headers/bodies,
-- notification content, endpoints, or provider error messages.
do $$
declare v_proc record;
begin
  if to_regclass('eba_private.vercel_worker_wakeup_state') is null
    or to_regprocedure('eba_private.post_vercel_notification_worker(text)') is null
    or to_regprocedure('eba_private.recover_work_push()') is null
    or to_regprocedure('eba_private.recover_task_reminders()') is null
    or to_regprocedure('eba_private.recover_good_vibes()') is null then
    raise exception 'Dispatcher objects are incomplete';
  end if;
  if (select count(*) from eba_private.vercel_worker_wakeup_state)<>3
    or (select count(distinct enabled) from eba_private.vercel_worker_wakeup_state)<>1
    or exists(select 1 from eba_private.vercel_worker_wakeup_state where configured_origin<>'https://eba-hub.vercel.app') then
    raise exception 'Dispatcher modes or approved production origin are incorrect';
  end if;
  if (select count(*) from pg_catalog.pg_trigger t where t.tgrelid='public.web_push_outbox'::regclass
      and t.tgname='web_push_wake_vercel_after_outbox' and not t.tgisinternal and t.tgenabled<>'D'
      and (t.tgtype & 1)=1 and (t.tgtype & 4)=4)<>1 then
    raise exception 'Expected one enabled AFTER INSERT row trigger on web_push_outbox';
  end if;
  for v_proc in select p.oid,p.prosecdef,p.proconfig from pg_catalog.pg_proc p
    where p.oid in ('eba_private.post_vercel_notification_worker(text)'::regprocedure,
      'eba_private.set_vercel_notification_dispatch_enabled(boolean)'::regprocedure,
      'eba_private.wake_work_push_after_outbox_insert()'::regprocedure,
      'eba_private.recover_work_push()'::regprocedure,'eba_private.recover_task_reminders()'::regprocedure,
      'eba_private.recover_good_vibes()'::regprocedure,
      'public.consume_vercel_notification_wakeup(text,bigint,uuid)'::regprocedure) loop
    if not v_proc.prosecdef or not exists(
      select 1 from unnest(coalesce(v_proc.proconfig,'{}'::text[])) as cfg(setting)
      where split_part(cfg.setting,'=',1)='search_path'
        and trim(both '"' from substring(cfg.setting from position('=' in cfg.setting)+1))=''
    ) then
      raise exception 'A protected dispatcher function is not SECURITY DEFINER with an explicitly empty search_path';
    end if;
  end loop;
  if has_function_privilege('anon','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or has_function_privilege('authenticated','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or has_function_privilege('service_role','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or has_function_privilege('anon','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or has_function_privilege('authenticated','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or has_function_privilege('service_role','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or not has_function_privilege('service_role','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE')
    or has_function_privilege('anon','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE')
    or has_function_privilege('anon','eba_private.wake_work_push_after_outbox_insert()','EXECUTE')
    or has_function_privilege('authenticated','eba_private.wake_work_push_after_outbox_insert()','EXECUTE')
    or has_function_privilege('service_role','eba_private.wake_work_push_after_outbox_insert()','EXECUTE')
    or has_function_privilege('anon','eba_private.recover_work_push()','EXECUTE')
    or has_function_privilege('authenticated','eba_private.recover_work_push()','EXECUTE')
    or has_function_privilege('service_role','eba_private.recover_work_push()','EXECUTE')
    or has_function_privilege('anon','eba_private.recover_task_reminders()','EXECUTE')
    or has_function_privilege('authenticated','eba_private.recover_task_reminders()','EXECUTE')
    or has_function_privilege('service_role','eba_private.recover_task_reminders()','EXECUTE')
    or has_function_privilege('anon','eba_private.recover_good_vibes()','EXECUTE')
    or has_function_privilege('authenticated','eba_private.recover_good_vibes()','EXECUTE')
    or has_function_privilege('service_role','eba_private.recover_good_vibes()','EXECUTE') then
    raise exception 'A browser/API role can directly execute a protected dispatcher helper';
  end if;
  if has_table_privilege('anon','net.http_request_queue','SELECT')
    or has_table_privilege('authenticated','net.http_request_queue','SELECT')
    or has_table_privilege('anon','net._http_response','SELECT')
    or has_table_privilege('authenticated','net._http_response','SELECT') then
    raise notice 'pg_net tables are readable by an API role; existing Supabase grants are preserved and dispatcher requests must contain no reusable Authorization credential';
  end if;
  if exists(select 1 from net.http_request_queue q where q.url='https://eba-hub.vercel.app/api/calendar/sync'
    and q.headers->>'X-EBA-Worker-Mode' in ('work-push-only','task-reminders-only','good-vibes-only')
    and (q.headers ? 'Authorization' or q.headers ? 'authorization')) then
    raise exception 'Dispatcher request queue contains a reusable Authorization header';
  end if;
  if not has_function_privilege('service_role','public.web_push_claim_outbox(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.web_push_finish_outbox(bigint,uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_schedule_due(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_claim_push(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_finish_push(bigint,uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.deliver_task_deadline_reminders(timestamptz,integer)','EXECUTE') then
    raise exception 'Required service-role worker grants are missing';
  end if;
  if to_regprocedure('public.good_vibes_set_muted(boolean)') is null
    or not has_function_privilege('authenticated','public.good_vibes_set_muted(boolean)','EXECUTE')
    or has_function_privilege('anon','public.good_vibes_set_muted(boolean)','EXECUTE')
    or has_function_privilege('service_role','public.good_vibes_set_muted(boolean)','EXECUTE') then
    raise exception 'Good Vibes mute RPC permissions do not match the active-user settings path';
  end if;
  if (select count(*) from public.good_vibes_messages)<>200
    or (select count(distinct id) from public.good_vibes_messages)<>200
    or (select count(*) from public.good_vibes_messages where daily_eligible)<>50
    or (select min(id) from public.good_vibes_messages)<>'gv-001'
    or (select max(id) from public.good_vibes_messages)<>'gv-200' then
    raise exception 'Good Vibes library contents do not match the installed 200-message set';
  end if;
  if (select count(*) from pg_catalog.pg_class c where c.relnamespace='public'::regnamespace
      and c.relname in ('web_push_subscriptions','web_push_outbox','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages')
      and c.relrowsecurity)<>7
    or exists(select 1 from pg_catalog.pg_policies p where p.schemaname='public'
      and p.tablename in ('web_push_subscriptions','web_push_outbox','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages')
      and (p.roles @> array['anon'::name] or p.roles @> array['authenticated'::name] or p.roles @> array['public'::name])) then
    raise exception 'Notification or Good Vibes private-table RLS is disabled or exposed to browser roles';
  end if;
  if (select count(*) from cron.job where jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery'))<>3
    or not exists(select 1 from cron.job j join eba_private.vercel_worker_wakeup_state s on s.worker_mode='work-push-only'
      where j.jobname='eba-hub-work-push-recovery' and j.active=s.enabled and j.schedule='10 seconds' and j.command ilike '%recover_work_push%')
    or not exists(select 1 from cron.job j join eba_private.vercel_worker_wakeup_state s on s.worker_mode='task-reminders-only'
      where j.jobname='eba-hub-task-reminder-recovery' and j.active=s.enabled and j.schedule='30 seconds' and j.command ilike '%recover_task_reminders%')
    or not exists(select 1 from cron.job j join eba_private.vercel_worker_wakeup_state s on s.worker_mode='good-vibes-only'
      where j.jobname='eba-hub-good-vibes-recovery' and j.active=s.enabled and j.schedule='* * * * *' and j.command ilike '%recover_good_vibes%') then
    raise exception 'Recovery schedules must exist with active state matching dispatcher activation';
  end if;
  if exists(select 1 from cron.job j
      join pg_catalog.pg_proc p on p.oid=case j.jobname
        when 'eba-hub-work-push-recovery' then to_regprocedure('eba_private.recover_work_push()')
        when 'eba-hub-task-reminder-recovery' then to_regprocedure('eba_private.recover_task_reminders()')
        when 'eba-hub-good-vibes-recovery' then to_regprocedure('eba_private.recover_good_vibes()') end
      where j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
        and (not has_function_privilege(j.username,p.oid,'EXECUTE') or j.username<>pg_get_userbyid(p.proowner))) then
    raise exception 'A Cron job owner cannot execute its matching recovery function as the function owner';
  end if;
  if not exists(select 1 from vault.decrypted_secrets where name='eba_hub_vercel_origin' and decrypted_secret='https://eba-hub.vercel.app')
    or not exists(select 1 from vault.decrypted_secrets where name='eba_hub_calendar_sync_secret'
      and length(decrypted_secret)>=32 and decrypted_secret=btrim(decrypted_secret) and decrypted_secret !~ '[[:space:]]') then
    raise exception 'Vault endpoint or worker credential is missing or invalid';
  end if;
end; $$;

-- Activation state and Cron active flags must move together. After the forward
-- correction is installed, all rows and all three schedules start disabled.
select worker_mode,enabled,(activated_at is not null) as has_activation_timestamp,
  configured_origin,last_requested_at
from eba_private.vercel_worker_wakeup_state order by worker_mode;

select j.jobname,j.active as cron_active,s.enabled as dispatcher_enabled,
  (j.active=s.enabled) as activation_is_synchronized
from cron.job j join eba_private.vercel_worker_wakeup_state s on s.worker_mode=case j.jobname
  when 'eba-hub-work-push-recovery' then 'work-push-only'
  when 'eba-hub-task-reminder-recovery' then 'task-reminders-only'
  when 'eba-hub-good-vibes-recovery' then 'good-vibes-only' end
where j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
order by j.jobname;

-- Scheduler ownership/permissions and safe classifications. Command text is never returned.
select j.jobname,j.schedule,j.active,j.username,
  (j.username=current_user) as owned_by_current_verifier,
  j.command ilike '%recover_work_push%' as invokes_work_recovery,
  j.command ilike '%recover_task_reminders%' as invokes_task_reminders,
  j.command ilike '%recover_good_vibes%' as invokes_good_vibes
from cron.job j where j.jobname in
  ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
order by j.jobname;

-- Any result above zero requires another schedule review before activation.
select count(*) as active_generic_calendar_sync_jobs_that_may_overlap
from cron.job j where j.active
  and j.jobname not in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
  and j.command ilike '%/api/calendar/sync%'
  and j.command not ilike '%work-push-only%'
  and j.command not ilike '%task-reminders-only%'
  and j.command not ilike '%good-vibes-only%'
  and j.command not ilike '%web-push-only%';

select has_schema_privilege(current_user,'cron','USAGE') as current_role_has_cron_schema_usage,
  case when to_regprocedure('cron.schedule(text,text,text)') is null then false
    else has_function_privilege(current_user,to_regprocedure('cron.schedule(text,text,text)'),'EXECUTE') end as can_schedule_named_cron;

-- Aggregate HTTP status/timing only. Never return pg_net request headers/body or response content.
select status_code,count(*) as responses,count(*) filter(where timed_out) as timeouts,
  max(created) as latest_response
from net._http_response where created>now()-interval '7 days'
group by status_code order by status_code;

-- pg_net 0.20.4's request queue has no creation timestamp; report only its
-- actual queued row count. Response timing continues to use _http_response.created.
select count(*) as queued_http_requests
from net.http_request_queue;

-- Queue health is counts and ages only; no recipients or content.
select 'web_push' as queue,status,count(*) as rows,
  min(coalesce(locked_until,available_at)) filter(where status in ('pending','leased')) as oldest_due_or_lease
from public.web_push_outbox group by status
union all
select 'good_vibes',status,count(*),min(coalesce(locked_until,available_at)) filter(where status in ('pending','leased'))
from public.good_vibes_push_outbox group by status
union all
select 'task_reminders',status,count(*),min(scheduled_for) filter(where status='scheduled')
from public.task_deadline_reminders group by status
order by 1,2;

-- Delivery latency measures server queue-to-push-provider acceptance, not device display time.
select 'ordinary_web_push_provider_accept' as queue,count(*) as delivered,
  percentile_cont(.50) within group(order by extract(epoch from(sent_at-created_at))) as p50_seconds,
  percentile_cont(.95) within group(order by extract(epoch from(sent_at-created_at))) as p95_seconds
from public.web_push_outbox where event_type='notification' and status='sent' and sent_at>now()-interval '7 days'
union all
select 'task_deadline_inbox_delivery',count(*),
  percentile_cont(.50) within group(order by extract(epoch from(sent_at-scheduled_for))),
  percentile_cont(.95) within group(order by extract(epoch from(sent_at-scheduled_for)))
from public.task_deadline_reminders where status='sent' and sent_at>now()-interval '7 days'
union all
select 'good_vibes_provider_accept',count(*),
  percentile_cont(.50) within group(order by extract(epoch from(sent_at-available_at))),
  percentile_cont(.95) within group(order by extract(epoch from(sent_at-available_at)))
from public.good_vibes_push_outbox where status='sent' and sent_at>now()-interval '7 days';

-- Aggregate Cron health; return_message and command (which may contain secrets) are omitted.
select j.jobname,d.status,count(*) as runs,max(d.start_time) as latest_run,
  percentile_cont(.95) within group(order by d.end_time-d.start_time) as p95_job_duration
from cron.job j left join cron.job_run_details d on d.jobid=j.jobid and d.start_time>now()-interval '7 days'
where j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
group by j.jobname,d.status order by j.jobname,d.status;

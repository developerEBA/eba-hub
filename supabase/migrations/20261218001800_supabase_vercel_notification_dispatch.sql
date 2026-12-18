begin;

do $$
declare v_cron_version text;
begin
  if to_regclass('public.web_push_outbox') is null
    or to_regclass('public.web_push_subscriptions') is null
    or to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.web_push_enqueue_notification()') is null
    or to_regprocedure('eba_private.web_push_enqueue_badge_update()') is null
    or to_regclass('public.task_deadline_reminders') is null
    or to_regclass('public.good_vibes_push_outbox') is null
    or to_regclass('public.good_vibes_state') is null
    or to_regclass('public.good_vibes_preferences') is null
    or to_regclass('public.good_vibes_messages') is null
    or to_regclass('public.good_vibes_settings') is null
    or to_regprocedure('public.web_push_claim_outbox(integer)') is null
    or to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)') is null
    or to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is null
    or to_regprocedure('public.web_push_unread_notification_count(uuid)') is null
    or to_regprocedure('public.good_vibes_schedule_due(integer)') is null
    or to_regprocedure('public.good_vibes_claim_push(integer)') is null
    or to_regprocedure('public.good_vibes_finish_push(bigint,uuid,text,text)') is null
    or to_regprocedure('public.good_vibes_set_muted(boolean)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)') is null
    or to_regprocedure('public.deliver_task_deadline_reminders(timestamptz,integer)') is null
    or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
    or to_regclass('net.http_request_queue') is null
    or to_regclass('net._http_response') is null
    or to_regclass('vault.decrypted_secrets') is null
    or to_regclass('cron.job') is null
    or to_regprocedure('cron.schedule(text,text,text)') is null
    or to_regprocedure('extensions.hmac(bytea,bytea,text)') is null then
    raise exception 'Vercel notification dispatch requires installed Web Push, task reminder and Good Vibes migrations plus pg_net, Vault and Supabase Cron.';
  end if;
  if not exists(select 1 from pg_catalog.pg_trigger t where t.tgrelid='public.hub_notifications'::regclass
      and t.tgname='web_push_enqueue_after_notification' and t.tgenabled<>'D')
    or not exists(select 1 from pg_catalog.pg_trigger t where t.tgrelid='public.hub_notifications'::regclass
      and t.tgname='web_push_enqueue_badge_after_read' and t.tgenabled<>'D') then
    raise exception 'Installed inbox-to-Web-Push triggers are missing or disabled.';
  end if;
  select e.extversion into v_cron_version from pg_catalog.pg_extension e where e.extname='pg_cron';
  if v_cron_version is null
    or split_part(v_cron_version,'.',1)::integer<1
    or (split_part(v_cron_version,'.',1)::integer=1 and split_part(v_cron_version,'.',2)::integer<5)
    or current_setting('server_version_num')::integer<150001 then
    raise exception 'Installed pg_cron/Postgres version does not support required 10-second and 30-second schedules; inspect preflight.';
  end if;
  if not has_schema_privilege(current_user,'cron','USAGE')
    or not has_function_privilege(current_user,'cron.schedule(text,text,text)','EXECUTE') then
    raise exception 'Migration role cannot create Supabase Cron schedules.';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='web_push_outbox'
      and column_name in ('event_type','status','available_at','locked_until','created_at','sent_at','notification_id','recipient_id','subscription_id') group by table_schema,table_name having count(*)=9)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='task_deadline_reminders'
      and column_name in ('status','scheduled_for','sent_at') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='good_vibes_push_outbox'
      and column_name in ('status','available_at','locked_until','scheduled_day','sent_at') group by table_schema,table_name having count(*)=5)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='good_vibes_state'
      and column_name in ('user_id','schedule_day','next_delivery_at','deliveries_today') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='good_vibes_preferences'
      and column_name in ('user_id','muted') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='good_vibes_settings'
      and column_name in ('singleton','work_start','work_end','max_daily_notifications') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='good_vibes_messages'
      and column_name in ('id','message','category','daily_eligible','time_of_day','enabled') group by table_schema,table_name having count(*)=6)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='web_push_subscriptions'
      and column_name in ('id','user_id','endpoint','p256dh','auth_key') group by table_schema,table_name having count(*)=5)
    or (select count(*) from pg_catalog.pg_class c where c.relnamespace='public'::regnamespace
      and c.relname in ('web_push_subscriptions','web_push_outbox','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages')
      and c.relrowsecurity)<7
    or exists(select 1 from pg_catalog.pg_policies p where p.schemaname='public'
      and p.tablename in ('web_push_subscriptions','web_push_outbox','good_vibes_push_outbox','good_vibes_state','good_vibes_preferences','good_vibes_settings','good_vibes_messages')
      and (p.roles @> array['anon'::name] or p.roles @> array['authenticated'::name] or p.roles @> array['public'::name]))
    or not exists(select 1 from pg_catalog.pg_policies p where p.schemaname='public' and p.tablename='task_deadline_reminders'
      and lower(p.policyname)='read own current task deadline reminders'
      and lower(coalesce(p.qual,'')) like '%recipient_id%' and lower(coalesce(p.qual,'')) like '%auth.uid%')
    or has_table_privilege('anon','public.web_push_outbox','SELECT')
    or has_table_privilege('authenticated','public.web_push_outbox','SELECT')
    or has_table_privilege('anon','public.web_push_subscriptions','SELECT')
    or has_table_privilege('authenticated','public.web_push_subscriptions','SELECT')
    or not has_table_privilege('service_role','public.web_push_outbox','SELECT')
    or not has_table_privilege('service_role','public.web_push_subscriptions','SELECT')
    or not has_table_privilege('service_role','public.good_vibes_push_outbox','SELECT')
    or not has_table_privilege('service_role','public.good_vibes_state','SELECT')
    or not has_table_privilege('service_role','public.good_vibes_preferences','SELECT')
    or not has_table_privilege('service_role','public.good_vibes_settings','SELECT')
    or not has_table_privilege('service_role','public.task_deadline_reminders','SELECT')
    or (select count(*) from public.good_vibes_messages)<>200
    or (select count(distinct id) from public.good_vibes_messages)<>200
    or (select count(*) from public.good_vibes_messages where daily_eligible)<>50
    or (select min(id) from public.good_vibes_messages)<>'gv-001'
    or (select max(id) from public.good_vibes_messages)<>'gv-200'
    or exists(select 1 from generate_series(1,200) i(n) where not exists(
      select 1 from public.good_vibes_messages m where m.id='gv-'||lpad(i.n::text,3,'0') and length(btrim(m.message))>0)) then
    raise exception 'Notification dispatch prerequisites have incompatible columns or the Good Vibes 200-message library is incomplete.';
  end if;
  if not exists(select 1 from vault.decrypted_secrets where name='eba_hub_vercel_origin' and decrypted_secret='https://eba-hub.vercel.app')
    or not exists(select 1 from vault.decrypted_secrets where name='eba_hub_calendar_sync_secret'
      and length(decrypted_secret)>=32 and decrypted_secret=btrim(decrypted_secret) and decrypted_secret !~ '[[:space:]]') then
    raise exception 'Create eba_hub_vercel_origin and eba_hub_calendar_sync_secret in Supabase Vault before installing notification dispatch.';
  end if;
  if exists(select 1 from cron.job j where
      j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
      or j.command ilike '%work-push-only%'
      or j.command ilike '%task-reminders-only%'
      or j.command ilike '%good-vibes-only%'
      or j.command ilike '%web-push-only%'
      or j.command ilike '%recover_work_push%'
      or j.command ilike '%recover_task_reminders%'
      or j.command ilike '%recover_good_vibes%'
      or (j.active and j.command ilike '%/api/calendar/sync%'
        and j.command not ilike '%work-push-only%'
        and j.command not ilike '%task-reminders-only%'
        and j.command not ilike '%good-vibes-only%'
        and j.command not ilike '%web-push-only%')) then
    raise exception 'A notification/worker or ambiguous generic Calendar sync Cron job already exists. Review the preflight, preserving Calendar/Google schedules, before installing dispatch.';
  end if;
  if not has_function_privilege('service_role','public.web_push_claim_outbox(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.web_push_finish_outbox(bigint,uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_schedule_due(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_claim_push(integer)','EXECUTE')
    or not has_function_privilege('service_role','public.good_vibes_finish_push(bigint,uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.deliver_task_deadline_reminders(timestamptz,integer)','EXECUTE')
    or has_function_privilege('anon','public.web_push_claim_outbox(integer)','EXECUTE')
    or has_function_privilege('authenticated','public.web_push_claim_outbox(integer)','EXECUTE')
    or has_function_privilege('anon','public.web_push_finish_outbox(bigint,uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.web_push_finish_outbox(bigint,uuid,text,text)','EXECUTE')
    or has_function_privilege('anon','public.good_vibes_schedule_due(integer)','EXECUTE')
    or has_function_privilege('authenticated','public.good_vibes_schedule_due(integer)','EXECUTE')
    or has_function_privilege('anon','public.good_vibes_claim_push(integer)','EXECUTE')
    or has_function_privilege('authenticated','public.good_vibes_claim_push(integer)','EXECUTE')
    or has_function_privilege('anon','public.good_vibes_finish_push(bigint,uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.good_vibes_finish_push(bigint,uuid,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.good_vibes_set_muted(boolean)','EXECUTE')
    or has_function_privilege('anon','public.good_vibes_set_muted(boolean)','EXECUTE')
    or has_function_privilege('service_role','public.good_vibes_set_muted(boolean)','EXECUTE') then
    raise exception 'Installed delivery RPC grants do not match the protected service-role worker path.';
  end if;
end; $$;

create table eba_private.vercel_worker_wakeup_state (
  worker_mode text primary key check(worker_mode in ('work-push-only','task-reminders-only','good-vibes-only')),
  enabled boolean not null default false,
  configured_origin text not null default 'https://eba-hub.vercel.app' check(configured_origin='https://eba-hub.vercel.app'),
  activated_at timestamptz,
  last_requested_at timestamptz
);
insert into eba_private.vercel_worker_wakeup_state(worker_mode) values
  ('work-push-only'),('task-reminders-only'),('good-vibes-only');
alter table eba_private.vercel_worker_wakeup_state enable row level security;
revoke all on eba_private.vercel_worker_wakeup_state from public,anon,authenticated,service_role;

create table eba_private.vercel_worker_wakeup_nonces (
  nonce uuid primary key,
  worker_mode text not null check(worker_mode in ('work-push-only','task-reminders-only','good-vibes-only')),
  expires_at timestamptz not null
);
create index vercel_worker_wakeup_nonces_expiry_idx on eba_private.vercel_worker_wakeup_nonces(expires_at);
alter table eba_private.vercel_worker_wakeup_nonces enable row level security;
revoke all on eba_private.vercel_worker_wakeup_nonces from public,anon,authenticated,service_role;

-- The request queued in pg_net carries a short-lived signed mode/timestamp/nonce,
-- never the reusable Vault bearer secret. The Vercel route validates HMAC first,
-- then consumes the nonce through its server-only service-role client.
create function public.consume_vercel_notification_wakeup(p_mode text,p_timestamp bigint,p_nonce uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_inserted uuid;
begin
  if auth.role() is distinct from 'service_role' or p_mode not in ('work-push-only','task-reminders-only','good-vibes-only')
    or p_timestamp is null or p_nonce is null
    or abs(floor(extract(epoch from clock_timestamp()))::bigint-p_timestamp)>120
    or not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode=p_mode and s.enabled
      and s.configured_origin='https://eba-hub.vercel.app') then return false; end if;
  delete from eba_private.vercel_worker_wakeup_nonces n where n.expires_at<=clock_timestamp();
  insert into eba_private.vercel_worker_wakeup_nonces(nonce,worker_mode,expires_at)
    values(p_nonce,p_mode,clock_timestamp()+interval '5 minutes') on conflict(nonce) do nothing returning nonce into v_inserted;
  return v_inserted is not null;
end; $$;
revoke all on function public.consume_vercel_notification_wakeup(text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.consume_vercel_notification_wakeup(text,bigint,uuid) to service_role;

create function eba_private.set_vercel_notification_dispatch_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare v_rows integer;
begin
  if p_enabled is null then raise exception 'Activation value is required'; end if;
  if p_enabled and (
    not exists(select 1 from vault.decrypted_secrets where name='eba_hub_vercel_origin' and decrypted_secret='https://eba-hub.vercel.app')
    or not exists(select 1 from vault.decrypted_secrets where name='eba_hub_calendar_sync_secret'
      and length(decrypted_secret)>=32 and decrypted_secret=btrim(decrypted_secret) and decrypted_secret !~ '[[:space:]]')
  ) then raise exception 'Approved production endpoint or worker credential is missing or invalid'; end if;
  update eba_private.vercel_worker_wakeup_state s set enabled=p_enabled,
    activated_at=case when p_enabled then coalesce(s.activated_at,clock_timestamp()) else s.activated_at end,
    last_requested_at=null;
  get diagnostics v_rows=row_count;
  if v_rows<>3 then raise exception 'Expected exactly three dispatcher modes'; end if;
end; $$;
revoke all on function eba_private.set_vercel_notification_dispatch_enabled(boolean) from public,anon,authenticated,service_role;

create function eba_private.post_vercel_notification_worker(p_mode text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_origin text; v_secret text; v_request_id bigint; v_timestamp text; v_nonce uuid; v_signature text;
begin
  if p_mode is null or p_mode not in ('work-push-only','task-reminders-only','good-vibes-only') then return false; end if;
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode=p_mode and s.enabled
      and s.configured_origin='https://eba-hub.vercel.app') then return false; end if;
  select d.decrypted_secret into v_origin from vault.decrypted_secrets d where d.name='eba_hub_vercel_origin' limit 1;
  select d.decrypted_secret into v_secret from vault.decrypted_secrets d where d.name='eba_hub_calendar_sync_secret' limit 1;
  if v_origin is distinct from 'https://eba-hub.vercel.app'
    or v_secret is null or length(v_secret)<32 or v_secret<>btrim(v_secret)
    or v_secret ~ '[[:space:]]' then return false; end if;
  v_timestamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
  v_nonce:=gen_random_uuid();
  v_signature:=encode(extensions.hmac(convert_to(p_mode||'.'||v_timestamp||'.'||v_nonce::text,'UTF8'),convert_to(v_secret,'UTF8'),'sha256'),'hex');
  select net.http_post(
    url:=v_origin||'/api/calendar/sync',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Content-Type','application/json','X-EBA-Worker-Mode',p_mode,
      'X-EBA-Worker-Timestamp',v_timestamp,'X-EBA-Worker-Nonce',v_nonce::text,'X-EBA-Worker-Signature',v_signature),
    timeout_milliseconds:=120000
  ) into v_request_id;
  return v_request_id is not null;
exception when others then
  -- The outboxes remain durable. A later conditional Cron pass recovers any
  -- request that could not be queued; do not roll back the source notification.
  return false;
end; $$;
revoke all on function eba_private.post_vercel_notification_worker(text) from public,anon,authenticated,service_role;

create function eba_private.wake_work_push_after_outbox_insert()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_wake boolean:=false;
begin
  if new.status<>'pending' or new.event_type not in ('notification','badge') then return new; end if;
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='work-push-only' and s.enabled) then return new; end if;
  if not exists(select 1 from public.hub_notifications n join public.web_push_subscriptions sub
      on sub.id=new.subscription_id and sub.user_id=new.recipient_id
      where n.id=new.notification_id
        and eba_private.web_push_recipient_is_current(to_jsonb(n),new.recipient_id,new.event_type='badge')) then return new; end if;
  update eba_private.vercel_worker_wakeup_state s set last_requested_at=clock_timestamp()
    where s.worker_mode='work-push-only'
      and (s.last_requested_at is null or s.last_requested_at<=clock_timestamp()-interval '2 seconds')
    returning true into v_wake;
  if coalesce(v_wake,false) then perform eba_private.post_vercel_notification_worker('work-push-only'); end if;
  return new;
exception when others then
  -- The notification/outbox insert is authoritative. Wake-up errors are recovered by Cron.
  return new;
end; $$;
revoke all on function eba_private.wake_work_push_after_outbox_insert() from public,anon,authenticated,service_role;
create trigger web_push_wake_vercel_after_outbox
  after insert on public.web_push_outbox for each row
  execute function eba_private.wake_work_push_after_outbox_insert();

create function eba_private.recover_work_push()
returns void language plpgsql security definer set search_path=''
as $$ declare v_wake boolean:=false;
begin
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='work-push-only' and s.enabled) then return; end if;
  if exists(select 1 from public.web_push_outbox q
      join public.hub_notifications n on n.id=q.notification_id
      join public.web_push_subscriptions sub on sub.id=q.subscription_id and sub.user_id=q.recipient_id
      where q.event_type in ('notification','badge')
        and ((q.status='pending' and q.available_at<=now()) or (q.status='leased' and q.locked_until<now()))
        and eba_private.web_push_recipient_is_current(to_jsonb(n),q.recipient_id,q.event_type='badge')) then
    update eba_private.vercel_worker_wakeup_state s set last_requested_at=clock_timestamp()
      where s.worker_mode='work-push-only'
        and (s.last_requested_at is null or s.last_requested_at<=clock_timestamp()-interval '20 seconds')
      returning true into v_wake;
    if coalesce(v_wake,false) then perform eba_private.post_vercel_notification_worker('work-push-only'); end if;
  end if;
end; $$;
revoke all on function eba_private.recover_work_push() from public,anon,authenticated,service_role;

create function eba_private.recover_task_reminders()
returns void language plpgsql security definer set search_path=''
as $$ declare v_wake boolean:=false;
begin
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='task-reminders-only' and s.enabled) then return; end if;
  if exists(select 1 from public.task_deadline_reminders r where r.status='scheduled' and r.scheduled_for<=now()) then
    update eba_private.vercel_worker_wakeup_state s set last_requested_at=clock_timestamp()
      where s.worker_mode='task-reminders-only'
        and (s.last_requested_at is null or s.last_requested_at<=clock_timestamp()-interval '30 seconds')
      returning true into v_wake;
    if coalesce(v_wake,false) then perform eba_private.post_vercel_notification_worker('task-reminders-only'); end if;
  end if;
end; $$;
revoke all on function eba_private.recover_task_reminders() from public,anon,authenticated,service_role;

create function eba_private.recover_good_vibes()
returns void language plpgsql security definer set search_path=''
as $$
declare v_now_lagos timestamp:=clock_timestamp() at time zone 'Africa/Lagos';
  v_wake boolean:=false;
begin
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='good-vibes-only' and s.enabled) then return; end if;
  if extract(isodow from v_now_lagos::date)>5
    or v_now_lagos::time<(select s.work_start from public.good_vibes_settings s where s.singleton)
    or v_now_lagos::time>=(select s.work_end from public.good_vibes_settings s where s.singleton) then return; end if;
  if exists(select 1 from public.good_vibes_push_outbox q
      join public.web_push_subscriptions sub on sub.id=q.subscription_id and sub.user_id=q.recipient_id
      where q.status in ('pending','leased')
        and ((q.status='pending' and q.available_at<=now()) or (q.status='leased' and q.locked_until<now()))
        and q.scheduled_day=v_now_lagos::date
        and extract(isodow from v_now_lagos::date)<6
        and v_now_lagos::time >= (select s.work_start from public.good_vibes_settings s where s.singleton)
        and v_now_lagos::time < (select s.work_end from public.good_vibes_settings s where s.singleton)
        and eba_private.connect_is_active(q.recipient_id)
        and not exists(select 1 from public.good_vibes_preferences p where p.user_id=q.recipient_id and p.muted))
    or exists(select 1 from public.good_vibes_state s
      join public.good_vibes_preferences p on p.user_id=s.user_id and not p.muted
      join public.good_vibes_settings cfg on cfg.singleton
      where s.next_delivery_at<=now() and s.schedule_day=v_now_lagos::date
        and s.deliveries_today<cfg.max_daily_notifications
        and extract(isodow from v_now_lagos::date)<6
        and v_now_lagos::time >= cfg.work_start and v_now_lagos::time<cfg.work_end
        and eba_private.connect_is_active(s.user_id)
        and exists(select 1 from public.web_push_subscriptions sub where sub.user_id=s.user_id)
        and not exists(select 1 from public.good_vibes_push_outbox q where q.recipient_id=s.user_id and q.status in ('pending','leased'))) then
    update eba_private.vercel_worker_wakeup_state s set last_requested_at=clock_timestamp()
      where s.worker_mode='good-vibes-only'
        and (s.last_requested_at is null or s.last_requested_at<=clock_timestamp()-interval '60 seconds')
      returning true into v_wake;
    if coalesce(v_wake,false) then perform eba_private.post_vercel_notification_worker('good-vibes-only'); end if;
  end if;
end; $$;
revoke all on function eba_private.recover_good_vibes() from public,anon,authenticated,service_role;

-- Conditional database-side recovery avoids idle calls to Vercel. Calendar and
-- Google integration jobs are deliberately not inspected, replaced or rescheduled.
select cron.schedule('eba-hub-work-push-recovery','10 seconds','select eba_private.recover_work_push();');
select cron.schedule('eba-hub-task-reminder-recovery','30 seconds','select eba_private.recover_task_reminders();');
select cron.schedule('eba-hub-good-vibes-recovery','* * * * *','select eba_private.recover_good_vibes();');

notify pgrst,'reload schema';
commit;

-- PostgreSQL assertions for an installed dispatcher. Read only and safe to roll back.
-- This verifies deployed definitions/grants/queue state without inserting work or making HTTP calls.
begin transaction read only;

do $$
declare v_work text; v_task text; v_gv text; v_trigger text; v_post text; v_control text; v_web_claim text; v_gv_claim text; v_task_delivery text;
begin
  if to_regclass('eba_private.vercel_worker_wakeup_state') is null
    or to_regprocedure('eba_private.set_vercel_notification_dispatch_enabled(boolean)') is null
    or to_regprocedure('eba_private.post_vercel_notification_worker(text)') is null
    or to_regprocedure('eba_private.recover_work_push()') is null
    or to_regprocedure('eba_private.recover_task_reminders()') is null
    or to_regprocedure('eba_private.recover_good_vibes()') is null then
    raise exception 'FAIL: dispatcher objects are incomplete';
  end if;
  if (select count(*) from eba_private.vercel_worker_wakeup_state)<>3
    or (select count(distinct enabled) from eba_private.vercel_worker_wakeup_state)<>1
    or exists(select 1 from eba_private.vercel_worker_wakeup_state where configured_origin<>'https://eba-hub.vercel.app') then
    raise exception 'FAIL: activation is partial or production origin differs';
  end if;
  if has_function_privilege('anon','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or has_function_privilege('authenticated','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or has_function_privilege('service_role','eba_private.set_vercel_notification_dispatch_enabled(boolean)','EXECUTE')
    or has_function_privilege('anon','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or has_function_privilege('authenticated','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or has_function_privilege('service_role','eba_private.post_vercel_notification_worker(text)','EXECUTE')
    or not has_function_privilege('service_role','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE')
    or has_function_privilege('anon','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.consume_vercel_notification_wakeup(text,bigint,uuid)','EXECUTE') then
    raise exception 'FAIL: activation/dispatch RPC grants do not match the protected server path';
  end if;
  select pg_get_functiondef('eba_private.post_vercel_notification_worker(text)'::regprocedure) into v_post;
  if position('authorization' in lower(v_post))>0 or position('x-eba-worker-signature' in lower(v_post))=0 then
    raise exception 'FAIL: queued worker request contains a reusable credential or omits its one-time signature';
  end if;
  if exists(select 1 from net.http_request_queue q where q.url='https://eba-hub.vercel.app/api/calendar/sync'
      and q.headers->>'X-EBA-Worker-Mode' in ('work-push-only','task-reminders-only','good-vibes-only')
      and (q.headers ? 'Authorization' or q.headers ? 'authorization')) then
    raise exception 'FAIL: dispatcher queued a reusable Authorization header';
  end if;

  select pg_get_functiondef('eba_private.recover_work_push()'::regprocedure) into v_work;
  select pg_get_functiondef('eba_private.recover_task_reminders()'::regprocedure) into v_task;
  select pg_get_functiondef('eba_private.recover_good_vibes()'::regprocedure) into v_gv;
  select pg_get_functiondef('eba_private.set_vercel_notification_dispatch_enabled(boolean)'::regprocedure) into v_control;
  if position('cron.alter_job' in lower(v_control))=0 then
    raise exception 'FAIL: activation control does not synchronize Cron job active flags';
  end if;
  select pg_get_functiondef('public.web_push_claim_outbox(integer)'::regprocedure) into v_web_claim;
  select pg_get_functiondef('public.good_vibes_claim_push(integer)'::regprocedure) into v_gv_claim;
  select pg_get_functiondef('public.deliver_task_deadline_reminders(timestamptz,integer)'::regprocedure) into v_task_delivery;
  if position('q.event_type in (' in lower(v_work))=0
    or position('q.status=''pending'' and q.available_at<=now()' in lower(v_work))=0
    or position('q.status=''leased'' and q.locked_until<now()' in lower(v_work))=0
    or position('web_push_recipient_is_current' in lower(v_work))=0
    or position('web_push_subscriptions' in lower(v_work))=0 then
    raise exception 'FAIL: work-push wake predicate diverges from installed claim eligibility';
  end if;
  if position('event_type' in lower(v_web_claim))=0
    or position('status=''pending''' in lower(v_web_claim))=0
    or position('available_at<=now()' in lower(v_web_claim))=0
    or position('locked_until<now()' in lower(v_web_claim))=0
    or position('web_push_recipient_is_current' in lower(v_web_claim))=0
    or position('web_push_subscriptions' in lower(v_web_claim))=0 then
    raise exception 'FAIL: installed Web Push claim semantics changed; reconcile recovery predicate';
  end if;
  if position('status=''scheduled''' in lower(v_task))=0
    or position('scheduled_for<=now()' in lower(v_task))=0
    or position('30 seconds' in lower(v_task))=0 then
    raise exception 'FAIL: task reminder wake predicate diverges from the scheduled reminder worker';
  end if;
  if position('q.status=''pending'' and q.available_at<=now()' in lower(v_gv))=0
    or position('q.status=''leased'' and q.locked_until<now()' in lower(v_gv))=0
    or position('connect_is_active' in lower(v_gv))=0
    or position('good_vibes_preferences' in lower(v_gv))=0
    or position('not p.muted' in lower(v_gv))=0
    or position('web_push_subscriptions' in lower(v_gv))=0
    or position('max_daily_notifications' in lower(v_gv))=0
    or position('work_start' in lower(v_gv))=0
    or position('work_end' in lower(v_gv))=0
    or position('skip' in lower(v_gv))=0 then
    raise exception 'FAIL: Good Vibes wake predicate omits worker schedule/preferences/eligibility';
  end if;
  if position('status=''pending''' in lower(v_gv_claim))=0
    or position('available_at<=now()' in lower(v_gv_claim))=0
    or position('locked_until<now()' in lower(v_gv_claim))=0
    or position('connect_is_active' in lower(v_gv_claim))=0
    or position('good_vibes_preferences' in lower(v_gv_claim))=0
    or position('work_start' in lower(v_gv_claim))=0
    or position('work_end' in lower(v_gv_claim))=0
    or position('web_push_subscriptions' in lower(v_gv_claim))=0 then
    raise exception 'FAIL: installed Good Vibes claim semantics changed; reconcile recovery predicate';
  end if;
  if position('status=''scheduled''' in lower(v_task_delivery))=0
    or position('scheduled_for<=now_at' in lower(v_task_delivery))=0
    or position('for update skip locked' in lower(v_task_delivery))=0
    or position('task_deadline_recipient_eligible' in lower(v_task_delivery))=0 then
    raise exception 'FAIL: installed task reminder delivery eligibility/claim path changed';
  end if;
  select pg_get_triggerdef(t.oid) into v_trigger from pg_catalog.pg_trigger t
    where t.tgrelid='public.web_push_outbox'::regclass and t.tgname='web_push_wake_vercel_after_outbox'
      and t.tgenabled<>'D' and not t.tgisinternal;
  if v_trigger is null or lower(v_trigger) not like '%after insert%' or lower(v_trigger) not like '%for each row%' then
    raise exception 'FAIL: outbox wake trigger is not an enabled AFTER INSERT row trigger';
  end if;
  if position('exception when others' in lower(pg_get_functiondef('eba_private.wake_work_push_after_outbox_insert()'::regprocedure)))=0 then
    raise exception 'FAIL: wake-up error could abort the original outbox insert';
  end if;
  if (select count(*) from public.good_vibes_messages)<>200 then
    raise exception 'FAIL: installed Good Vibes message library is incomplete';
  end if;
  if (select count(*) from cron.job where jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery'))<>3 then
    raise exception 'FAIL: expected exactly three dispatcher Cron jobs';
  end if;
  if exists(select 1 from cron.job j join eba_private.vercel_worker_wakeup_state s on s.worker_mode=case j.jobname
      when 'eba-hub-work-push-recovery' then 'work-push-only'
      when 'eba-hub-task-reminder-recovery' then 'task-reminders-only'
      when 'eba-hub-good-vibes-recovery' then 'good-vibes-only' end
      where j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
        and j.active is distinct from s.enabled) then
    raise exception 'FAIL: dispatcher state and Cron active flags are not synchronized';
  end if;
  raise notice 'PASS: claim predicates, active memberships, subscriptions/preferences, activation gate, queue privacy, trigger failure isolation and scheduler entries';
end; $$;

rollback;

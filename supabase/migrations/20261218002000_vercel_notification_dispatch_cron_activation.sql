begin;

do $$
declare v_set_owner text; v_job_count integer;
begin
  if to_regclass('eba_private.vercel_worker_wakeup_state') is null
    or to_regprocedure('eba_private.set_vercel_notification_dispatch_enabled(boolean)') is null
    or to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is null then
    raise exception 'Dispatcher state, activation function, or pg_cron alter_job prerequisite is missing';
  end if;
  if not has_function_privilege(current_user,'cron.alter_job(bigint,text,text,text,text,boolean)','EXECUTE') then
    raise exception 'Migration role cannot control dispatcher Cron jobs';
  end if;
  select pg_get_userbyid(p.proowner) into v_set_owner
  from pg_catalog.pg_proc p where p.oid='eba_private.set_vercel_notification_dispatch_enabled(boolean)'::regprocedure;
  select count(*) into v_job_count from cron.job j where j.jobname in
    ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
    and j.username=v_set_owner
    and ((j.jobname='eba-hub-work-push-recovery' and j.schedule='10 seconds' and j.command='select eba_private.recover_work_push();')
      or (j.jobname='eba-hub-task-reminder-recovery' and j.schedule='30 seconds' and j.command='select eba_private.recover_task_reminders();')
      or (j.jobname='eba-hub-good-vibes-recovery' and j.schedule='* * * * *' and j.command='select eba_private.recover_good_vibes();'));
  if v_job_count<>3 then
    raise exception 'Expected exactly the three dispatcher-owned Cron jobs with their original schedules, commands, and owner';
  end if;
  if (select count(*) from eba_private.vercel_worker_wakeup_state)<>3
    or (select count(distinct enabled) from eba_private.vercel_worker_wakeup_state)<>1 then
    raise exception 'Dispatcher mode state is incomplete or inconsistent';
  end if;
end; $$;

-- Replacing this owner-only control keeps each state transition and the matching
-- pg_cron active-flag changes in the same transaction.
create or replace function eba_private.set_vercel_notification_dispatch_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare v_rows integer; v_jobs integer:=0; v_job record;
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

  for v_job in select j.jobid from cron.job j where j.username=pg_get_userbyid((select p.proowner from pg_catalog.pg_proc p
        where p.oid='eba_private.set_vercel_notification_dispatch_enabled(boolean)'::regprocedure))
      and ((j.jobname='eba-hub-work-push-recovery' and j.schedule='10 seconds' and j.command='select eba_private.recover_work_push();')
        or (j.jobname='eba-hub-task-reminder-recovery' and j.schedule='30 seconds' and j.command='select eba_private.recover_task_reminders();')
        or (j.jobname='eba-hub-good-vibes-recovery' and j.schedule='* * * * *' and j.command='select eba_private.recover_good_vibes();'))
    loop
      perform cron.alter_job(v_job.jobid,active:=p_enabled);
      v_jobs:=v_jobs+1;
    end loop;
  if v_jobs<>3 or (select count(*) from cron.job j where j.jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery'))<>3
    or exists(select 1 from cron.job j where j.jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
      and j.active is distinct from p_enabled) then
    raise exception 'Dispatcher state and all three Cron active flags could not be synchronized';
  end if;
end; $$;
revoke all on function eba_private.set_vercel_notification_dispatch_enabled(boolean) from public,anon,authenticated,service_role;

-- pg_cron activates jobs by default when cron.schedule is called. Migration
-- 01800 correctly gated HTTP dispatch on state but left idle recovery jobs
-- active. Reconcile conservatively: pause all modes and deactivate exactly
-- these three named jobs; never touch Calendar/Google jobs.
update eba_private.vercel_worker_wakeup_state set enabled=false,last_requested_at=null;
do $$
declare v_job record; v_jobs integer:=0;
begin
  for v_job in select j.jobid from cron.job j where j.jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
    loop
      perform cron.alter_job(v_job.jobid,active:=false);
      v_jobs:=v_jobs+1;
    end loop;
  if v_jobs<>3 or exists(select 1 from cron.job where jobname in
      ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery') and active) then
    raise exception 'Could not pause all dispatcher Cron jobs';
  end if;
end; $$;

commit;

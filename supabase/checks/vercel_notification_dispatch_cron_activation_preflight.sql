-- READ ONLY. Run before applying 20261218002000_vercel_notification_dispatch_cron_activation.sql.
-- Displays only named job state, schedules, owner compatibility and required function availability.
select
  to_regprocedure('eba_private.set_vercel_notification_dispatch_enabled(boolean)') is not null as installed_dispatcher_control,
  to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is not null as cron_alter_job_available,
  case when to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is null then false
    else has_function_privilege(current_user,to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)'),'EXECUTE') end as current_user_can_alter_cron_jobs,
  to_regclass('cron.job') is not null as cron_job_catalog_available;

select j.jobname,j.schedule,j.active,j.username,
  pg_get_userbyid(p.proowner) as dispatcher_control_owner,
  j.username=pg_get_userbyid(p.proowner) as matching_job_and_control_owner,
  case j.jobname
    when 'eba-hub-work-push-recovery' then j.command='select eba_private.recover_work_push();'
    when 'eba-hub-task-reminder-recovery' then j.command='select eba_private.recover_task_reminders();'
    when 'eba-hub-good-vibes-recovery' then j.command='select eba_private.recover_good_vibes();'
    else false end as expected_command
from cron.job j
cross join pg_catalog.pg_proc p
where p.oid=to_regprocedure('eba_private.set_vercel_notification_dispatch_enabled(boolean)')
  and j.jobname in ('eba-hub-work-push-recovery','eba-hub-task-reminder-recovery','eba-hub-good-vibes-recovery')
order by j.jobname;

select s.worker_mode,s.enabled,
  j.jobname,j.active as cron_active,
  j.active is not distinct from s.enabled as activation_synchronized
from eba_private.vercel_worker_wakeup_state s
left join cron.job j on j.jobname=case s.worker_mode
  when 'work-push-only' then 'eba-hub-work-push-recovery'
  when 'task-reminders-only' then 'eba-hub-task-reminder-recovery'
  when 'good-vibes-only' then 'eba-hub-good-vibes-recovery' end
order by s.worker_mode;

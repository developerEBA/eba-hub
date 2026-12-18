-- Executed by verify-task-deadline-reminders.mjs inside one outer transaction
-- after the unapplied migration text has been included. The caller rolls back
-- all schema and fixture changes when this workflow finishes.
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('a0000000-0000-4000-8000-000000000001','authenticated','authenticated','task-reminder-employee-one@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('a0000000-0000-4000-8000-000000000002','authenticated','authenticated','task-reminder-employee-two@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('a0000000-0000-4000-8000-000000000003','authenticated','authenticated','task-reminder-employee-outsider@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('a0000000-0000-4000-8000-000000000004','authenticated','authenticated','task-reminder-hod-development@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('a0000000-0000-4000-8000-000000000005','authenticated','authenticated','task-reminder-hod-graphics@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('a0000000-0000-4000-8000-000000000006','authenticated','authenticated','task-reminder-employee-removed@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');

insert into public.staff_memberships(user_id,role,status) values
 ('a0000000-0000-4000-8000-000000000001','staff','active'),
 ('a0000000-0000-4000-8000-000000000002','staff','active'),
 ('a0000000-0000-4000-8000-000000000003','staff','active'),
 ('a0000000-0000-4000-8000-000000000004','hod','active'),
 ('a0000000-0000-4000-8000-000000000005','hod','active'),
 ('a0000000-0000-4000-8000-000000000006','staff','active');
insert into public.staff_department_assignments(user_id,department) values
 ('a0000000-0000-4000-8000-000000000001','development'),
 ('a0000000-0000-4000-8000-000000000002','development'),
 ('a0000000-0000-4000-8000-000000000003','communications'),
 ('a0000000-0000-4000-8000-000000000004','development'),
 ('a0000000-0000-4000-8000-000000000005','graphics'),
 ('a0000000-0000-4000-8000-000000000006','development');
insert into public.department_plans(id,department,period_kind,period_start,title,status) values
 ('b0000000-0000-4000-8000-000000000001','development','month','2099-01-01','Reminder integration plan','submitted');

-- Eligible staff/HOD, wrong-department staff/HOD, completion, reschedule and reassignment.
insert into public.department_plan_items(id,plan_id,title,owner,due_date,status,assignee_user_id) values
 ('c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','Delivery and visibility','test','2099-01-10','in_progress','a0000000-0000-4000-8000-000000000001'),
 ('c0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000001','HOD eligible','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000004'),
 ('c0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000001','Wrong department staff','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000003'),
 ('c0000000-0000-4000-8000-000000000004','b0000000-0000-4000-8000-000000000001','Wrong department HOD','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000005'),
 ('c0000000-0000-4000-8000-000000000005','b0000000-0000-4000-8000-000000000001','Completed before dispatch','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000001'),
 ('c0000000-0000-4000-8000-000000000006','b0000000-0000-4000-8000-000000000001','Rescheduled task','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000001'),
 ('c0000000-0000-4000-8000-000000000007','b0000000-0000-4000-8000-000000000001','Reassigned task','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000001'),
 ('c0000000-0000-4000-8000-000000000008','b0000000-0000-4000-8000-000000000001','Assignment removed before delivery','test','2099-01-10','not_started','a0000000-0000-4000-8000-000000000006');

do $$ declare scheduled timestamptz; total integer;
begin
  select scheduled_for into scheduled from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001' and status='scheduled';
  if scheduled is distinct from ((date '2099-01-10' - 1) + time '09:00') at time zone 'Africa/Lagos' then
    raise exception 'FAIL: exact preceding-day Lagos reminder timestamp';
  end if;
  if not eba_private.task_deadline_recipient_eligible('department_plan','c0000000-0000-4000-8000-000000000001',1,'a0000000-0000-4000-8000-000000000001','2099-01-10') then
    raise exception 'FAIL: current Employee department assignment rejected';
  end if;
  if not eba_private.task_deadline_recipient_eligible('department_plan','c0000000-0000-4000-8000-000000000002',1,'a0000000-0000-4000-8000-000000000004','2099-01-10') then
    raise exception 'FAIL: current HOD department assignment rejected';
  end if;
  if exists(select 1 from public.task_deadline_reminders where task_id in('c0000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-000000000004')) then
    raise exception 'FAIL: task reminders crossed a current department boundary';
  end if;
  raise notice 'PASS: scheduling and Employee/HOD department eligibility';

  select count(*) into total from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001';
  update public.department_plan_items set due_date=due_date where id='c0000000-0000-4000-8000-000000000001';
  if (select count(*) from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001')<>total then
    raise exception 'FAIL: repeated scheduling duplicated a reminder';
  end if;

  update public.department_plan_items set status='completed' where id='c0000000-0000-4000-8000-000000000005';
  if not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000005'
      and status='cancelled' and scheduled_for is not null) then
    raise exception 'FAIL: completion did not cancel while preserving scheduled_for';
  end if;

  update public.department_plan_items set due_date='2099-01-11' where id='c0000000-0000-4000-8000-000000000006';
  if not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000006'
      and due_date='2099-01-10' and status='cancelled' and scheduled_for is not null)
     or not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000006'
      and due_date='2099-01-11' and status='scheduled') then
    raise exception 'FAIL: reschedule did not invalidate and replace the reminder';
  end if;

  update public.department_plan_items set assignee_user_id='a0000000-0000-4000-8000-000000000002'
    where id='c0000000-0000-4000-8000-000000000007';
  if not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000007'
      and recipient_id='a0000000-0000-4000-8000-000000000001' and status='cancelled' and scheduled_for is not null)
     or not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000007'
      and recipient_id='a0000000-0000-4000-8000-000000000002' and status='scheduled') then
    raise exception 'FAIL: reassignment did not invalidate the previous recipient and schedule the current recipient';
  end if;
  raise notice 'PASS: completion, rescheduling, reassignment and retry deduplication';
end $$;

-- The cron/worker calls the RPC under service_role. Simulated p_now keeps the
-- integration deterministic without waiting for the 2099 test deadline.
delete from public.staff_department_assignments where user_id='a0000000-0000-4000-8000-000000000006' and department='development';
set local role service_role;
do $$ begin
  if auth.uid() is not null then raise exception 'FAIL: service-role worker unexpectedly has an authenticated recipient identity'; end if;
  raise notice 'PASS: service-role worker has no auth.uid recipient context';
end $$;
select public.deliver_task_deadline_reminders(
  ((date '2099-01-10' - 1) + time '09:00') at time zone 'Africa/Lagos' + interval '1 minute',100
);
select public.deliver_task_deadline_reminders(
  ((date '2099-01-10' - 1) + time '09:00') at time zone 'Africa/Lagos' + interval '1 minute',100
);
reset role;

do $$
begin
  if (select count(*) from public.hub_notifications where task_reminder_id in
      (select id from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001'))<>1 then
    raise exception 'FAIL: successful delivery or retry inserted an incorrect number of notifications';
  end if;
  if not exists(select 1 from public.hub_notifications n join public.task_deadline_reminders r on r.id=n.task_reminder_id
      where r.task_id='c0000000-0000-4000-8000-000000000002' and n.recipient_id='a0000000-0000-4000-8000-000000000004') then
    raise exception 'FAIL: eligible same-department HOD did not receive the reminder';
  end if;
  if exists(select 1 from public.hub_notifications n join public.task_deadline_reminders r on r.id=n.task_reminder_id
      where r.task_id in('c0000000-0000-4000-8000-000000000005','c0000000-0000-4000-8000-000000000006')
        and r.status='cancelled') then
    raise exception 'FAIL: completed or old rescheduled reminder delivered';
  end if;
  if not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001'
      and status='sent' and scheduled_for is not null) then
    raise exception 'FAIL: delivery did not preserve scheduled_for';
  end if;
  if not exists(select 1 from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000008'
      and status='cancelled' and scheduled_for is not null)
     or exists(select 1 from public.hub_notifications n join public.task_deadline_reminders r on r.id=n.task_reminder_id
      where r.task_id='c0000000-0000-4000-8000-000000000008') then
    raise exception 'FAIL: delivery did not deny a recipient removed from the plan department';
  end if;
  raise notice 'PASS: service_role delivery, sent timestamp preservation and retry idempotency';
end $$;

-- Removing the current department assignment denies a previously delivered
-- plan reminder even though its immutable delivery record remains.
delete from public.staff_department_assignments where user_id='a0000000-0000-4000-8000-000000000001' and department='development';
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare reminder_id bigint; visible boolean;
begin
  select id into reminder_id from public.task_deadline_reminders where task_id='c0000000-0000-4000-8000-000000000001' and status='sent';
  visible:=eba_private.task_deadline_reminder_visible(reminder_id);
  if visible or exists(select 1 from public.task_deadline_reminders where id=reminder_id) then
    raise exception 'FAIL: Employee retained reminder visibility after department removal';
  end if;
  raise notice 'PASS: department removal revokes reminder visibility';
end $$;
reset role;

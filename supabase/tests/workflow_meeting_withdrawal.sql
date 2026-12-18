-- Behavioral PostgreSQL regression for 20261218000300. Run only in a disposable
-- local Supabase database after the migration; all fixtures are rolled back.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('f3000000-0000-4000-8000-000000000001','authenticated','authenticated','withdrawal-organizer@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('f3000000-0000-4000-8000-000000000002','authenticated','authenticated','withdrawal-attendee@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('f3000000-0000-4000-8000-000000000001','admin','active'),
 ('f3000000-0000-4000-8000-000000000002','staff','active');

insert into public.calendar_series(id,organizer_id,frequency)
values ('f3100000-0000-4000-8000-000000000001','f3000000-0000-4000-8000-000000000001','once');
insert into public.calendar_occurrences(
  id,series_id,organizer_id,ordinal,original_starts_at,title,agenda,starts_at,ends_at,
  frequency,attendee_ids,source,invitation_mode
) values (
  'f3100000-0000-4000-8000-000000000002','f3100000-0000-4000-8000-000000000001',
  'f3000000-0000-4000-8000-000000000001',0,statement_timestamp()+interval '2 days',
  'PRIVATE TEST MEETING TITLE','PRIVATE TEST AGENDA',statement_timestamp()+interval '2 days',
  statement_timestamp()+interval '2 days 1 hour','once',
  array['f3000000-0000-4000-8000-000000000002'::uuid],null,'explicit'
);

-- Removing the attendee should emit one content-free withdrawal to the prior
-- attendee, with a Calendar landing target. The actor must never be a recipient.
update public.calendar_occurrences
set attendee_ids='{}'::uuid[],version=version+1
where id='f3100000-0000-4000-8000-000000000002';

do $$ declare event_count integer; inbox_count integer; event_row public.workflow_notification_events; begin
  select count(*) into event_count from public.workflow_notification_events
    where event_type='meeting_withdrawn' and record_id='f3100000-0000-4000-8000-000000000002'
      and actor_id='f3000000-0000-4000-8000-000000000001'
      and recipient_id='f3000000-0000-4000-8000-000000000002';
  if event_count<>1 then raise exception 'FAIL: attendee removal must create exactly one withdrawal event'; end if;

  select count(*) into inbox_count from public.hub_notifications n
    join public.workflow_notification_events e on e.id=n.workflow_event_id
    where e.event_type='meeting_withdrawn' and e.record_id='f3100000-0000-4000-8000-000000000002'
      and n.recipient_id='f3000000-0000-4000-8000-000000000002';
  if inbox_count<>1 then raise exception 'FAIL: attendee removal must create exactly one inbox notification'; end if;

  if exists(select 1 from public.workflow_notification_events
    where event_type='meeting_withdrawn' and record_id='f3100000-0000-4000-8000-000000000002'
      and recipient_id='f3000000-0000-4000-8000-000000000001')
    or exists(select 1 from public.hub_notifications n join public.workflow_notification_events e on e.id=n.workflow_event_id
      where e.event_type='meeting_withdrawn' and e.record_id='f3100000-0000-4000-8000-000000000002'
        and n.recipient_id='f3000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: organizer received a self-notification for withdrawal';
  end if;

  select * into event_row from public.workflow_notification_events
    where event_type='meeting_withdrawn' and record_id='f3100000-0000-4000-8000-000000000002'
      and recipient_id='f3000000-0000-4000-8000-000000000002';
  if event_row.target_path<>'/dashboard/calendar' then raise exception 'FAIL: withdrawal target must be the Calendar landing page'; end if;
  if to_jsonb(event_row) ?| array['title','agenda','starts_at','ends_at','join_url'] then
    raise exception 'FAIL: withdrawal event exposes meeting details';
  end if;
  if exists(select 1 from public.hub_notifications n join public.workflow_notification_events e on e.id=n.workflow_event_id
    where e.id=event_row.id and (to_jsonb(n) ?| array['title','agenda','starts_at','ends_at','join_url'])) then
    raise exception 'FAIL: withdrawal inbox notification exposes meeting details';
  end if;
  raise notice 'PASS: one content-free withdrawal event and inbox notification; no actor self-alert';
end $$;
rollback;

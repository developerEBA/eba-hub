-- PostgreSQL integration regression. Run only in a disposable database where
-- 20261217001800_web_push_outbox.sql is installed, then ROLLBACK.
-- Scenario: missing game_room_id in a notification JSON row.
-- Scenarios: HOD approval scope, unauthorized/stale calendar alerts,
-- account/subscription changes, expired leases, and stale finalization.
-- These fixtures are intentionally local and never target hosted data.
begin;

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('d1000000-0000-4000-8000-000000000001','authenticated','authenticated','wp-admin@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('d1000000-0000-4000-8000-000000000002','authenticated','authenticated','wp-hod@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('d1000000-0000-4000-8000-000000000003','authenticated','authenticated','wp-employee@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('d1000000-0000-4000-8000-000000000004','authenticated','authenticated','wp-colleague@enibrand.com','',now(),now(),now(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('d1000000-0000-4000-8000-000000000001','admin','active'),
 ('d1000000-0000-4000-8000-000000000002','hod','active'),
 ('d1000000-0000-4000-8000-000000000003','staff','active'),
 ('d1000000-0000-4000-8000-000000000004','staff','active');
insert into public.staff_department_assignments(user_id,department) values
 ('d1000000-0000-4000-8000-000000000002','development'),
 ('d1000000-0000-4000-8000-000000000003','development'),
 ('d1000000-0000-4000-8000-000000000004','graphics');
insert into public.web_push_subscriptions(id,user_id,endpoint,p256dh,auth_key)
values ('d4000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003',
 'https://fcm.googleapis.com/send/regression','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
insert into public.connect_profiles(user_id,display_name) values
 ('d1000000-0000-4000-8000-000000000001','Push Test Admin'),
 ('d1000000-0000-4000-8000-000000000003','Push Test Employee');

do $$ declare v_unread_id bigint; v_read_id bigint; v_notification_id bigint; v_payload jsonb; begin
  insert into public.connect_messages(conversation_id,sender_id,body,kind)
    values ('00000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','Unread regression message','text')
    returning id into v_unread_id;
  select n.id into v_notification_id from public.hub_notifications n
    where n.recipient_id='d1000000-0000-4000-8000-000000000003' and n.message_id=v_unread_id;
  if v_notification_id is null then raise exception 'FAIL: Connect message trigger did not create unread recipient notification'; end if;
  select to_jsonb(n) into v_payload from public.hub_notifications n where n.id=v_notification_id;
  if not eba_private.web_push_recipient_is_current(v_payload,'d1000000-0000-4000-8000-000000000003',false) then
    raise exception 'FAIL: unread message did not pass message eligibility';
  end if;

  insert into public.connect_messages(conversation_id,sender_id,body,kind)
    values ('00000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','Read regression message','text')
    returning id into v_read_id;
  select n.id into v_notification_id from public.hub_notifications n
    where n.recipient_id='d1000000-0000-4000-8000-000000000003' and n.message_id=v_read_id;
  if v_notification_id is null then raise exception 'FAIL: Connect message trigger did not create recipient notification'; end if;
  insert into public.connect_message_reads(user_id,message_id)
    values ('d1000000-0000-4000-8000-000000000003',v_read_id);
  select to_jsonb(n) into v_payload from public.hub_notifications n where n.id=v_notification_id;
  if eba_private.web_push_recipient_is_current(v_payload,'d1000000-0000-4000-8000-000000000003',false) then
    raise exception 'FAIL: read message passed notification eligibility';
  end if;
  if not eba_private.web_push_recipient_is_current(v_payload,'d1000000-0000-4000-8000-000000000003',true) then
    raise exception 'FAIL: read message could not produce a badge update';
  end if;
  raise notice 'PASS: actual message branch for unread, read, and badge messages';
end $$;

insert into public.approval_requests(id,title,request_type,department,requester_name,message,requester_id)
values ('d2000000-0000-4000-8000-000000000001','HOD own request','website','development','HOD','test','d1000000-0000-4000-8000-000000000002'),
       ('d2000000-0000-4000-8000-000000000002','Colleague request','website','development','Colleague','test','d1000000-0000-4000-8000-000000000003');
insert into public.hub_notifications(recipient_id,approval_id) values
 ('d1000000-0000-4000-8000-000000000002','d2000000-0000-4000-8000-000000000001'),
 ('d1000000-0000-4000-8000-000000000002','d2000000-0000-4000-8000-000000000002'),
 ('d1000000-0000-4000-8000-000000000003','d2000000-0000-4000-8000-000000000002');

do $$ declare n jsonb; aid uuid; begin
  select to_jsonb(x)-'game_room_id',x.approval_id into n,aid from public.hub_notifications x
    where x.recipient_id='d1000000-0000-4000-8000-000000000002' and x.approval_id='d2000000-0000-4000-8000-000000000001';
  if not eba_private.web_push_recipient_is_current(n,'d1000000-0000-4000-8000-000000000002',false) then
    raise exception 'FAIL: approval alert without optional game_room_id was rejected';
  end if;
  if eba_private.web_push_recipient_is_current(jsonb_set(n,'{approval_id}',to_jsonb('d2000000-0000-4000-8000-000000000002'::text)),'d1000000-0000-4000-8000-000000000002',false) then
    raise exception 'FAIL: HOD received another requester’s alert';
  end if;
  if not eba_private.web_push_recipient_is_current((select to_jsonb(x) from public.hub_notifications x
      where x.recipient_id='d1000000-0000-4000-8000-000000000003' and x.approval_id=aid),
      'd1000000-0000-4000-8000-000000000003',false) then
    raise exception 'FAIL: Employee own request was not eligible';
  end if;
  raise notice 'PASS: optional game field and HOD own-request scope';
end $$;

insert into public.calendar_series(id,organizer_id,frequency)
values ('d3000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','once');
insert into public.calendar_occurrences(id,series_id,organizer_id,ordinal,original_starts_at,title,starts_at,ends_at,frequency,attendee_ids,provider,provider_calendar_id,provider_event_id)
values ('d3000000-0000-4000-8000-000000000002','d3000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001',0,now()+interval '1 day','Private imported event',now()+interval '1 day',now()+interval '1 day 2 hours','once',array['d1000000-0000-4000-8000-000000000003'::uuid],'google','private','private-event');
insert into public.hub_notifications(recipient_id,calendar_occurrence_id,calendar_revision,calendar_lead_minutes)
values ('d1000000-0000-4000-8000-000000000003','d3000000-0000-4000-8000-000000000002',1,10);
do $$ declare n jsonb; begin
  select to_jsonb(x) into n from public.hub_notifications x where x.calendar_occurrence_id='d3000000-0000-4000-8000-000000000002';
  if not eba_private.web_push_recipient_is_current(n,'d1000000-0000-4000-8000-000000000003',false) then raise exception 'FAIL: invited Employee denied current calendar alert'; end if;
  if eba_private.web_push_recipient_is_current(n,'d1000000-0000-4000-8000-000000000002',false) then raise exception 'FAIL: HOD without invitation received private imported alert'; end if;
  if eba_private.web_push_recipient_is_current(jsonb_set(n,'{calendar_revision}','2'::jsonb),'d1000000-0000-4000-8000-000000000003',false) then raise exception 'FAIL: stale calendar revision remained eligible'; end if;
  raise notice 'PASS: current attendee eligibility, private import isolation, and stale calendar revision';
end $$;

-- Account state and subscription ownership are checked again when a worker
-- finalizes, as well as when its batch is claimed.
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ declare old_token uuid; new_token uuid; oid bigint; second_oid bigint; ok boolean; begin
  select outbox_id,claim_token into oid,old_token from public.web_push_claim_outbox(1) limit 1;
  if oid is null then raise exception 'FAIL: eligible notification was not claimed'; end if;
  update public.web_push_outbox set locked_until=now()-interval '1 second' where id=oid;
  select claim_token into new_token from public.web_push_claim_outbox(1) where outbox_id=oid;
  if new_token is null or new_token=old_token then raise exception 'FAIL: expired lease was not reclaimed with a new token'; end if;
  ok:=public.web_push_finish_outbox(oid,old_token,'sent',null);
  if ok then raise exception 'FAIL: stale worker finalized a reclaimed lease'; end if;
  ok:=public.web_push_finish_outbox(oid,new_token,'sent',null);
  if not ok then raise exception 'FAIL: current lease could not finalize'; end if;
  select outbox_id,claim_token into second_oid,new_token from public.web_push_claim_outbox(1) limit 1;
  if second_oid is not null then
    update public.staff_memberships set status='inactive' where user_id='d1000000-0000-4000-8000-000000000003';
    ok:=public.web_push_finish_outbox(second_oid,new_token,'sent',null);
    if ok then raise exception 'FAIL: account deactivation during a lease still finalized delivery'; end if;
    update public.staff_memberships set status='active' where user_id='d1000000-0000-4000-8000-000000000003';
  end if;
  raise notice 'PASS: expired lease reclaim and stale finalization rejection';
end $$;
reset role;

-- Deactivation after a claim makes finalization fail closed. Subscription
-- deletion cascades queued attempts, preventing a previous device receiving later alerts.
update public.staff_memberships set status='inactive' where user_id='d1000000-0000-4000-8000-000000000003';
do $$ begin
  if eba_private.web_push_recipient_is_current((select to_jsonb(n) from public.hub_notifications n
      where n.recipient_id='d1000000-0000-4000-8000-000000000003' and n.calendar_occurrence_id is not null),
      'd1000000-0000-4000-8000-000000000003',false) then raise exception 'FAIL: deactivated account retained push eligibility'; end if;
  delete from public.web_push_subscriptions where user_id='d1000000-0000-4000-8000-000000000003';
  if exists(select 1 from public.web_push_outbox where recipient_id='d1000000-0000-4000-8000-000000000003') then raise exception 'FAIL: removed account subscription retained queued delivery'; end if;
  raise notice 'PASS: account deactivation and subscription removal';
end $$;

rollback;

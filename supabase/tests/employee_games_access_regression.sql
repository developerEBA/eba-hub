-- PostgreSQL regression for 20261217000700_employee_games_access.sql.
-- Run only in a disposable database after the migration; this file rolls back.
begin;

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('e7000000-0000-4000-8000-000000000001','authenticated','authenticated','game-default-host@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e7000000-0000-4000-8000-000000000002','authenticated','authenticated','game-default-invitee@enibrand.com','',now(),now(),now(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('e7000000-0000-4000-8000-000000000001','admin','active'),
 ('e7000000-0000-4000-8000-000000000002','staff','active');

-- Invite insertion fires the real notification trigger. is_mention is omitted,
-- so its installed column default is exercised rather than simulated.
insert into public.game_rooms(id,game,host_id,capacity)
values ('e7100000-0000-4000-8000-000000000001','tic-tac-toe','e7000000-0000-4000-8000-000000000001',2);
insert into public.game_invites(room_id,user_id,invited_by,status,expires_at)
values ('e7100000-0000-4000-8000-000000000001','e7000000-0000-4000-8000-000000000002',
 'e7000000-0000-4000-8000-000000000001','pending',statement_timestamp()+interval '1 day');

do $$ declare v_notification_id bigint; v_default text; v_rejected boolean:=false; begin
  select c.column_default into v_default from information_schema.columns c
    where c.table_schema='public' and c.table_name='hub_notifications' and c.column_name='is_mention';
  if v_default is distinct from 'false' then
    raise exception 'FAIL: expected installed is_mention default false, got %',v_default;
  end if;
  select n.id into v_notification_id from public.hub_notifications n
    where n.recipient_id='e7000000-0000-4000-8000-000000000002'
      and n.game_room_id='e7100000-0000-4000-8000-000000000001';
  if v_notification_id is null or (select n.is_mention from public.hub_notifications n where n.id=v_notification_id) is distinct from false then
    raise exception 'FAIL: game alert did not use actual false notification default';
  end if;

  -- Current Hub installs this column NOT NULL. Temporarily relaxing that in
  -- this rolled-back test proves the game-specific check also accepts null.
  alter table public.hub_notifications alter column is_mention drop not null;
  update public.hub_notifications n set is_mention=null where n.id=v_notification_id;
  if (select n.is_mention from public.hub_notifications n where n.id=v_notification_id) is not null then
    raise exception 'FAIL: null mention value was not preserved';
  end if;
  begin
    update public.hub_notifications n set is_mention=true where n.id=v_notification_id;
  exception when check_violation then
    v_rejected:=true;
  end;
  if not v_rejected then raise exception 'FAIL: true mention value was accepted on a game alert'; end if;
  raise notice 'PASS: actual game notification default, null acceptance, and true rejection';
end $$;

set local role service_role;
do $$ declare v_message text; v_rejected boolean:=false; begin
  begin
    perform public.games_commit(
      'e7000000-0000-4000-8000-000000000001',
      'e7100000-0000-4000-8000-000000000001',
      'e7200000-0000-4000-8000-000000000001',
      null,'{}'::jsonb,'active',1,'{}'::jsonb);
  exception when invalid_parameter_value then
    get stacked diagnostics v_message=message_text;
    v_rejected:=v_message='p_version cannot be null';
  end;
  if not v_rejected then raise exception 'FAIL: eight-argument games_commit did not reject null p_version explicitly'; end if;
  raise notice 'PASS: null p_version rejected before room-version comparison';
end $$;
reset role;

rollback;

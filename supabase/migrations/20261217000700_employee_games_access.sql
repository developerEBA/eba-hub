begin;

do $$ begin
  if to_regclass('public.game_rooms') is null or to_regclass('public.game_players') is null
    or to_regclass('public.game_invites') is null or to_regclass('public.game_states') is null
    or to_regclass('public.game_requests') is null or to_regclass('public.game_results') is null
    or to_regclass('public.game_nights') is null or to_regclass('public.hub_notifications') is null
    or to_regclass('public.staff_memberships') is null or to_regclass('public.connect_profiles') is null
    or to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') is null
    or to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null
    or to_regprocedure('public.games_access()') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name in('recipient_id','created_at') group by table_schema,table_name having count(*)=2)
    or exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='is_mention'
      and ((column_default is not null and lower(trim(column_default)) not in ('false','false::boolean','(false)','(false)::boolean'))
        or (column_default is null and is_nullable='NO')))
    or not exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='game_invites' and column_name in ('room_id','user_id') group by table_schema,table_name having count(*)=2) then
    raise exception 'Employee Games prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

-- Extend the existing shared Games authorization helper to all currently eligible Hub roles.
-- This is game-specific access only; department-message policies are not changed.
create or replace function public.games_access()
returns boolean language sql stable security invoker set search_path=''
as $$
  select eba_private.connect_is_active((select auth.uid()))
    and exists(select 1 from public.staff_memberships m where m.user_id=(select auth.uid())
      and m.status='active' and m.role in('ceo','admin','hod','staff')
      and (m.role<>'hod' or eba_private.hod_dashboard_member(m.user_id)));
$$;
revoke all on function public.games_access() from public,anon;
grant execute on function public.games_access() to authenticated;

-- Install the invitation notification payload before the invitation trigger can run.
alter table public.hub_notifications add column if not exists game_room_id uuid;
do $$ declare room_att smallint; recipient_att smallint;
begin
  select attnum into room_att from pg_attribute where attrelid='public.hub_notifications'::regclass and attname='game_room_id' and not attisdropped;
  select attnum into recipient_att from pg_attribute where attrelid='public.hub_notifications'::regclass and attname='recipient_id' and not attisdropped;
  if not exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass and contype='f' and confrelid='public.game_rooms'::regclass and conkey=array[room_att]) then
    alter table public.hub_notifications add constraint hub_game_room_notification_fk foreign key(game_room_id) references public.game_rooms(id) on delete cascade;
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass and contype='f' and confrelid='public.game_invites'::regclass and conkey=array[room_att,recipient_att]) then
    alter table public.hub_notifications add constraint hub_game_invitation_recipient_fk foreign key(game_room_id,recipient_id) references public.game_invites(room_id,user_id) on delete cascade;
  end if;
end $$;
create unique index if not exists hub_game_invitation_once on public.hub_notifications(recipient_id,game_room_id) where game_room_id is not null;

do $$ declare old_check text;
begin
  select pg_get_expr(conbin,conrelid) into old_check from pg_constraint
    where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check';
  if old_check is null then raise exception 'Notification payload check is missing; run the combined Games preflight'; end if;
  if position('game_room_id' in old_check)=0 then
    alter table public.hub_notifications drop constraint hub_notifications_check;
    execute format($constraint$alter table public.hub_notifications add constraint hub_notifications_check check(
      (game_room_id is null and (%s)) or
      (game_room_id is not null
        and coalesce(to_jsonb(hub_notifications)->>'approval_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'message_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'conversation_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'client_message_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_occurrence_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_revision','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_lead_minutes','')=''
        and coalesce(to_jsonb(hub_notifications)->>'task_reminder_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'workflow_event_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'employee_task_completion_event_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'department_task_completion_event_id','')=''
      ))$constraint$,old_check);
  end if;
end $$;
-- The installed is_mention column has DEFAULT false. Game alert inserts omit
-- that field, so false must be accepted; absent/null are safe too, but true is
-- a Connect mention and cannot be combined with a game invitation alert.
alter table public.hub_notifications drop constraint if exists hub_game_notification_mention_check;
alter table public.hub_notifications add constraint hub_game_notification_mention_check check(
  game_room_id is null or coalesce(to_jsonb(hub_notifications)->>'is_mention','false')='false'
);
grant insert(recipient_id,game_room_id,created_at),select(game_room_id) on public.hub_notifications to service_role;
grant select(game_room_id) on public.hub_notifications to authenticated;

do $$ begin
  execute 'drop policy if exists "Game alerts require current invitation" on public.hub_notifications';
  execute $policy$create policy "Game alerts require current invitation" on public.hub_notifications as restrictive for all to authenticated
    using(game_room_id is null or exists(select 1 from public.game_invites i where i.room_id=game_room_id and i.user_id=(select auth.uid())))
    with check(game_room_id is null or exists(select 1 from public.game_invites i where i.room_id=game_room_id and i.user_id=(select auth.uid())))$policy$;
end $$;

create table if not exists public.game_request_bindings (
  actor_id uuid not null,
  request_id uuid not null,
  action text not null,
  payload jsonb not null,
  room_id uuid references public.game_rooms(id) on delete cascade,
  created_at timestamptz not null default statement_timestamp(),
  primary key(actor_id,request_id),
  foreign key(actor_id,request_id) references public.game_requests(actor_id,request_id) on delete cascade
);
alter table public.game_request_bindings enable row level security;
revoke all on public.game_request_bindings from public,anon,authenticated;
grant all on public.game_request_bindings to service_role;

-- Keep all role eligibility and idempotency checks server-side. HOD game invites
-- are company-wide; no department-message authorization is touched here.
create or replace function public.games_lobby_command(p_actor uuid,p_room uuid,p_request uuid,p_command text,p_payload jsonb default '{}')
returns uuid language plpgsql security invoker set search_path=''
as $$
declare r public.game_rooms; v_role text; v_player_display_name text; v_seat integer; v_id uuid; v_target uuid; v_capacity integer; v_player record;
  v_bound_action text; v_bound_payload jsonb; v_bound_room uuid; v_request_payload jsonb;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  if p_actor is null or p_request is null or p_command is null or p_command not in('create','join','invite','leave') then raise exception 'Valid actor, request ID and lobby action required'; end if;
  if p_payload is not null and jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid lobby payload'; end if;
  select m.role into v_role from public.staff_memberships m where m.user_id=p_actor and m.status='active'
    and m.role in('ceo','admin','hod','staff') and eba_private.connect_is_active(p_actor)
    and (m.role<>'hod' or eba_private.hod_dashboard_member(p_actor));
  if v_role is null then raise exception 'Active verified Hub membership required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
  v_request_payload:=jsonb_build_object('room',p_room,'payload',coalesce(p_payload,'{}'::jsonb));
  select g.room_id into v_id from public.game_requests g where g.actor_id=p_actor and g.request_id=p_request;
  if found then
    select b.action,b.payload,b.room_id into v_bound_action,v_bound_payload,v_bound_room from public.game_request_bindings b where b.actor_id=p_actor and b.request_id=p_request;
    if not found or v_bound_action is distinct from p_command or v_bound_payload is distinct from v_request_payload or v_bound_room is distinct from v_id then
      raise exception 'Request ID already used for a different action or payload';
    end if;
    return v_id;
  end if;
  select nullif(left(cp.display_name,100),'') into v_player_display_name from public.connect_profiles cp where cp.user_id=p_actor;
  v_player_display_name:=coalesce(v_player_display_name,upper(v_role)||' · '||left(p_actor::text,6));
  if p_command='create' then
    if p_room is not null then raise exception 'Room must be empty when creating a game'; end if;
    if (select count(*) from public.game_rooms where host_id=p_actor and status<>'finished')>=20 then raise exception 'Finish or leave an existing room first'; end if;
    if p_payload->>'game' not in('ludo','chess','checkers','tic-tac-toe','trivia') then raise exception 'Unknown game'; end if;
    v_capacity:=(p_payload->>'capacity')::integer;
    if (p_payload->>'game' in('ludo','trivia') and v_capacity not between 2 and 4)
      or (p_payload->>'game' not in('ludo','trivia') and v_capacity<>2) then raise exception 'Unsupported player count for this game'; end if;
    if coalesce(p_payload->>'visibility','open') not in('open','invite') then raise exception 'Invalid room visibility'; end if;
    if p_payload->>'session' is not null and not exists(select 1 from public.game_nights where id=(p_payload->>'session')::uuid and status='scheduled' and p_payload->>'game'=any(games)) then raise exception 'Session unavailable'; end if;
    insert into public.game_rooms(game,host_id,capacity,visibility,session_id) values(p_payload->>'game',p_actor,v_capacity,coalesce(p_payload->>'visibility','open'),(p_payload->>'session')::uuid) returning * into r;
    insert into public.game_players(room_id,user_id,seat,display_name) values(r.id,p_actor,0,v_player_display_name);
  else
    if p_room is null then raise exception 'Room is required for this lobby action'; end if;
    select * into r from public.game_rooms where id=p_room for update;
    if not found then raise exception 'Room unavailable'; end if;
    if p_command='join' then
      if r.visibility='invite' and r.host_id<>p_actor and not exists(select 1 from public.game_invites i where i.room_id=r.id and i.user_id=p_actor
        and (i.status='accepted' or (i.status='pending' and i.expires_at>statement_timestamp()))) then raise exception 'Invitation required'; end if;
      if exists(select 1 from public.game_players where room_id=r.id and user_id=p_actor and left_at is null) then
        update public.game_players set last_seen=statement_timestamp() where room_id=r.id and user_id=p_actor;
      else
        if r.status<>'waiting' then raise exception 'Room already started or finished'; end if;
        select s into v_seat from generate_series(0,r.capacity-1) s where not exists(select 1 from public.game_players where room_id=r.id and seat=s and left_at is null) order by s limit 1;
        if v_seat is null then raise exception 'Room is full'; end if;
        insert into public.game_players(room_id,user_id,seat,display_name) values(r.id,p_actor,v_seat,v_player_display_name)
          on conflict(room_id,user_id) do update set seat=excluded.seat,display_name=excluded.display_name,last_seen=statement_timestamp(),left_at=null;
        update public.game_invites set status='accepted',responded_at=statement_timestamp() where room_id=r.id and user_id=p_actor and status='pending' and expires_at>statement_timestamp();
        update public.game_rooms set version=version+1,updated_at=statement_timestamp() where id=r.id;
      end if;
    elsif p_command='invite' then
      if r.host_id<>p_actor or r.status<>'waiting' then raise exception 'Only a waiting room host can invite'; end if;
      v_target:=(p_payload->>'user')::uuid;
      if v_target is null or v_target=p_actor or not exists(select 1 from public.staff_memberships m where m.user_id=v_target
        and m.status='active' and m.role in('ceo','admin','hod','staff') and eba_private.connect_is_active(v_target)
        and (m.role<>'hod' or eba_private.hod_dashboard_member(v_target))) then raise exception 'Eligible active Hub colleague required'; end if;
      insert into public.game_invites(room_id,user_id,invited_by,status,expires_at) values(r.id,v_target,p_actor,'pending',statement_timestamp()+interval '24 hours') on conflict(room_id,user_id) do nothing;
    elsif p_command='leave' then
      if not exists(select 1 from public.game_players where room_id=r.id and user_id=p_actor and left_at is null) then raise exception 'Participant required'; end if;
      update public.game_players set left_at=statement_timestamp() where room_id=r.id and user_id=p_actor;
      if r.status='active' then
        r.result:=jsonb_build_object('message',v_player_display_name||' left. Match ended without an award.');
        insert into public.game_results(room_id,round,result) values(r.id,r.round,r.result) on conflict do nothing;
        update public.game_rooms set status='finished',result=r.result,version=version+1,updated_at=statement_timestamp() where id=r.id;
      elsif r.status='waiting' then
        v_seat:=0;
        for v_player in select user_id from public.game_players where room_id=r.id and left_at is null order by seat loop
          update public.game_players set seat=v_seat where room_id=r.id and user_id=v_player.user_id; v_seat:=v_seat+1;
        end loop;
        select user_id into v_target from public.game_players where room_id=r.id and left_at is null order by seat limit 1;
        update public.game_rooms set host_id=coalesce(v_target,host_id),status=case when v_target is null then 'finished' else 'waiting' end,version=version+1,updated_at=statement_timestamp() where id=r.id;
      else update public.game_rooms set version=version+1,updated_at=statement_timestamp() where id=r.id;
      end if;
    end if;
  end if;
  insert into public.game_requests(actor_id,request_id,room_id) values(p_actor,p_request,r.id);
  insert into public.game_request_bindings(actor_id,request_id,action,payload,room_id) values(p_actor,p_request,p_command,v_request_payload,r.id);
  return r.id;
end $$;

create or replace function public.games_commit(p_actor uuid,p_room uuid,p_request uuid,p_version integer,p_state jsonb,p_status text,p_round integer,p_request_payload jsonb)
returns boolean language plpgsql security invoker set search_path=''
as $$
declare r public.game_rooms; v_action text; v_payload jsonb; v_bound_room uuid; v_request_payload jsonb;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  if p_version is null then raise exception using errcode='22023',message='p_version cannot be null'; end if;
  if p_actor is null or p_room is null or p_request is null or p_state is null or p_request_payload is null or jsonb_typeof(p_request_payload)<>'object' then raise exception 'Valid actor, room, request, payload and state required'; end if;
  if not exists(select 1 from public.staff_memberships m where m.user_id=p_actor and m.status='active' and m.role in('ceo','admin','hod','staff')
    and eba_private.connect_is_active(p_actor) and (m.role<>'hod' or eba_private.hod_dashboard_member(p_actor))) then raise exception 'Active Hub membership required'; end if;
  v_request_payload:=jsonb_build_object('room',p_room,'request',p_request_payload,
    'result',jsonb_build_object('version',p_version,'state',p_state,'status',p_status,'round',p_round));
  select * into r from public.game_rooms where id=p_room for update;
  if not found or not exists(select 1 from public.game_players where room_id=p_room and user_id=p_actor and left_at is null) then raise exception 'Participant required'; end if;
  if exists(select 1 from public.game_requests where actor_id=p_actor and request_id=p_request) then
    select b.action,b.payload,b.room_id into v_action,v_payload,v_bound_room from public.game_request_bindings b where b.actor_id=p_actor and b.request_id=p_request;
    if not found or v_action<>'commit' or v_payload is distinct from v_request_payload or v_bound_room is distinct from p_room then raise exception 'Request ID already used for a different action or payload'; end if;
    return true;
  end if;
  if r.version<>p_version then return false; end if;
  if p_status is null or p_status not in('active','finished') or p_round not between r.round and r.round+1 then raise exception 'Invalid transition'; end if;
  insert into public.game_requests(actor_id,request_id,room_id) values(p_actor,p_request,p_room);
  insert into public.game_request_bindings(actor_id,request_id,action,payload,room_id) values(p_actor,p_request,'commit',v_request_payload,p_room);
  insert into public.game_states(room_id,state) values(p_room,p_state) on conflict(room_id) do update set state=excluded.state;
  update public.game_rooms set status=p_status,round=p_round,result=case when p_status='finished' then coalesce(p_state->'result',result) else null end,version=version+1,updated_at=statement_timestamp() where id=p_room;
  if p_status='finished' then insert into public.game_results(room_id,round,result) values(p_room,p_round,p_state->'result') on conflict do nothing; end if;
  return true;
end $$;

create or replace function public.games_commit(p_actor uuid,p_room uuid,p_request uuid,p_version integer,p_state jsonb,p_status text,p_round integer)
returns boolean language sql security invoker set search_path=''
as $$ select public.games_commit(p_actor,p_room,p_request,p_version,p_state,p_status,p_round,
  jsonb_build_object('version',p_version,'state',p_state,'status',p_status,'round',p_round)) $$;

create or replace function public.games_request_check(p_actor uuid,p_request uuid,p_room uuid,p_action text,p_payload jsonb)
returns boolean language plpgsql security invoker set search_path=''
as $$ declare v_room uuid; v_action text; v_payload jsonb; v_bound_room uuid;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  if p_actor is null or p_request is null or p_room is null or p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Valid request binding required'; end if;
  select g.room_id into v_room from public.game_requests g where g.actor_id=p_actor and g.request_id=p_request;
  if not found then return false; end if;
  select b.action,b.payload,b.room_id into v_action,v_payload,v_bound_room from public.game_request_bindings b where b.actor_id=p_actor and b.request_id=p_request;
  if not found or v_action is distinct from p_action or v_payload->'room' is distinct from to_jsonb(p_room) or v_payload->'request' is distinct from p_payload or v_bound_room is distinct from v_room or v_room is distinct from p_room then raise exception 'Request ID already used for a different action or payload'; end if;
  return true;
end $$;
revoke all on function public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb),public.games_request_check(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb),public.games_request_check(uuid,uuid,uuid,text,jsonb) to service_role;

-- Game invitations must not depend on the still-pending Calendar migration.
create or replace function public.notify_game_invitation()
returns trigger language plpgsql security invoker set search_path=''
as $$ begin
  if eba_private.connect_is_active(new.user_id)
    and exists(select 1 from public.game_rooms where id=new.room_id and status='waiting') then
    insert into public.hub_notifications(recipient_id,game_room_id) values(new.user_id,new.room_id)
      on conflict(recipient_id,game_room_id) where game_room_id is not null do nothing;
  end if;
  return new;
end $$;
revoke all on function public.notify_game_invitation() from public,anon,authenticated;
grant execute on function public.notify_game_invitation() to service_role;
do $$ begin
  if not exists(select 1 from pg_trigger where tgrelid='public.game_invites'::regclass and not tgisinternal and tgname='game_invitation_notification') then
    execute 'create trigger game_invitation_notification after insert on public.game_invites for each row execute function public.notify_game_invitation()';
  end if;
end $$;

notify pgrst,'reload schema';
commit;

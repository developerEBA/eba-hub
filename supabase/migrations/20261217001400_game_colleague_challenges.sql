begin;

do $$ begin
  if to_regclass('public.game_rooms') is null or to_regclass('public.game_players') is null
    or to_regclass('public.game_invites') is null or to_regclass('public.game_requests') is null
    or to_regclass('public.game_request_bindings') is null or to_regclass('public.hub_notifications') is null
    or to_regclass('public.staff_memberships') is null or to_regclass('public.connect_profiles') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') is null
    or to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') is null
    or to_regprocedure('public.notify_game_invitation()') is null
    or not exists(select 1 from pg_trigger t where t.tgrelid='public.game_invites'::regclass and not t.tgisinternal and t.tgname='game_invitation_notification')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='game_room_id') then
    raise exception 'Games challenge prerequisites are missing; run the combined Games preflight first';
  end if;
end $$;

alter table public.game_invites add column if not exists invited_by uuid references auth.users(id);
alter table public.game_invites add column if not exists status text not null default 'pending' check(status in('pending','accepted','declined','expired'));
alter table public.game_invites add column if not exists expires_at timestamptz;
alter table public.game_invites add column if not exists responded_at timestamptz;
update public.game_invites i set invited_by=r.host_id from public.game_rooms r where r.id=i.room_id and i.invited_by is null;
update public.game_invites i set expires_at=coalesce(r.created_at,statement_timestamp())+interval '24 hours' from public.game_rooms r where r.id=i.room_id and i.expires_at is null;
alter table public.game_invites alter column invited_by set not null;
alter table public.game_invites alter column expires_at set not null;
create index if not exists game_invites_sender on public.game_invites(invited_by,expires_at desc);

create table public.game_challenge_requests(
  actor_id uuid not null,
  request_id uuid not null,
  action text not null check(action in('challenge_create','challenge_respond')),
  payload jsonb not null,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  result text not null,
  created_at timestamptz not null default statement_timestamp(),
  primary key(actor_id,request_id),
  foreign key(actor_id,request_id) references public.game_requests(actor_id,request_id) on delete cascade
);
alter table public.game_challenge_requests enable row level security;
revoke all on public.game_challenge_requests from public,anon,authenticated;
grant all on public.game_challenge_requests to service_role;

drop policy if exists "Host and recipient read own game invitations" on public.game_invites;
create policy "Host and recipient read own game invitations" on public.game_invites for select to authenticated
  using(public.games_access() and (user_id=(select auth.uid()) or invited_by=(select auth.uid())));
drop policy if exists "Hub can discover open or invited rooms" on public.game_rooms;
create policy "Hub can discover open or invited rooms" on public.game_rooms for select to authenticated using(
  public.games_access() and (visibility='open' or host_id=(select auth.uid()) or exists(select 1 from public.game_invites i where i.room_id=id and i.user_id=(select auth.uid()) and (i.status='accepted' or (i.status='pending' and i.expires_at>statement_timestamp()))))
);

create or replace function public.games_challenge_create(p_actor uuid,p_request uuid,p_game text,p_target uuid)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_room uuid; v_role text; v_payload jsonb; v_old_action text; v_old_payload jsonb; v_old_room uuid;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  if p_actor is null or p_request is null or p_target is null or p_actor=p_target then raise exception 'Actor, non-null request ID and distinct target required'; end if;
  if p_game is null or p_game not in('ludo','chess','checkers','tic-tac-toe','trivia') then raise exception 'Unsupported multiplayer game'; end if;
  if not eba_private.connect_is_active(p_actor) then raise exception 'Active verified Hub participant required'; end if;
  select m.role into v_role from public.staff_memberships m where m.user_id=p_actor and m.status='active' and m.role in('ceo','admin','hod','staff')
    and (m.role<>'hod' or eba_private.hod_dashboard_member(p_actor));
  if v_role is null then raise exception 'Active Hub membership required'; end if;
  if not eba_private.connect_is_active(p_target) or not exists(select 1 from public.staff_memberships target_membership where target_membership.user_id=p_target and target_membership.status='active' and target_membership.role in('ceo','admin','hod','staff') and (target_membership.role<>'hod' or eba_private.hod_dashboard_member(p_target))) then raise exception 'Active verified Hub colleague required'; end if;
  v_payload:=jsonb_build_object('game',p_game,'targets',jsonb_build_array(p_target));
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
  select c.action,c.payload,c.room_id into v_old_action,v_old_payload,v_old_room from public.game_challenge_requests c where c.actor_id=p_actor and c.request_id=p_request;
  if found then
    if v_old_action<>'challenge_create' or v_old_payload is distinct from v_payload then raise exception 'Request ID already used for a different challenge payload'; end if;
    return v_old_room;
  end if;
  if exists(select 1 from public.game_requests where actor_id=p_actor and request_id=p_request) then raise exception 'Request ID already used by another game action'; end if;
  v_room:=public.games_lobby_command(p_actor,null,p_request,'create',jsonb_build_object('game',p_game,'capacity',2,'visibility','invite','session',null));
  insert into public.game_invites(room_id,user_id,invited_by,status,expires_at) values(v_room,p_target,p_actor,'pending',statement_timestamp()+interval '24 hours');
  insert into public.game_challenge_requests(actor_id,request_id,action,payload,room_id,result) values(p_actor,p_request,'challenge_create',v_payload,v_room,'sent');
  return v_room;
end $$;

create or replace function public.games_challenge_respond(p_actor uuid,p_request uuid,p_room uuid,p_decision text)
returns text language plpgsql security invoker set search_path=''
as $$
declare v_invite public.game_invites; v_room public.game_rooms; v_role text; v_payload jsonb; v_action text; v_old_payload jsonb; v_old_room uuid; v_result text; v_seat integer;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  if p_actor is null or p_request is null or p_room is null or p_decision is null or p_decision not in('accept','decline') then raise exception 'Actor, request ID, room and valid decision required'; end if;
  if not eba_private.connect_is_active(p_actor) then raise exception 'Active verified invited participant required'; end if;
  select m.role into v_role from public.staff_memberships m where m.user_id=p_actor and m.status='active' and m.role in('ceo','admin','hod','staff')
    and (m.role<>'hod' or eba_private.hod_dashboard_member(p_actor));
  if v_role is null then raise exception 'Active Hub membership required'; end if;
  v_payload:=jsonb_build_object('room',p_room,'decision',p_decision);
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
  select c.action,c.payload,c.room_id,c.result into v_action,v_old_payload,v_old_room,v_result from public.game_challenge_requests c where c.actor_id=p_actor and c.request_id=p_request;
  if found then
    if v_action<>'challenge_respond' or v_old_payload is distinct from v_payload then raise exception 'Request ID already used for a different response'; end if;
    return v_result;
  end if;
  if exists(select 1 from public.game_requests where actor_id=p_actor and request_id=p_request) then raise exception 'Request ID already used by another game action'; end if;
  select * into v_invite from public.game_invites i where i.room_id=p_room and i.user_id=p_actor for update;
  if not found then raise exception 'Challenge unavailable'; end if;
  select * into v_room from public.game_rooms r where r.id=p_room for update;
  if not found then raise exception 'Challenge unavailable'; end if;
  if v_invite.status='pending' and (v_invite.expires_at<=statement_timestamp() or v_room.status<>'waiting') then
    update public.game_invites set status='expired',responded_at=statement_timestamp() where room_id=p_room and user_id=p_actor;
    v_result:='expired';
  elsif v_invite.status<>'pending' then
    if v_invite.status='expired' then v_result:='expired';
    elsif (p_decision='accept' and v_invite.status='accepted') or (p_decision='decline' and v_invite.status='declined') then v_result:=v_invite.status;
    else raise exception 'Challenge has already been answered'; end if;
  elsif p_decision='decline' then
    update public.game_invites set status='declined',responded_at=statement_timestamp() where room_id=p_room and user_id=p_actor;
    v_result:='declined';
  else
    select s into v_seat from generate_series(0,v_room.capacity-1) s where not exists(select 1 from public.game_players p where p.room_id=p_room and p.seat=s and p.left_at is null) order by s limit 1;
    if v_seat is null then
      update public.game_invites set status='expired',responded_at=statement_timestamp() where room_id=p_room and user_id=p_actor;
      v_result:='full';
    else
      perform public.games_lobby_command(p_actor,p_room,p_request,'join','{}'::jsonb);
      v_result:='accepted';
    end if;
  end if;
  insert into public.game_requests(actor_id,request_id,room_id) values(p_actor,p_request,p_room) on conflict(actor_id,request_id) do nothing;
  insert into public.game_challenge_requests(actor_id,request_id,action,payload,room_id,result) values(p_actor,p_request,'challenge_respond',v_payload,p_room,v_result);
  return v_result;
end $$;

create or replace function public.games_my_challenges(p_actor uuid)
returns table(room_id uuid,game text,host_id uuid,user_id uuid,invited_by uuid,status text,expires_at timestamptz,host_name text,invitee_name text)
language plpgsql security invoker set search_path=''
as $$ begin
  if current_user<>'service_role' or p_actor is null or not eba_private.connect_is_active(p_actor) then raise insufficient_privilege; end if;
  update public.game_invites i set status='expired',responded_at=coalesce(i.responded_at,statement_timestamp()) from public.game_rooms r
    where r.id=i.room_id and (i.user_id=p_actor or i.invited_by=p_actor) and i.status='pending'
      and (i.expires_at<=statement_timestamp() or r.status<>'waiting' or (select count(*) from public.game_players p where p.room_id=r.id and p.left_at is null)>=r.capacity);
  return query select i.room_id,r.game,r.host_id,i.user_id,i.invited_by,i.status,i.expires_at,
    coalesce(nullif(host_profile.display_name,''),'Hub colleague'),coalesce(nullif(invitee_profile.display_name,''),'Hub colleague')
    from public.game_invites i join public.game_rooms r on r.id=i.room_id
    left join public.connect_profiles host_profile on host_profile.user_id=i.invited_by left join public.connect_profiles invitee_profile on invitee_profile.user_id=i.user_id
    where (i.user_id=p_actor or i.invited_by=p_actor) order by i.expires_at desc limit 50;
end $$;

revoke all on function public.games_challenge_create(uuid,uuid,text,uuid),
  public.games_challenge_respond(uuid,uuid,uuid,text),public.games_my_challenges(uuid) from public,anon,authenticated;
grant execute on function public.games_challenge_create(uuid,uuid,text,uuid),
  public.games_challenge_respond(uuid,uuid,uuid,text),public.games_my_challenges(uuid) to service_role;

notify pgrst,'reload schema';
commit;

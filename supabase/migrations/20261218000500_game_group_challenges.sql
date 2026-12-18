begin;

-- Hosted-baseline dependency order: 20261217000700 then 20261217001400, then this migration.
-- Ludo and Trivia support 2-4 seats in game_rooms and the server's initialized state;
-- Chess, Checkers and Tic-Tac-Toe remain two-player.
do $$ begin
  if to_regclass('public.game_rooms') is null or to_regclass('public.game_invites') is null
    or to_regclass('public.game_requests') is null or to_regclass('public.game_request_bindings') is null
    or to_regclass('public.game_challenge_requests') is null
    or to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') is null
    or to_regprocedure('public.games_challenge_create(uuid,uuid,text,uuid)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null then
    raise exception 'Group challenge prerequisites are missing; apply 00700 and 01400 first';
  end if;
end $$;

create or replace function public.games_challenge_create_group(p_actor uuid,p_request uuid,p_game text,p_targets uuid[])
returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_room uuid; v_role text; v_count integer; v_targets uuid[]; v_payload jsonb; v_old_action text; v_old_payload jsonb; v_old_room uuid;
begin
  if current_user<>'service_role' then raise exception 'Server only'; end if;
  v_count:=coalesce(cardinality(p_targets),0);
  if p_actor is null or p_request is null then raise exception 'Actor and non-null request ID required'; end if;
  if p_game is null or p_game not in('ludo','chess','checkers','tic-tac-toe','trivia') then raise exception 'Unsupported multiplayer game'; end if;
  if v_count<1 or v_count>3 or (select count(distinct x) from unnest(p_targets) x)<>v_count or array_position(p_targets,null) is not null or p_actor=any(p_targets) then raise exception 'Choose distinct eligible colleagues'; end if;
  if p_game not in('ludo','trivia') and v_count<>1 then raise exception 'This game supports two players'; end if;
  select array_agg(x order by x) into v_targets from unnest(p_targets) x;
  v_payload:=jsonb_build_object('game',p_game,'targets',to_jsonb(v_targets));
  if not eba_private.connect_is_active(p_actor) then raise exception 'Active verified Hub participant required'; end if;
  select m.role into v_role from public.staff_memberships m where m.user_id=p_actor and m.status='active' and m.role in('ceo','admin','hod','staff')
    and (m.role<>'hod' or eba_private.hod_dashboard_member(p_actor));
  if v_role is null then raise exception 'Active Hub membership required'; end if;
  foreach v_room in array v_targets loop
    if not eba_private.connect_is_active(v_room) or not exists(select 1 from public.staff_memberships m where m.user_id=v_room and m.status='active' and m.role in('ceo','admin','hod','staff') and (m.role<>'hod' or eba_private.hod_dashboard_member(v_room))) then raise exception 'Active verified Hub colleagues required'; end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
  select c.action,c.payload,c.room_id into v_old_action,v_old_payload,v_old_room from public.game_challenge_requests c where c.actor_id=p_actor and c.request_id=p_request;
  if found then
    if v_old_action<>'challenge_create' or v_old_payload is distinct from v_payload then raise exception 'Request ID already used for a different challenge payload'; end if;
    return v_old_room;
  end if;
  if exists(select 1 from public.game_requests where actor_id=p_actor and request_id=p_request) then raise exception 'Request ID already used by another game action'; end if;
  v_room:=public.games_lobby_command(p_actor,null,p_request,'create',jsonb_build_object('game',p_game,'capacity',v_count+1,'visibility','invite','session',null));
  foreach v_old_room in array v_targets loop
    insert into public.game_invites(room_id,user_id,invited_by,status,expires_at) values(v_room,v_old_room,p_actor,'pending',statement_timestamp()+interval '24 hours');
  end loop;
  insert into public.game_challenge_requests(actor_id,request_id,action,payload,room_id,result) values(p_actor,p_request,'challenge_create',v_payload,v_room,'sent');
  return v_room;
end $$;

revoke all on function public.games_challenge_create_group(uuid,uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function public.games_challenge_create_group(uuid,uuid,text,uuid[]) to service_role;
notify pgrst,'reload schema';
commit;

begin;

do $$ begin
  if to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is null
    or to_regprocedure('eba_private.workflow_event_recipient_current(bigint,uuid)') is null
    or to_regprocedure('eba_private.notify_game_response()') is null
    or not exists(select 1 from pg_trigger where tgrelid='public.game_invites'::regclass and not tgisinternal and tgname='notify_game_response')
    or to_regprocedure('public.games_my_challenges(uuid)') is null then
    raise exception 'Games Web Push/notification prerequisites are missing; run the combined Games preflight first';
  end if;
end $$;

-- Invitation pushes are valid only while the room is joinable and this recipient's invite is pending.
do $$ declare src text; changed text; old text; replacement text;
begin
  src:=pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure);
  old:='if not exists(select 1 from public.game_invites i where i.room_id=v_game_room_id and i.user_id=p_person) then return false; end if;';
  replacement:='if not exists(select 1 from public.game_invites i join public.game_rooms r on r.id=i.room_id where i.room_id=v_game_room_id and i.user_id=p_person and i.status=''pending'' and i.expires_at>statement_timestamp() and r.status=''waiting'' and eba_private.connect_is_active(i.invited_by)) then return false; end if;';
  if position(old in src)=0 then raise exception 'Expected Web Push game invitation gate was not found; no function was changed'; end if;
  changed:=replace(src,old,replacement);
  if changed=src then raise exception 'Web Push invitation eligibility was unchanged'; end if;
  execute changed;
end $$;

-- Reuse the installed workflow event shape so host alerts retain its inbox, RLS and push checks.
create or replace function eba_private.notify_game_response()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status in('accepted','declined','expired')
    and new.invited_by is not null and new.invited_by is distinct from new.user_id
    and eba_private.connect_is_active(new.user_id) and eba_private.connect_is_active(new.invited_by) then
    perform eba_private.emit_workflow_notification('game_response',new.room_id,
      floor(extract(epoch from coalesce(new.responded_at,statement_timestamp()))*1000000)::bigint,new.user_id,new.invited_by);
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_game_response() from public,anon,authenticated,service_role;

notify pgrst,'reload schema';
commit;

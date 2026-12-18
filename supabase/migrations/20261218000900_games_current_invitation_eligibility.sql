begin;

-- Forward correction for installations that already applied 20261218000700.
-- Game invitation visibility remains company-wide; this adds only the current
-- invitee membership gate and does not alter Connect/department-room access.
do $$ begin
  if to_regclass('public.game_invites') is null or to_regclass('public.game_rooms') is null or to_regclass('public.game_players') is null
    or to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null then
    raise exception 'Current game invitation eligibility prerequisites are missing';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='game_players'
      and column_name in('room_id','left_at') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='game_rooms'
      and column_name in('id','capacity','status') group by table_schema,table_name having count(*)=3) then
    raise exception 'Game seat-count eligibility prerequisites are missing';
  end if;
end $$;

do $$ declare src text; old text; replacement text; changed text;
begin
  src:=pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure);
  old:='i.status=''pending'' and i.expires_at>statement_timestamp() and r.status=''waiting'' and eba_private.connect_is_active(i.invited_by)';
  replacement:='i.status=''pending'' and i.expires_at>statement_timestamp() and r.status=''waiting'' and (select count(*) from public.game_players p where p.room_id=r.id and p.left_at is null)<r.capacity and eba_private.connect_is_active(i.user_id) and eba_private.connect_is_active(i.invited_by)';
  if position(replacement in src)>0 then return; end if;
  if position(old in src)=0 then raise exception 'Expected game push recipient gate was not found; no function was changed'; end if;
  changed:=replace(src,old,replacement);
  if changed=src then raise exception 'Game push recipient gate was unchanged'; end if;
  execute changed;
end $$;

notify pgrst,'reload schema';
commit;

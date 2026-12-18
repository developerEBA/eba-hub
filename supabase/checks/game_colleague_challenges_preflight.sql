-- Read-only preflight for 20261217001400_game_colleague_challenges.sql.
begin read only;
select to_regclass('public.game_rooms') as rooms,to_regclass('public.game_players') as players,
 to_regclass('public.game_invites') as invitations,to_regclass('public.game_requests') as requests,
 to_regclass('public.hub_notifications') as notifications,
 to_regprocedure('eba_private.connect_is_active(uuid)') as active_member_gate,
 to_regprocedure('eba_private.hod_dashboard_member(uuid)') as hod_scope,
 to_regprocedure('public.notify_game_invitation()') as notification_trigger_function,
 to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') as existing_lobby_rpc;
select table_name,column_name,data_type from information_schema.columns where table_schema='public'
 and table_name in('game_rooms','game_players','game_invites','game_requests','staff_memberships','staff_department_assignments','connect_profiles')
order by table_name,ordinal_position;
select tgname,pg_get_triggerdef(oid) from pg_trigger where tgrelid='public.game_invites'::regclass and not tgisinternal;
select policyname,cmd,permissive,qual from pg_policies where schemaname='public' and tablename in('game_rooms','game_invites') order by tablename,policyname;
rollback;

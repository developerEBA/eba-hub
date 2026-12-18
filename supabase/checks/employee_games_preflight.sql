-- Read-only preflight for 20261217000700_employee_games_access.sql
select to_regclass('public.game_rooms') as rooms,to_regclass('public.game_players') as players,
 to_regclass('public.game_invites') as invites,to_regclass('public.game_states') as states,
 to_regclass('public.game_requests') as requests,to_regclass('public.game_results') as results,
 to_regclass('public.game_nights') as game_nights,to_regclass('public.hub_notifications') as notifications,
 to_regprocedure('eba_private.connect_is_active(uuid)') as connect_active,
 to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') as lobby_rpc,
 to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') as move_rpc,
 to_regprocedure('public.notify_game_invitation()') as invitation_trigger_function;
-- The current Connect notification migration installs is_mention NOT NULL DEFAULT false.
-- Missing or nullable variants are also understood by the Games check constraint.
select column_name,column_default,is_nullable,
  (column_default is not null and lower(trim(column_default)) in ('false','false::boolean','(false)','(false)::boolean')) as default_is_false
from information_schema.columns where table_schema='public' and table_name='hub_notifications'
  and column_name='is_mention';
select schemaname,tablename,policyname,cmd,permissive,qual,with_check from pg_policies
where schemaname='public' and tablename in ('game_nights','game_rooms','game_players','game_invites','game_results') order by tablename,policyname;
select tgname,pg_get_triggerdef(oid) from pg_trigger where tgrelid='public.game_invites'::regclass and not tgisinternal;
select proname,pg_get_functiondef(oid) from pg_proc where oid in
 ('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)'::regprocedure,
  'public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)'::regprocedure,
  'public.notify_game_invitation()'::regprocedure) order by proname;

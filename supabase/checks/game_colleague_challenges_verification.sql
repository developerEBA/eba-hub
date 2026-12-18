-- Read-only verification for 20261217001400_game_colleague_challenges.sql.
begin read only;
select to_regprocedure('public.games_challenge_create(uuid,uuid,text,uuid)') is not null as create_rpc,
 to_regprocedure('public.games_challenge_respond(uuid,uuid,uuid,text)') is not null as response_rpc,
 to_regprocedure('public.games_my_challenges(uuid)') is not null as status_rpc;
select policyname,cmd,roles,qual from pg_policies where schemaname='public'
 and tablename in('game_rooms','game_invites') order by tablename,policyname;
select tgname,pg_get_triggerdef(oid) from pg_trigger where tgrelid='public.game_invites'::regclass and not tgisinternal;
select routine_name,grantee,privilege_type from information_schema.routine_privileges
 where routine_schema='public' and routine_name in('games_challenge_create','games_challenge_respond','games_my_challenges')
 order by routine_name,grantee;
rollback;

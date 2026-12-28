begin;
set local search_path = public, pg_catalog;
set local lock_timeout = '5s';

-- Both current policies are permissive authenticated SELECT policies. For
-- stable G=games_access(), recipient R, and host H:
--   (G AND (R OR H)) OR (G AND R) = G AND (R OR H)
-- This holds under SQL three-valued logic, including nullable host/recipient.
-- Refuse to run if the reviewed policy predicates/roles/function drifted.
lock table public.game_invites in access exclusive mode;
do $$
declare auth_role oid := 'authenticated'::regrole;
begin
  if not (select relrowsecurity from pg_class where oid='public.game_invites'::regclass)
    or (select count(*) from pg_policy where polrelid='public.game_invites'::regclass) <> 2
    or not exists (
      select 1 from pg_proc where oid='public.games_access()'::regprocedure
        and provolatile='s' and not prosecdef and proconfig=array['search_path=""']
        and md5(replace(prosrc,E'\r\n',E'\n'))='9d47964ba8676c3e6d3a4588effef436'
    )
    or not exists (
      select 1 from pg_policy where polrelid='public.game_invites'::regclass
        and polname='Host and recipient read own game invitations'
        and polcmd='r' and polpermissive and polroles=array[auth_role] and polwithcheck is null
        and pg_get_expr(polqual,polrelid)='(games_access() AND ((user_id = ( SELECT auth.uid() AS uid)) OR (invited_by = ( SELECT auth.uid() AS uid))))'
    )
    or not exists (
      select 1 from pg_policy where polrelid='public.game_invites'::regclass
        and polname='Invite recipients only'
        and polcmd='r' and polpermissive and polroles=array[auth_role] and polwithcheck is null
        and pg_get_expr(polqual,polrelid)='(( SELECT games_access() AS games_access) AND (user_id = ( SELECT auth.uid() AS uid)))'
    )
  then raise exception 'Game invite policy baseline differs; stop and review'; end if;
end $$;
drop policy "Invite recipients only" on public.game_invites;
-- The existing host-or-recipient policy remains literally unchanged.
commit;

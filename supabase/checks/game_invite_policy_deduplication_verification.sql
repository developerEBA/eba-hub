-- Read-only; run before/after the reviewed migration, not as a replacement.
begin read only;
set local search_path = public, pg_catalog;
select relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced,
       has_table_privilege('authenticated',oid,'SELECT') as authenticated_select,
       has_table_privilege('authenticated',oid,'INSERT') as authenticated_insert,
       has_table_privilege('authenticated',oid,'UPDATE') as authenticated_update,
       has_table_privilege('authenticated',oid,'DELETE') as authenticated_delete,
       has_table_privilege('anon',oid,'SELECT') as anon_select
from pg_class where oid='public.game_invites'::regclass;
select polname, polcmd,polpermissive,polroles=array['authenticated'::regrole::oid] as authenticated_only,
       pg_get_expr(polqual,polrelid) as predicate
from pg_policy where polrelid='public.game_invites'::regclass order by polname;
select provolatile='s' and not prosecdef and proconfig=array['search_path=""']
  and md5(replace(prosrc,E'\r\n',E'\n'))='9d47964ba8676c3e6d3a4588effef436' as reviewed_access_function
from pg_proc where oid='public.games_access()'::regprocedure;
with cases as (
 select g,r,h from (values (true),(false),(null::boolean)) a(g)
 cross join (values (true),(false),(null::boolean)) b(r)
 cross join (values (true),(false),(null::boolean)) c(h)
)
select count(*) as evaluated_cases,
       count(*) filter (where ((g and (r or h)) or (g and r)) is distinct from (g and (r or h))) as unequal_cases
from cases;
rollback;

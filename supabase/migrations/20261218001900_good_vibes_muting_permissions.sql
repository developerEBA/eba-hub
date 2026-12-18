begin;

-- Repository forward migration for the Good Vibes RPC permission correction
-- already applied manually to hosted Supabase. This migration is not to be
-- replayed against that hosted database.
do $$
begin
  if to_regprocedure('public.good_vibes_dashboard_entry()') is null
    or to_regprocedure('public.good_vibes_get_preference()') is null
    or to_regprocedure('public.good_vibes_get_settings()') is null
    or to_regprocedure('public.good_vibes_set_muted(boolean)') is null
    or to_regprocedure('public.good_vibes_set_settings(integer,integer,integer,integer,time,time)') is null then
    raise exception 'One or more Good Vibes user RPCs are missing; install and verify 01600 before this permission correction';
  end if;
end; $$;

revoke execute on function public.good_vibes_dashboard_entry() from service_role;
revoke execute on function public.good_vibes_get_preference() from service_role;
revoke execute on function public.good_vibes_get_settings() from service_role;
revoke execute on function public.good_vibes_set_muted(boolean) from service_role;
revoke execute on function public.good_vibes_set_settings(integer,integer,integer,integer,time,time) from service_role;

grant execute on function public.good_vibes_dashboard_entry() to authenticated;
grant execute on function public.good_vibes_get_preference() to authenticated;
grant execute on function public.good_vibes_get_settings() to authenticated;
grant execute on function public.good_vibes_set_muted(boolean) to authenticated;
grant execute on function public.good_vibes_set_settings(integer,integer,integer,integer,time,time) to authenticated;

notify pgrst,'reload schema';
commit;

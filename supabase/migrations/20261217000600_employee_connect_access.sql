begin;

do $$ begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('public.connect_conversations') is null
    or to_regclass('public.connect_messages') is null
    or to_regclass('public.connect_message_reads') is null
    or to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is null
    or to_regprocedure('eba_private.connect_can_read(uuid)') is null
    or to_regprocedure('eba_private.connect_can_write(uuid)') is null
    or to_regprocedure('eba_private.connect_open_dm(uuid)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_memberships' and column_name in ('user_id','role','status') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments' and column_name in ('user_id','department') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name in ('user_id','first_signed_in_at') group by table_schema,table_name having count(*)=2) then
    raise exception 'Employee Connect prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

-- The existing room/message/storage/realtime policies already check active
-- membership and typed-room membership. Expand only this Connect-specific
-- eligibility helper; executive-only dashboard helpers remain unchanged.
create or replace function eba_private.connect_is_active(person uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (m.role<>'hod' or exists(
        select 1 from public.staff_department_assignments a where a.user_id=m.user_id)))
$$;
revoke all on function eba_private.connect_is_active(uuid) from public,anon,authenticated;
grant execute on function eba_private.connect_is_active(uuid),eba_private.connect_has_joined(uuid),
  eba_private.connect_can_read(uuid),eba_private.connect_can_write(uuid) to authenticated,service_role;

-- Games uses its own role gate and server-only move RPCs. This change grants
-- access only to the existing invitation/open-room rules in that module.
create or replace function public.games_access() returns boolean
language sql stable security invoker set search_path=''
as $$ select eba_private.connect_is_active((select auth.uid())); $$;
revoke all on function public.games_access() from public,anon;
grant execute on function public.games_access() to authenticated;

notify pgrst,'reload schema';
commit;

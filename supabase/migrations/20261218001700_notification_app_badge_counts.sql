begin;

do $$ begin
  if to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null then
    raise exception 'App badge counts require Hub notifications and the active membership guard.';
  end if;
end $$;

create function public.web_push_unread_notification_count(p_person uuid)
returns bigint language plpgsql stable security definer set search_path=''
as $$ declare result bigint;
begin
  if auth.role()<>'service_role' or p_person is null then raise insufficient_privilege; end if;
  if not eba_private.connect_is_active(p_person) then return 0; end if;
  select count(*)::bigint into result from public.hub_notifications n
    where n.recipient_id=p_person and n.read_at is null;
  return coalesce(result,0);
end $$;
revoke all on function public.web_push_unread_notification_count(uuid) from public,anon,authenticated;
grant execute on function public.web_push_unread_notification_count(uuid) to service_role;

notify pgrst,'reload schema';
commit;

-- Read-only post-migration checks for 20261218001700_notification_app_badge_counts.sql.
do $$ begin
  if to_regprocedure('public.web_push_unread_notification_count(uuid)') is null then raise exception 'Unread notification count RPC is missing'; end if;
  if has_function_privilege('anon','public.web_push_unread_notification_count(uuid)','execute')
    or has_function_privilege('authenticated','public.web_push_unread_notification_count(uuid)','execute')
    then raise exception 'Unread badge count RPC is exposed outside service_role'; end if;
end $$;

select count(*)::bigint as unread_notification_count from public.hub_notifications where read_at is null;

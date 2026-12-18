-- Read-only preflight for 20261218001700_notification_app_badge_counts.sql.
select
  to_regclass('public.hub_notifications') is not null as hub_notifications_present,
  to_regprocedure('eba_private.connect_is_active(uuid)') is not null as active_membership_guard_present,
  to_regprocedure('public.web_push_unread_notification_count(uuid)') is null as badge_count_rpc_not_yet_installed;

select column_name from information_schema.columns
where table_schema='public' and table_name='hub_notifications'
  and column_name in ('recipient_id','read_at') order by column_name;

-- Read-only preflight for 20261218001600_good_vibes_automation.sql.
select
  to_regclass('public.staff_memberships') is not null as staff_memberships_present,
  to_regclass('public.web_push_subscriptions') is not null as web_push_subscriptions_present,
  to_regprocedure('eba_private.connect_is_active(uuid)') is not null as active_membership_guard_present,
  to_regclass('public.good_vibes_messages') is null as messages_table_not_yet_installed,
  to_regclass('public.good_vibes_push_outbox') is null as good_vibes_queue_not_yet_installed;

select column_name from information_schema.columns
where table_schema='public' and table_name='web_push_subscriptions'
  and column_name in ('id','user_id','endpoint','p256dh','auth_key','updated_at')
order by column_name;

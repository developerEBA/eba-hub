-- Read-only preflight for 20261218001600_good_vibes_automation.sql.
do $$
declare missing text[];
begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.web_push_subscriptions') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null then
    raise exception 'Good Vibes requires staff memberships, Web Push subscriptions, and the active membership guard';
  end if;
  select array_agg(required.name) into missing
  from (values
    ('id'),('user_id'),('endpoint'),('p256dh'),('auth_key'),('updated_at')
  ) as required(name)
  where not exists(select 1 from information_schema.columns c where c.table_schema='public'
    and c.table_name='web_push_subscriptions' and c.column_name=required.name);
  if missing is not null then raise exception 'Missing Web Push subscription columns: %',array_to_string(missing,', '); end if;
  if to_regclass('public.good_vibes_messages') is not null
    or to_regclass('public.good_vibes_settings') is not null
    or to_regclass('public.good_vibes_preferences') is not null
    or to_regclass('public.good_vibes_state') is not null
    or to_regclass('public.good_vibes_message_usage') is not null
    or to_regclass('public.good_vibes_push_outbox') is not null then
    raise exception 'One or more Good Vibes tables already exist; review the partial installation before applying this migration';
  end if;
end $$;

select table_name,column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public' and table_name='web_push_subscriptions'
  and column_name in ('id','user_id','endpoint','p256dh','auth_key','updated_at')
order by column_name;

-- Read-only post-install verification. Returns exactly one JSON result and
-- contains no account identifiers, notification contents, or credentials.
begin read only;
with daily as (
  select id,message from public.message_of_the_day_messages where enabled
), vibes as (
  select id,message from public.good_vibes_messages where enabled
), all_rows as (
  select 'daily'::text as library,id::text as id,message from daily
  union all select 'vibes',id,message from vibes
), token_sets as (
  select library,id,array_agg(distinct token order by token) as tokens
  from all_rows cross join lateral regexp_split_to_table(lower(message),'[^a-z0-9]+') as split(token)
  where length(token)>2 and token not in ('about','after','again','also','and','are','because','before','being','can','could','day','does','every','from','have','into','just','make','more','most','not','that','the','their','them','then','there','these','they','this','through','today','with','would','your','you')
  group by library,id
), pairs as (
  select a.library as left_library,a.id as left_id,b.library as right_library,b.id as right_id,
         (select count(*) from unnest(a.tokens) atok where atok=any(b.tokens))::numeric
         / greatest(1,cardinality(a.tokens)+cardinality(b.tokens)-(select count(*) from unnest(a.tokens) atok where atok=any(b.tokens))) as score
  from token_sets a join token_sets b on (a.library=b.library and a.id<b.id) or a.library<b.library
), similarity as (
  select coalesce(max(score),0) as max_token_jaccard,
         count(*) filter(where score>=0.5) as pairs_at_or_above_050,
         (array_agg(jsonb_build_array(left_library,left_id,right_library,right_id) order by score desc,left_library,left_id,right_library,right_id))[1] as closest_pair
  from pairs
), libraries as (
  select (select count(*) from public.message_of_the_day_messages) as daily_count,
         (select count(distinct id) from public.message_of_the_day_messages) as daily_unique_ids,
         (select count(*) from public.good_vibes_messages) as vibes_count,
         (select count(distinct id) from public.good_vibes_messages) as vibes_unique_ids,
         (select count(*) from (select lower(regexp_replace(btrim(message),'\s+',' ','g')) as body from public.message_of_the_day_messages group by 1 having count(*)>1) d) as daily_duplicate_texts,
         (select count(*) from (select lower(regexp_replace(btrim(message),'\s+',' ','g')) as body from public.good_vibes_messages group by 1 having count(*)>1) d) as vibes_duplicate_texts,
         (select count(*) from public.message_of_the_day_messages m join public.good_vibes_messages g on lower(regexp_replace(btrim(m.message),'\s+',' ','g'))=lower(regexp_replace(btrim(g.message),'\s+',' ','g'))) as exact_cross_duplicates
), definitions as (
  select pg_get_functiondef('public.message_of_the_day_entry()'::regprocedure) as motd,
         pg_get_functiondef('public.good_vibes_dashboard_entry()'::regprocedure) as legacy,
         pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure) as scheduler,
         pg_get_functiondef('eba_private.recover_good_vibes()'::regprocedure) as recovery,
         pg_get_functiondef('eba_private.good_vibes_ensure_user_state(uuid)'::regprocedure) as initializer
), account_state as (
  select count(*) filter(where m.status='active' and eba_private.connect_is_active(m.user_id) and p.user_id is null) as active_accounts_without_preferences,
         count(*) filter(where m.status='active' and eba_private.connect_is_active(m.user_id) and p.user_id is not null and not p.muted and s.user_id is null) as unmuted_accounts_without_state,
         count(*) filter(where m.status='active' and eba_private.connect_is_active(m.user_id) and p.user_id is not null and not p.muted and s.deliveries_today<cfg.max_daily_notifications and s.next_delivery_at is null) as unmuted_under_quota_without_deadline,
         count(*) filter(where p.muted and s.next_delivery_at is not null) as muted_accounts_with_deadline,
         count(*) filter(where s.user_id is not null and not exists(select 1 from public.web_push_subscriptions sub where sub.user_id=m.user_id)) as states_without_device_subscription
  from public.staff_memberships m
  left join public.good_vibes_preferences p on p.user_id=m.user_id
  left join public.good_vibes_state s on s.user_id=m.user_id
  cross join public.good_vibes_settings cfg
  where cfg.singleton
), database_security as (
  select
    (select relrowsecurity from pg_class where oid='public.message_of_the_day_messages'::regclass) as motd_library_rls,
    (select relrowsecurity from pg_class where oid='public.message_of_the_day_state'::regclass) as motd_state_rls,
    (select relrowsecurity from pg_class where oid='public.message_of_the_day_usage'::regclass) as motd_history_rls,
    has_function_privilege('authenticated','public.message_of_the_day_entry()','EXECUTE') as authenticated_motd_rpc,
    has_function_privilege('anon','public.message_of_the_day_entry()','EXECUTE') as anonymous_motd_rpc,
    has_function_privilege('authenticated','public.good_vibes_dashboard_entry()','EXECUTE') as legacy_dashboard_compatibility
)
select jsonb_build_object(
  'transaction_read_only',current_setting('transaction_read_only'),
  'libraries',jsonb_build_object('message_of_the_day_count',libraries.daily_count,'message_of_the_day_unique_ids',libraries.daily_unique_ids,
    'good_vibes_count',libraries.vibes_count,'good_vibes_unique_ids',libraries.vibes_unique_ids,
    'message_of_the_day_duplicate_texts',libraries.daily_duplicate_texts,'good_vibes_duplicate_texts',libraries.vibes_duplicate_texts,
    'exact_cross_library_duplicates',libraries.exact_cross_duplicates),
  'similarity',jsonb_build_object('max_token_jaccard',similarity.max_token_jaccard,'pairs_at_or_above_050',similarity.pairs_at_or_above_050,'closest_pair_ids',similarity.closest_pair),
  'security',to_jsonb(database_security),
  'scheduling',jsonb_build_object('active_accounts_without_preferences',account_state.active_accounts_without_preferences,
    'unmuted_accounts_without_state',account_state.unmuted_accounts_without_state,
    'unmuted_under_quota_without_deadline',account_state.unmuted_under_quota_without_deadline,
    'muted_accounts_with_deadline',account_state.muted_accounts_with_deadline,
    'states_without_device_subscription',account_state.states_without_device_subscription,
    'stale_previous_day_pending_or_leased',(select count(*) from public.good_vibes_push_outbox q
      where q.status in('pending','leased') and q.scheduled_day<(now() at time zone 'Africa/Lagos')::date),
    'good_vibes_recovery_cron_active',exists(select 1 from cron.job j where j.jobname='eba-hub-good-vibes-recovery' and j.active and j.schedule='* * * * *' and j.command='select eba_private.recover_good_vibes();'),
    'good_vibes_worker_mode_enabled',exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='good-vibes-only' and s.enabled),
    'automatic_initialization',position('good_vibes_ensure_user_state' in definitions.motd)>0 and position('good_vibes_ensure_user_state' in definitions.legacy)>0,
    'cron_recovery_initializes_active_accounts',position('insert into public.good_vibes_state' in definitions.recovery)>0 and position('insert into public.good_vibes_preferences' in definitions.recovery)>0,
    'cron_recovery_rolls_over_before_work_window_gate',position('update public.good_vibes_state' in definitions.recovery)>0 and position('update public.good_vibes_state' in definitions.recovery)<position('if extract(isodow' in definitions.recovery),
    'cron_recovery_repairs_null_deadlines',position('s.next_delivery_at is null' in definitions.recovery)>0,
    'active_subscription_required',position('web_push_subscriptions' in definitions.scheduler)>0,
    'lagos_weekend_and_work_window_checks',position('extract(isodow' in definitions.scheduler)>0 and position('work_start' in definitions.scheduler)>0 and position('work_end' in definitions.scheduler)>0,
    'daily_rollover_repairs_null_deadlines',position('s.next_delivery_at is null' in definitions.scheduler)>0 and position('good_vibes_next_work_time' in definitions.scheduler)>0,
    'legacy_marker_advances_lagos_day',position('message_day=excluded.message_day' in definitions.legacy)>0,
    'legacy_marker_preserves_current_day_message',position('current_state.message_day is distinct from excluded.message_day' in definitions.legacy)>0,
    'legacy_marker_preserves_rotation_cycle',position('cycle=excluded.cycle' in definitions.legacy)=0,
    'scheduler_expires_previous_day_pending_or_leased',position('scheduled_day<daily' in definitions.scheduler)>0 and position('workday_expired' in definitions.scheduler)>0,
    'recovery_expires_previous_day_pending_or_leased',position('scheduled_day<daily' in definitions.recovery)>0 and position('workday_expired' in definitions.recovery)>0,
    'preserves_legacy_daily_popup_compatibility',position('message_of_the_day_state' in definitions.legacy)>0,
    'legacy_message_suppressed_after_new_message',position('d.message_day=today' in definitions.legacy)>0,
    'no_optional_push_prefix',position('selected.message from public.web_push_subscriptions' in definitions.scheduler)>0,
    'uses_global_per_user_rotation',position('v_cycle:=r.push_cycle' in definitions.scheduler)>0 and position('h.period=''any''' in definitions.scheduler)>0),
  'today_legacy_message_migrations',jsonb_build_object('legacy_daily_users_missing_message_state',
    (select count(*) from public.good_vibes_state s where s.message_day=(now() at time zone 'Africa/Lagos')::date
      and not exists(select 1 from public.message_of_the_day_state d where d.user_id=s.user_id and d.message_day=s.message_day)),
    'historical_push_rows_in_current_rotation_cycle',(select count(*) from public.good_vibes_message_usage h join public.good_vibes_state s on s.user_id=h.user_id
      where h.channel='push' and h.period='any' and h.cycle=s.push_cycle))
) as verification
from libraries cross join similarity cross join definitions cross join account_state cross join database_security;
rollback;

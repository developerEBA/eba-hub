-- Read-only verification for 20261218001600_good_vibes_automation.sql.
do $$
declare n integer; missing text[];
begin
  if to_regclass('public.good_vibes_messages') is null or to_regclass('public.good_vibes_settings') is null
    or to_regclass('public.good_vibes_preferences') is null or to_regclass('public.good_vibes_state') is null
    or to_regclass('public.good_vibes_message_usage') is null or to_regclass('public.good_vibes_push_outbox') is null then
    raise exception 'A required Good Vibes table is missing';
  end if;

  select array_agg(required.table_name||'.'||required.column_name) into missing
  from (values
    ('good_vibes_messages','id'),('good_vibes_messages','category'),('good_vibes_messages','message'),('good_vibes_messages','daily_eligible'),('good_vibes_messages','time_of_day'),('good_vibes_messages','enabled'),
    ('good_vibes_settings','first_delay_minutes'),('good_vibes_settings','second_delay_minutes'),('good_vibes_settings','followup_min_minutes'),('good_vibes_settings','followup_max_minutes'),('good_vibes_settings','work_start'),('good_vibes_settings','work_end'),('good_vibes_settings','max_daily_notifications'),
    ('good_vibes_preferences','user_id'),('good_vibes_preferences','muted'),
    ('good_vibes_state','user_id'),('good_vibes_state','message_day'),('good_vibes_state','daily_message_id'),('good_vibes_state','daily_cursor'),('good_vibes_state','daily_cycle'),('good_vibes_state','daily_morning_cycle'),('good_vibes_state','daily_afternoon_cycle'),('good_vibes_state','push_cursor'),('good_vibes_state','push_cycle'),('good_vibes_state','push_morning_cycle'),('good_vibes_state','push_afternoon_cycle'),('good_vibes_state','schedule_day'),('good_vibes_state','next_delivery_at'),('good_vibes_state','deliveries_today'),('good_vibes_state','sequence'),('good_vibes_state','updated_at'),
    ('good_vibes_message_usage','user_id'),('good_vibes_message_usage','channel'),('good_vibes_message_usage','period'),('good_vibes_message_usage','cycle'),('good_vibes_message_usage','message_id'),
    ('good_vibes_push_outbox','id'),('good_vibes_push_outbox','recipient_id'),('good_vibes_push_outbox','subscription_id'),('good_vibes_push_outbox','sequence'),('good_vibes_push_outbox','scheduled_day'),('good_vibes_push_outbox','message_id'),('good_vibes_push_outbox','status'),('good_vibes_push_outbox','attempts'),('good_vibes_push_outbox','available_at'),('good_vibes_push_outbox','locked_until'),('good_vibes_push_outbox','claim_token')
  ) as required(table_name,column_name)
  where not exists(select 1 from information_schema.columns c where c.table_schema='public'
    and c.table_name=required.table_name and c.column_name=required.column_name);
  if missing is not null then raise exception 'Missing Good Vibes columns: %',array_to_string(missing,', '); end if;

  select count(*) into n from public.good_vibes_messages;
  if n<>200 then raise exception 'Expected 200 seeded Good Vibes messages, got %',n; end if;
  if (select count(distinct id) from public.good_vibes_messages)<>200
    or not exists(select 1 from public.good_vibes_messages where id='gv-001')
    or not exists(select 1 from public.good_vibes_messages where id='gv-200') then
    raise exception 'The 200-message library is incomplete or contains duplicate IDs';
  end if;
  if not exists(select 1 from public.good_vibes_messages where daily_eligible and enabled) then raise exception 'No enabled Message of the Day content'; end if;
  if not exists(select 1 from public.good_vibes_settings where singleton and first_delay_minutes=10 and second_delay_minutes=50
    and followup_min_minutes=100 and followup_max_minutes=180 and work_start=time '09:00' and work_end=time '17:00')
    then raise exception 'Good Vibes timing defaults are incorrect'; end if;

  if to_regprocedure('public.good_vibes_dashboard_entry()') is null
    or to_regprocedure('public.good_vibes_get_preference()') is null
    or to_regprocedure('public.good_vibes_get_settings()') is null
    or to_regprocedure('public.good_vibes_set_settings(integer,integer,integer,integer,time,time)') is null
    or to_regprocedure('public.good_vibes_set_muted(boolean)') is null
    or to_regprocedure('public.good_vibes_schedule_due(integer)') is null
    or to_regprocedure('public.good_vibes_claim_push(integer)') is null
    or to_regprocedure('public.good_vibes_finish_push(bigint,uuid,text,text)') is null
    or to_regprocedure('eba_private.good_vibes_next_work_time(timestamp with time zone)') is null then
    raise exception 'A required Good Vibes function is missing'; end if;
  if has_function_privilege('anon','public.good_vibes_dashboard_entry()','execute')
    or has_function_privilege('anon','public.good_vibes_get_preference()','execute')
    or has_function_privilege('anon','public.good_vibes_get_settings()','execute')
    or has_function_privilege('anon','public.good_vibes_set_settings(integer,integer,integer,integer,time,time)','execute')
    or not has_function_privilege('authenticated','public.good_vibes_dashboard_entry()','execute')
    or not has_function_privilege('authenticated','public.good_vibes_get_preference()','execute')
    or not has_function_privilege('authenticated','public.good_vibes_get_settings()','execute')
    or not has_function_privilege('authenticated','public.good_vibes_set_settings(integer,integer,integer,integer,time,time)','execute')
    or not has_function_privilege('authenticated','public.good_vibes_set_muted(boolean)','execute')
    or has_function_privilege('anon','public.good_vibes_set_muted(boolean)','execute')
    or has_function_privilege('service_role','public.good_vibes_set_muted(boolean)','execute')
    or has_function_privilege('service_role','public.good_vibes_set_muted(boolean)','execute')
    or has_function_privilege('authenticated','public.good_vibes_schedule_due(integer)','execute')
    or has_function_privilege('authenticated','public.good_vibes_claim_push(integer)','execute')
    or has_function_privilege('authenticated','public.good_vibes_finish_push(bigint,uuid,text,text)','execute')
    or has_function_privilege('anon','public.good_vibes_claim_push(integer)','execute')
    or has_function_privilege('anon','public.good_vibes_finish_push(bigint,uuid,text,text)','execute')
    or not has_function_privilege('service_role','public.good_vibes_schedule_due(integer)','execute')
    or not has_function_privilege('service_role','public.good_vibes_claim_push(integer)','execute')
    or not has_function_privilege('service_role','public.good_vibes_finish_push(bigint,uuid,text,text)','execute') then
    raise exception 'Good Vibes function permissions do not match the intended roles'; end if;
  if has_table_privilege('authenticated','public.good_vibes_messages','select')
    or has_table_privilege('authenticated','public.good_vibes_settings','select')
    or has_table_privilege('authenticated','public.good_vibes_preferences','select')
    or has_table_privilege('authenticated','public.good_vibes_state','select')
    or has_table_privilege('authenticated','public.good_vibes_message_usage','select')
    or has_table_privilege('authenticated','public.good_vibes_push_outbox','select')
    or has_table_privilege('anon','public.good_vibes_messages','select')
    or has_table_privilege('anon','public.good_vibes_settings','select')
    or has_table_privilege('anon','public.good_vibes_preferences','select')
    or has_table_privilege('anon','public.good_vibes_state','select')
    or has_table_privilege('anon','public.good_vibes_message_usage','select')
    or has_table_privilege('anon','public.good_vibes_push_outbox','select') then
    raise exception 'Good Vibes private tables are exposed'; end if;
  if position('work_start' in pg_get_functiondef('public.good_vibes_claim_push(integer)'::regprocedure))=0
    or position('work_end' in pg_get_functiondef('public.good_vibes_claim_push(integer)'::regprocedure))=0
    or position('scheduled_day' in pg_get_functiondef('public.good_vibes_claim_push(integer)'::regprocedure))=0
    or position('good_vibes_next_work_time' in pg_get_functiondef('public.good_vibes_finish_push(bigint,uuid,text,text)'::regprocedure))=0
    or position('good_vibes_message_usage' in pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure))=0
    or position('web_push_subscriptions' in pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure))=0
    or position('if not found then continue' in lower(pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure)))=0
    or position('connect_is_active' in pg_get_functiondef('public.good_vibes_claim_push(integer)'::regprocedure))=0 then
    raise exception 'Scheduling, dispatch, retry, or rotation safeguards are missing'; end if;
end $$;

select category,count(*) as messages,count(*) filter(where daily_eligible) as daily_messages
from public.good_vibes_messages group by category order by category;

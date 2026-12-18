-- Read-only preflight for 20261217001200_employee_month_ballots.sql.
begin read only;
select to_regclass('public.staff_memberships') as memberships,to_regclass('auth.users') as auth_users,
 to_regclass('public.connect_profiles') as profiles,to_regclass('public.period_recognition_results') as results,
 to_regclass('public.period_employee_month_ballots') as ballot_table,
 to_regprocedure('eba_private.employee_recognition_member()') as employee_gate,
 to_regprocedure('eba_private.period_recognition_management_member()') as management_gate,
 to_regprocedure('public.period_recognition_employee_month_submitted()') as submission_state_rpc,
 to_regprocedure('public.period_recognition_employee_month_vote(uuid)') as vote_rpc,
 to_regprocedure('public.period_recognition_employee_month_vote_totals(date)') as aggregate_rpc;
select case when to_regclass('public.period_employee_month_ballots') is null then null
  else has_table_privilege('anon','public.period_employee_month_ballots','select') end as anon_can_select_ballots,
 case when to_regclass('public.period_employee_month_ballots') is null then null
  else has_table_privilege('authenticated','public.period_employee_month_ballots','select') end as authenticated_can_select_ballots,
 case when to_regclass('public.period_employee_month_ballots') is null then null
  else has_table_privilege('service_role','public.period_employee_month_ballots','select') end as service_role_can_read_ballots,
 (select count(*) from pg_policies where schemaname='public' and tablename='period_employee_month_ballots' and cmd='SELECT' and 'authenticated'=any(roles)) as authenticated_select_policy_count;
select table_name,column_name,data_type from information_schema.columns
where (table_schema,table_name) in (('public','staff_memberships'),('public','connect_profiles'),('public','period_recognition_results'))
order by table_schema,table_name,ordinal_position;
rollback;

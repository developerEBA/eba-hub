-- Read-only verification for Employee Month ballot privacy and access.
begin read only;
select to_regclass('public.period_employee_month_ballots') is not null as ballot_table_installed,
       to_regprocedure('public.period_recognition_employee_month_candidates()') is not null as candidate_rpc_installed,
       to_regprocedure('public.period_recognition_employee_month_submitted()') is not null as own_submission_state_rpc_installed,
       to_regprocedure('public.period_recognition_employee_month_vote(uuid)') is not null as vote_rpc_installed,
       to_regprocedure('public.period_recognition_employee_month_vote_totals(date)') is not null as totals_rpc_installed,
       not has_table_privilege('anon','public.period_employee_month_ballots','select') as anon_cannot_read_individual_ballots,
       not has_table_privilege('authenticated','public.period_employee_month_ballots','select') as authenticated_cannot_read_individual_ballots,
       has_table_privilege('service_role','public.period_employee_month_ballots','select') as service_role_can_read_ballots,
       not exists(select 1 from pg_policies where schemaname='public' and tablename='period_employee_month_ballots'
         and cmd='SELECT' and 'authenticated'=any(roles)) as no_authenticated_ballot_select_policy;
select policyname,cmd,roles,qual from pg_policies
where schemaname='public' and tablename='period_employee_month_ballots' order by policyname;
select indexname,indexdef from pg_indexes where schemaname='public' and tablename='period_employee_month_ballots';
select routine_name,grantee,privilege_type from information_schema.routine_privileges
where routine_schema='public' and routine_name like 'period_recognition_employee_month_%' order by routine_name,grantee;
select p.prosecdef as totals_is_security_definer,
       has_function_privilege('authenticated','public.period_recognition_employee_month_vote_totals(date)','execute') as authenticated_can_call_guarded_aggregate,
       pg_get_functiondef('public.period_recognition_employee_month_vote_totals(date)'::regprocedure) like '%period_recognition_management_member%'
         as totals_require_management_gate,
       has_function_privilege('service_role','public.period_recognition_employee_month_vote_totals(date)','execute') as service_role_can_call_totals
from pg_proc p where p.oid='public.period_recognition_employee_month_vote_totals(date)'::regprocedure;
rollback;

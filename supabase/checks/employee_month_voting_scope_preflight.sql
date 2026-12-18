-- Read-only preflight for 20261218000600_employee_month_voting_scope.sql.
begin read only;
select to_regclass('public.period_employee_month_ballots') as ballots,
       to_regprocedure('public.period_recognition_hod_employee_month_candidates()') as hod_candidates,
       to_regprocedure('public.period_recognition_hod_employee_month_vote(uuid)') as hod_vote,
       to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') as publish_rpc,
       to_regprocedure('public.period_recognition_employee_month_candidates()') as employee_candidates,
       to_regprocedure('public.period_recognition_employee_month_vote(uuid)') as employee_vote,
       to_regprocedure('eba_private.employee_recognition_member()') as employee_voter_gate,
       to_regprocedure('eba_private.hod_employee_month_voter()') as hod_voter_gate,
       to_regprocedure('eba_private.period_recognition_management_member()') as management_gate;
select grantee,privilege_type from information_schema.table_privileges
 where table_schema='public' and table_name='period_employee_month_ballots' order by grantee,privilege_type;
select policyname,cmd,roles,qual from pg_policies where schemaname='public' and tablename='period_employee_month_ballots';
select pg_get_functiondef('public.period_recognition_publish(text,date,uuid,text)'::regprocedure) as current_publish_definition;
select pg_get_functiondef('public.period_recognition_employee_month_candidates()'::regprocedure) as employee_candidate_scope,
       pg_get_functiondef('public.period_recognition_employee_month_vote(uuid)'::regprocedure) as employee_vote_scope,
       pg_get_functiondef('public.period_recognition_hod_employee_month_candidates()'::regprocedure) as hod_candidate_scope,
       pg_get_functiondef('public.period_recognition_hod_employee_month_vote(uuid)'::regprocedure) as hod_vote_scope,
       pg_get_functiondef('eba_private.employee_recognition_member()'::regprocedure) as employee_voter_gate,
       pg_get_functiondef('eba_private.hod_employee_month_voter()'::regprocedure) as hod_voter_gate;
rollback;

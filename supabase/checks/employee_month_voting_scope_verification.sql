-- Read-only verification after 20261218000600_employee_month_voting_scope.sql.
begin read only;
select has_table_privilege('authenticated','public.period_employee_month_ballots','select') as authenticated_can_read_individual_ballots,
       to_regprocedure('public.period_recognition_hod_employee_month_candidates()') as hod_candidates,
       to_regprocedure('public.period_recognition_hod_employee_month_vote(uuid)') as hod_vote;
select policyname,cmd,roles,qual from pg_policies where schemaname='public' and tablename='period_employee_month_ballots';
select pg_get_functiondef('public.period_recognition_hod_employee_month_candidates()'::regprocedure) as candidate_scope,
       pg_get_functiondef('public.period_recognition_hod_employee_month_vote(uuid)'::regprocedure) as vote_scope,
       pg_get_functiondef('public.period_recognition_employee_month_candidates()'::regprocedure) as employee_candidate_scope,
       pg_get_functiondef('public.period_recognition_employee_month_vote(uuid)'::regprocedure) as employee_vote_scope,
       pg_get_functiondef('public.period_recognition_employee_month_vote_totals(date)'::regprocedure) as totals_scope,
       pg_get_functiondef('public.period_recognition_publish(text,date,uuid,text)'::regprocedure) as publish_scope;
with functions as (
 select pg_get_functiondef('public.period_recognition_employee_month_candidates()'::regprocedure) as employee_candidates,
        pg_get_functiondef('public.period_recognition_employee_month_vote(uuid)'::regprocedure) as employee_vote,
        pg_get_functiondef('public.period_recognition_hod_employee_month_candidates()'::regprocedure) as hod_candidates,
        pg_get_functiondef('public.period_recognition_hod_employee_month_vote(uuid)'::regprocedure) as hod_vote,
        pg_get_functiondef('eba_private.employee_recognition_member()'::regprocedure) as employee_gate,
        pg_get_functiondef('eba_private.hod_employee_month_voter()'::regprocedure) as hod_gate
), checks(name,passed) as (
 select 'Employee candidates and vote validation span all active verified Employees',employee_candidates like '%m.role=''staff''%' and employee_candidates like '%u.email_confirmed_at is not null%' and employee_vote like '%m.role=''staff''%' and employee_vote like '%u.email_confirmed_at is not null%' and employee_candidates not like '%staff_department_assignments%' and employee_vote not like '%staff_department_assignments%' from functions union all
 select 'Active assigned HODs can nominate eligible Employees across departments',hod_gate like '%m.role=''hod''%' and hod_gate like '%staff_department_assignments%' and hod_candidates like '%m.role=''staff''%' and hod_candidates like '%u.email_confirmed_at is not null%' and hod_vote like '%m.role=''staff''%' and hod_vote like '%u.email_confirmed_at is not null%' and hod_candidates not like '%staff_department_assignments%' and hod_vote not like '%staff_department_assignments%' from functions union all
 select 'Ballots remain private and one nomination per voter/period is enforced',not has_table_privilege('authenticated','public.period_employee_month_ballots','select') and exists(select 1 from pg_constraint where conrelid='public.period_employee_month_ballots'::regclass and contype='p' and pg_get_constraintdef(oid) like '%period_start, voter_id%')
)
select name,case when passed then 'PASS' else 'FAIL' end as result from checks order by name;
rollback;

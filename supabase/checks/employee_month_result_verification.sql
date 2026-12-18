-- Read-only verification for Employee-published-result visibility.
begin read only;
select to_regprocedure('eba_private.employee_recognition_member()') is not null as employee_gate_installed,
       to_regprocedure('eba_private.period_recognition_management_member()') is not null as management_gate_installed,
       exists(select 1 from pg_policies where schemaname='public' and tablename='period_recognition_results'
         and policyname='Employees read published Employee of the Month result' and cmd='SELECT'
         and permissive='PERMISSIVE' and qual ilike '%employee_month%' and qual ilike '%published_at%'
         and qual ilike '%employee_recognition_member%') as result_policy_scoped;
select exists(select 1 from pg_policies where schemaname='public' and tablename='period_recognition_nominations'
         and policyname='Active executives read period recognition nominations' and qual ilike '%period_recognition_management_member%') as unpublished_nominations_private_from_employees,
       exists(select 1 from pg_policies where schemaname='public' and tablename='period_recognition_reviews'
         and policyname='Reviewers see own period review until both submit' and qual ilike '%period_recognition_management_member%') as individual_reviews_private_from_employees,
       position('period_recognition_management_member' in pg_get_functiondef('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'::regprocedure))>0 as executive_nomination_authorization_retained;
select policyname,cmd,roles,qual from pg_policies
where schemaname='public' and tablename in('period_recognition_results','period_recognition_nominations','period_recognition_reviews') order by tablename,policyname;
rollback;

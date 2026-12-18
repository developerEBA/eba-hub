-- Read-only preflight for 20261218001500_recognition_awards.sql.
-- Baseline flags must all be true; every target-absence flag must be true.
begin transaction read only;
select jsonb_build_object(
  'baseline_tables',jsonb_build_object(
    'staff_memberships',to_regclass('public.staff_memberships') is not null,
    'department_assignments',to_regclass('public.staff_department_assignments') is not null,
    'auth_users',to_regclass('auth.users') is not null,
    'monthly_nominations',to_regclass('public.period_recognition_nominations') is not null,
    'monthly_reviews',to_regclass('public.period_recognition_reviews') is not null,
    'monthly_results',to_regclass('public.period_recognition_results') is not null,
    'private_ballots',to_regclass('public.period_employee_month_ballots') is not null,
    'private_schema',to_regnamespace('eba_private') is not null),
  'baseline_columns',jsonb_build_object(
    'membership_scope',(select count(*)=3 from information_schema.columns where table_schema='public' and table_name='staff_memberships' and column_name in('user_id','role','status')),
    'department_scope',(select count(*)=2 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments' and column_name in('user_id','department')),
    'auth_eligibility',(select count(*)=5 from information_schema.columns where table_schema='auth' and table_name='users' and column_name in('email','email_confirmed_at','deleted_at','banned_until','id')),
    'monthly_award_type',(select count(*)=3 from information_schema.columns where table_schema='public' and column_name='award_type' and table_name in('period_recognition_nominations','period_recognition_reviews','period_recognition_results')),
    'ballot_fields',(select count(*)=4 from information_schema.columns where table_schema='public' and table_name='period_employee_month_ballots' and column_name in('period_start','voter_id','nominee_id','submitted_at'))),
  'baseline_functions',jsonb_build_object(
    'employee_candidates',to_regprocedure('public.period_recognition_employee_month_candidates()') is not null,
    'employee_submitted',to_regprocedure('public.period_recognition_employee_month_submitted()') is not null,
    'employee_vote',to_regprocedure('public.period_recognition_employee_month_vote(uuid)') is not null,
    'private_vote_totals',to_regprocedure('public.period_recognition_employee_month_vote_totals(date)') is not null,
    'winner_profiles',to_regprocedure('public.period_recognition_winner_profiles(text,date)') is not null,
    'employee_member_helper',to_regprocedure('eba_private.employee_recognition_member()') is not null,
    'management_member_helper',to_regprocedure('eba_private.period_recognition_management_member()') is not null),
  'targets_absent',jsonb_build_object(
    'nomination_table',to_regclass('public.best_department_nominations') is null,
    'review_table',to_regclass('public.best_department_reviews') is null,
    'selection_table',to_regclass('public.best_department_selections') is null,
    'result_table',to_regclass('public.best_department_results') is null,
    'historical_snapshot',to_regclass('eba_private.recognition_legacy_award_snapshot') is null,
    'nomination_rpc',to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is null,
    'review_rpc',to_regprocedure('public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text)') is null,
    'selection_rpc',to_regprocedure('public.best_department_select(date,text,text)') is null,
    'selection_status_rpc',to_regprocedure('public.best_department_selection_status(date)') is null,
    'publication_rpc',to_regprocedure('public.best_department_publish(date,text,text,boolean)') is null,
    'member_helper',to_regprocedure('eba_private.best_department_member()') is null,
    'management_helper',to_regprocedure('eba_private.best_department_management()') is null,
    'review_pair_helper',to_regprocedure('eba_private.best_department_review_pair(uuid)') is null),
  'ballot_privacy',jsonb_build_object(
    'authenticated_cannot_select_individual_ballots',case when to_regclass('public.period_employee_month_ballots') is null then false else not has_table_privilege('authenticated','public.period_employee_month_ballots','SELECT') end,
    'management_aggregate_function',coalesce(has_function_privilege('authenticated',to_regprocedure('public.period_recognition_employee_month_vote_totals(date)'),'EXECUTE'),false)),
  'historical_awards','Migration snapshots full row counts and digests for non-Employee-Month rows before adding NOT VALID monthly write guards')
as preflight;
rollback;

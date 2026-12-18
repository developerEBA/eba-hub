-- Read-only post-install verification for 20261218001500.
begin transaction read only;
with current_legacy as (
  select table_name,award_type,count(*)::bigint row_count,md5(string_agg(row_data,E'\n' order by row_data)) row_digest
  from (
    select 'period_recognition_nominations'::text table_name,n.award_type,to_jsonb(n)::text row_data from public.period_recognition_nominations n where n.award_type<>'employee_month'
    union all select 'period_recognition_reviews'::text,r.award_type,to_jsonb(r)::text from public.period_recognition_reviews r where r.award_type<>'employee_month'
    union all select 'period_recognition_results'::text,r.award_type,to_jsonb(r)::text from public.period_recognition_results r where r.award_type<>'employee_month'
  ) rows group by table_name,award_type
), historical_match as (
  select not exists(
    select 1 from eba_private.recognition_legacy_award_snapshot s full join current_legacy c
      on c.table_name=s.table_name and c.award_type=s.award_type
    where s.row_count is distinct from c.row_count or s.row_digest is distinct from c.row_digest
  ) unchanged
)
select jsonb_build_object(
  'baseline_monthly_tables',(to_regclass('public.period_recognition_nominations') is not null
    and to_regclass('public.period_recognition_reviews') is not null and to_regclass('public.period_recognition_results') is not null
    and to_regclass('public.period_employee_month_ballots') is not null),
  'baseline_monthly_columns',(select count(*)=17 from information_schema.columns where
    (table_schema='public' and table_name='staff_memberships' and column_name in('user_id','role','status'))
    or (table_schema='public' and table_name='staff_department_assignments' and column_name in('user_id','department'))
    or (table_schema='auth' and table_name='users' and column_name in('id','email','email_confirmed_at','deleted_at','banned_until'))
    or (table_schema='public' and table_name in('period_recognition_nominations','period_recognition_reviews','period_recognition_results') and column_name='award_type')
    or (table_schema='public' and table_name='period_employee_month_ballots' and column_name in('period_start','voter_id','nominee_id','submitted_at'))),
  'baseline_employee_month_functions',to_regprocedure('public.period_recognition_employee_month_candidates()') is not null
    and to_regprocedure('public.period_recognition_employee_month_submitted()') is not null
    and to_regprocedure('public.period_recognition_employee_month_vote(uuid)') is not null
    and to_regprocedure('public.period_recognition_employee_month_vote_totals(date)') is not null
    and to_regprocedure('public.period_recognition_winner_profiles(text,date)') is not null,
  'quarterly_tables_and_rls',(select count(*)=4 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in('best_department_nominations','best_department_reviews','best_department_selections','best_department_results')),
  'quarterly_function_signatures',to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is not null
    and to_regprocedure('public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text)') is not null
    and to_regprocedure('public.best_department_select(date,text,text)') is not null
    and to_regprocedure('public.best_department_selection_status(date)') is not null
    and to_regprocedure('public.best_department_publish(date,text,text,boolean)') is not null,
  'review_helper_created_after_review_table',position('best_department_reviews' in pg_get_functiondef('eba_private.best_department_review_pair(uuid)'::regprocedure))>0,
  'management_helpers_private',has_function_privilege('authenticated','eba_private.best_department_member()','EXECUTE')
    and has_function_privilege('authenticated','eba_private.best_department_management()','EXECUTE')
    and has_function_privilege('authenticated','eba_private.best_department_review_pair(uuid)','EXECUTE')
    and not has_function_privilege('anon','eba_private.best_department_review_pair(uuid)','EXECUTE'),
  'evidence_private',has_table_privilege('authenticated','public.best_department_nominations','SELECT')
    and has_table_privilege('authenticated','public.best_department_reviews','SELECT')
    and not has_table_privilege('authenticated','public.best_department_reviews','INSERT')
    and not has_table_privilege('authenticated','public.best_department_selections','INSERT')
    and not has_table_privilege('anon','public.best_department_nominations','SELECT'),
  'selection_is_multi_reviewer_majority',coalesce(position('v.vote_count*2>t.ceo_count' in regexp_replace(pg_get_functiondef('public.best_department_selection_status(date)'::regprocedure),'[[:space:]]','','g'))>0,false)
    and coalesce(position('v.vote_count*2>t.admin_count' in regexp_replace(pg_get_functiondef('public.best_department_selection_status(date)'::regprocedure),'[[:space:]]','','g'))>0,false)
    and coalesce(position('choice.ceo_choices=1andchoice.admin_choices=1' in regexp_replace(pg_get_functiondef('public.best_department_selection_status(date)'::regprocedure),'[[:space:]]','','g'))>0,false),
  'selection_targets_department',exists(select 1 from information_schema.columns where table_schema='public' and table_name='best_department_selections' and column_name='department')
    and exists(select 1 from information_schema.columns where table_schema='public' and table_name='best_department_results' and column_name='department'),
  'all_quarter_mutations_use_advisory_lock',
    coalesce(position('pg_advisory_xact_lock' in pg_get_functiondef('public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text)'::regprocedure))>0,false)
    and coalesce(position('pg_advisory_xact_lock' in pg_get_functiondef('public.best_department_select(date,text,text)'::regprocedure))>0,false)
    and coalesce(position('pg_advisory_xact_lock' in pg_get_functiondef('public.best_department_publish(date,text,text,boolean)'::regprocedure))>0,false),
  'published_result_not_mutable_by_authenticated',not has_table_privilege('authenticated','public.best_department_results','INSERT')
    and not has_table_privilege('authenticated','public.best_department_results','UPDATE')
    and not has_table_privilege('authenticated','public.best_department_results','DELETE')
    and coalesce(position('exists(select 1 from public.best_department_results' in pg_get_functiondef('public.best_department_select(date,text,text)'::regprocedure))>0,false),
  'published_results_are_member_scoped',exists(select 1 from pg_policies where schemaname='public' and tablename='best_department_results'
      and cmd='SELECT' and roles=array['authenticated']::name[] and qual ilike '%best_department_member%' and qual ilike '%published_at%'),
  'legacy_categories_write_guarded',(select count(*)=3 and bool_and(not convalidated and pg_get_constraintdef(oid) ilike '%employee_month%')
      from pg_constraint where conname in('period_recognition_active_award_only','period_recognition_review_active_award_only','period_recognition_result_active_award_only')),
  'historical_monthly_awards_unchanged',(select unchanged from historical_match),
  'historical_snapshot_is_private',not has_table_privilege('authenticated','eba_private.recognition_legacy_award_snapshot','SELECT')
    and not has_table_privilege('anon','eba_private.recognition_legacy_award_snapshot','SELECT'),
  'employee_month_ballots_remain_private',not has_table_privilege('authenticated','public.period_employee_month_ballots','SELECT')
    and has_function_privilege('authenticated','public.period_recognition_employee_month_vote_totals(date)','EXECUTE'))
as verification;
rollback;

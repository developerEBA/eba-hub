begin;

do $$ begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('auth.users') is null
    or to_regclass('public.period_recognition_nominations') is null
    or to_regclass('public.period_recognition_reviews') is null
    or to_regclass('public.period_recognition_results') is null
    or to_regclass('public.period_employee_month_ballots') is null
    or to_regnamespace('eba_private') is null
    or not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='period_recognition_nominations' and column_name='award_type')
    or not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='period_recognition_reviews' and column_name='award_type')
    or not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='period_recognition_results' and column_name='award_type')
    or to_regprocedure('public.period_recognition_employee_month_candidates()') is null
    or to_regprocedure('public.period_recognition_employee_month_submitted()') is null
    or to_regprocedure('public.period_recognition_employee_month_vote(uuid)') is null
    or to_regprocedure('public.period_recognition_employee_month_vote_totals(date)') is null
    or to_regprocedure('public.period_recognition_winner_profiles(text,date)') is null
    or to_regprocedure('eba_private.employee_recognition_member()') is null
    or to_regprocedure('eba_private.period_recognition_management_member()') is null then
    raise exception 'Recognition award prerequisites are missing; run recognition_awards_preflight.sql';
  end if;
  if exists(select 1 from (values
      ('staff_memberships','user_id'),('staff_memberships','role'),('staff_memberships','status'),
      ('staff_department_assignments','user_id'),('staff_department_assignments','department'),
      ('period_recognition_nominations','award_type'),('period_recognition_nominations','period_start'),
      ('period_recognition_nominations','id'),('period_recognition_reviews','award_type'),
      ('period_recognition_reviews','period_start'),('period_recognition_results','award_type'),
      ('period_recognition_results','period_start'),('period_employee_month_ballots','period_start'),
      ('period_employee_month_ballots','voter_id'),('period_employee_month_ballots','nominee_id'),
      ('period_employee_month_ballots','submitted_at')) as required(table_name,column_name)
    where not exists(select 1 from information_schema.columns c where c.table_schema='public'
      and c.table_name=required.table_name and c.column_name=required.column_name)) then
    raise exception 'Recognition award prerequisite columns are missing; run recognition_awards_preflight.sql';
  end if;
  if (select count(*)<>5 from information_schema.columns where table_schema='auth' and table_name='users'
      and column_name in('id','email','email_confirmed_at','deleted_at','banned_until')) then
    raise exception 'Auth user eligibility columns are missing; run recognition_awards_preflight.sql';
  end if;
  if to_regclass('public.best_department_nominations') is not null
    or to_regclass('public.best_department_reviews') is not null
    or to_regclass('public.best_department_selections') is not null
    or to_regclass('public.best_department_results') is not null
    or to_regclass('eba_private.recognition_legacy_award_snapshot') is not null then
    raise exception 'Quarterly Best Department targets already exist; do not reapply this migration';
  end if;
  if to_regprocedure('eba_private.best_department_member()') is not null
    or to_regprocedure('eba_private.best_department_management()') is not null
    or to_regprocedure('eba_private.best_department_review_pair(uuid)') is not null
    or to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is not null
    or to_regprocedure('public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text)') is not null
    or to_regprocedure('public.best_department_select(date,text,text)') is not null
    or to_regprocedure('public.best_department_selection_status(date)') is not null
    or to_regprocedure('public.best_department_publish(date,text,text,boolean)') is not null then
    raise exception 'Best Department function targets already exist; review installed objects before continuing';
  end if;
end $$;

-- Record a private checksum of every non-Employee-Month monthly row before
-- adding the write guards. This verifies historical records remain unchanged.
create table eba_private.recognition_legacy_award_snapshot (
  table_name text not null,
  award_type text not null,
  row_count bigint not null,
  row_digest text not null,
  primary key(table_name,award_type)
);
revoke all on eba_private.recognition_legacy_award_snapshot from public,anon,authenticated,service_role;
insert into eba_private.recognition_legacy_award_snapshot(table_name,award_type,row_count,row_digest)
select table_name,award_type,count(*),md5(string_agg(row_data,E'\n' order by row_data))
from (
  select 'period_recognition_nominations'::text table_name,n.award_type,to_jsonb(n)::text row_data
    from public.period_recognition_nominations n where n.award_type<>'employee_month'
  union all
  select 'period_recognition_reviews'::text,r.award_type,to_jsonb(r)::text row_data
    from public.period_recognition_reviews r where r.award_type<>'employee_month'
  union all
  select 'period_recognition_results'::text,r.award_type,to_jsonb(r)::text row_data
    from public.period_recognition_results r where r.award_type<>'employee_month'
) historical group by table_name,award_type;

-- NOT VALID preserves existing legacy rows while enforcing Employee of the
-- Month as the only writable monthly category going forward.
alter table public.period_recognition_nominations
  add constraint period_recognition_active_award_only check (award_type='employee_month') not valid;
alter table public.period_recognition_reviews
  add constraint period_recognition_review_active_award_only check (award_type='employee_month') not valid;
alter table public.period_recognition_results
  add constraint period_recognition_result_active_award_only check (award_type='employee_month') not valid;

create table public.best_department_nominations (
  id uuid primary key default gen_random_uuid(),
  quarter_start date not null check(extract(month from quarter_start) in (1,4,7,10) and extract(day from quarter_start)=1),
  department text not null check(length(btrim(department)) between 1 and 80),
  nominated_by uuid not null references auth.users(id),
  deliverables text not null check(length(btrim(deliverables)) between 1 and 2000),
  task_completion text not null check(length(btrim(task_completion)) between 1 and 2000),
  deadlines text not null check(length(btrim(deadlines)) between 1 and 2000),
  quality text not null check(length(btrim(quality)) between 1 and 2000),
  quarterly_report text not null check(length(btrim(quarterly_report)) between 1 and 2000),
  evidence_url text not null check(evidence_url ~ '^https://[^[:space:]]+$'),
  submitted_at timestamptz not null default statement_timestamp(),
  unique(quarter_start,department,nominated_by)
);
create index best_department_nominations_quarter_idx on public.best_department_nominations(quarter_start,department);

-- Multiple independent CEO/Admin reviewers can evaluate each submission.
create table public.best_department_reviews (
  id bigint generated always as identity primary key,
  nomination_id uuid not null references public.best_department_nominations(id) on delete restrict,
  reviewer_id uuid not null references auth.users(id),
  reviewer_role text not null check(reviewer_role in ('ceo','admin')),
  deliverables_score smallint not null check(deliverables_score between 1 and 5),
  task_completion_score smallint not null check(task_completion_score between 1 and 5),
  deadlines_score smallint not null check(deadlines_score between 1 and 5),
  quality_score smallint not null check(quality_score between 1 and 5),
  quarterly_report_score smallint not null check(quarterly_report_score between 1 and 5),
  evidence_notes text not null check(length(btrim(evidence_notes)) between 1 and 2000),
  reviewed_at timestamptz not null default statement_timestamp(),
  unique(nomination_id,reviewer_id)
);

-- Each currently eligible CEO/Admin gets one vote per quarter. The final
-- decision is a strict majority within each role; the two role majorities must
-- agree. No row ordering or arbitrary reviewer record determines the result.
create table public.best_department_selections (
  quarter_start date not null check(extract(month from quarter_start) in (1,4,7,10) and extract(day from quarter_start)=1),
  reviewer_id uuid not null references auth.users(id),
  reviewer_role text not null check(reviewer_role in ('ceo','admin')),
  department text check(department is null or length(btrim(department)) between 1 and 80),
  rationale text not null check(length(btrim(rationale)) between 1 and 2000),
  selected_at timestamptz not null default statement_timestamp(),
  primary key(quarter_start,reviewer_id)
);
create table public.best_department_results (
  quarter_start date primary key check(extract(month from quarter_start) in (1,4,7,10) and extract(day from quarter_start)=1),
  department text check(department is null or length(btrim(department)) between 1 and 80),
  outcome text not null check(outcome in ('winner','no_award')),
  result_label text not null check(length(btrim(result_label)) between 1 and 120),
  public_reason text not null check(length(btrim(public_reason)) between 1 and 500),
  published_by uuid not null references auth.users(id),
  published_at timestamptz not null default statement_timestamp(),
  check((outcome='winner' and department is not null) or (outcome='no_award' and department is null))
);

create function eba_private.best_department_member()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.role in ('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $$;
create function eba_private.best_department_management()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.role in ('ceo','admin') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $$;

-- This helper is intentionally declared after best_department_reviews so its
-- SQL body is validated normally against the referenced relation.
create function eba_private.best_department_review_pair(p_nomination uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select
  exists(select 1 from public.best_department_reviews ceo_review
    join public.staff_memberships ceo_membership on ceo_membership.user_id=ceo_review.reviewer_id
      and ceo_membership.role='ceo' and ceo_membership.status='active'
    join auth.users ceo_user on ceo_user.id=ceo_membership.user_id
    join public.best_department_reviews admin_review on admin_review.nomination_id=ceo_review.nomination_id
      and admin_review.reviewer_role='admin' and admin_review.reviewer_id<>ceo_review.reviewer_id
    join public.staff_memberships admin_membership on admin_membership.user_id=admin_review.reviewer_id
      and admin_membership.role='admin' and admin_membership.status='active'
    join auth.users admin_user on admin_user.id=admin_membership.user_id
    where ceo_review.nomination_id=p_nomination and ceo_review.reviewer_role='ceo'
      and lower(ceo_user.email) ~ '^[^@]+@enibrand[.]com$' and ceo_user.email_confirmed_at is not null and ceo_user.deleted_at is null
      and (ceo_user.banned_until is null or ceo_user.banned_until<=statement_timestamp())
      and lower(admin_user.email) ~ '^[^@]+@enibrand[.]com$' and admin_user.email_confirmed_at is not null and admin_user.deleted_at is null
      and (admin_user.banned_until is null or admin_user.banned_until<=statement_timestamp())) $$;
revoke all on function eba_private.best_department_member(),eba_private.best_department_management(),eba_private.best_department_review_pair(uuid) from public,anon;
grant execute on function eba_private.best_department_member(),eba_private.best_department_management(),eba_private.best_department_review_pair(uuid) to authenticated;

alter table public.best_department_nominations enable row level security;
alter table public.best_department_reviews enable row level security;
alter table public.best_department_selections enable row level security;
alter table public.best_department_results enable row level security;
revoke all on public.best_department_nominations,public.best_department_reviews,public.best_department_selections,public.best_department_results from public,anon,authenticated;
grant select on public.best_department_nominations,public.best_department_reviews,public.best_department_selections,public.best_department_results to authenticated;
grant all on public.best_department_nominations,public.best_department_reviews,public.best_department_selections,public.best_department_results to service_role;
create policy "Recognition management reads department evidence" on public.best_department_nominations for select to authenticated
  using(eba_private.best_department_management());
create policy "Management reads independent department reviews" on public.best_department_reviews for select to authenticated
  using(eba_private.best_department_management() and (reviewer_id=(select auth.uid()) or eba_private.best_department_review_pair(nomination_id)));
create policy "Management reads department selections" on public.best_department_selections for select to authenticated
  using(eba_private.best_department_management());
create policy "Active members read published department results" on public.best_department_results for select to authenticated
  using(published_at is not null and eba_private.best_department_member());
create policy "Management reads unpublished department results" on public.best_department_results for select to authenticated
  using(eba_private.best_department_management());

create function public.best_department_nominate(
  p_quarter_start date,p_department text,p_deliverables text,p_task_completion text,p_deadlines text,
  p_quality text,p_quarterly_report text,p_evidence_url text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare person uuid:=(select auth.uid()); member_role text; current_quarter date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date;
  existing public.best_department_nominations%rowtype; created uuid;
begin
  if not eba_private.best_department_member() then raise insufficient_privilege; end if;
  if p_quarter_start is distinct from current_quarter or p_department is null or length(btrim(p_department)) not between 1 and 80
    or p_deliverables is null or length(btrim(p_deliverables)) not between 1 and 2000
    or p_task_completion is null or length(btrim(p_task_completion)) not between 1 and 2000
    or p_deadlines is null or length(btrim(p_deadlines)) not between 1 and 2000
    or p_quality is null or length(btrim(p_quality)) not between 1 and 2000
    or p_quarterly_report is null or length(btrim(p_quarterly_report)) not between 1 and 2000
    or p_evidence_url is null or length(p_evidence_url)>2048 or p_evidence_url !~ '^https://[^[:space:]]+$'
    or split_part(split_part(p_evidence_url,'://',2),'/',1) ~ '@' then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended('best_department:'||p_quarter_start::text,0));
  if not eba_private.best_department_member() then raise insufficient_privilege; end if;
  select m.role into member_role from public.staff_memberships m where m.user_id=person and m.status='active';
  if member_role not in ('ceo','admin') and not exists(select 1 from public.staff_department_assignments a where a.user_id=person and a.department=btrim(p_department)) then
    raise insufficient_privilege using message='Nominate only a department assigned to your active account';
  end if;
  if not exists(select 1 from public.staff_department_assignments a join public.staff_memberships m on m.user_id=a.user_id and m.status='active' where a.department=btrim(p_department)) then
    raise invalid_parameter_value using message='Department is unavailable';
  end if;
  select * into existing from public.best_department_nominations n where n.quarter_start=p_quarter_start and n.department=btrim(p_department) and n.nominated_by=person for update;
  if found then
    if existing.deliverables=btrim(p_deliverables) and existing.task_completion=btrim(p_task_completion)
      and existing.deadlines=btrim(p_deadlines) and existing.quality=btrim(p_quality)
      and existing.quarterly_report=btrim(p_quarterly_report) and existing.evidence_url=p_evidence_url then return existing.id; end if;
    raise unique_violation using message='A nomination for this department and quarter already exists';
  end if;
  insert into public.best_department_nominations(quarter_start,department,nominated_by,deliverables,task_completion,deadlines,quality,quarterly_report,evidence_url)
  values(p_quarter_start,btrim(p_department),person,btrim(p_deliverables),btrim(p_task_completion),btrim(p_deadlines),btrim(p_quality),btrim(p_quarterly_report),p_evidence_url)
  returning id into created;
  return created;
end $$;

create function public.best_department_review(
  p_nomination_id uuid,p_deliverables_score smallint,p_task_completion_score smallint,p_deadlines_score smallint,
  p_quality_score smallint,p_quarterly_report_score smallint,p_evidence_notes text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare person uuid:=(select auth.uid()); reviewer_role text; q date; current_q date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if not eba_private.best_department_management() then raise insufficient_privilege; end if;
  select m.role,n.quarter_start into reviewer_role,q from public.staff_memberships m
    join public.best_department_nominations n on n.id=p_nomination_id where m.user_id=person and m.status='active' and m.role in('ceo','admin');
  if not found or q>=current_q then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('best_department:'||q::text,0));
  if not eba_private.best_department_management() or exists(select 1 from public.best_department_results r where r.quarter_start=q) then return false; end if;
  select m.role into reviewer_role from public.staff_memberships m where m.user_id=person and m.status='active' and m.role in('ceo','admin');
  if not found or p_deliverables_score not between 1 and 5 or p_task_completion_score not between 1 and 5
    or p_deadlines_score not between 1 and 5 or p_quality_score not between 1 and 5
    or p_quarterly_report_score not between 1 and 5 or p_evidence_notes is null or length(btrim(p_evidence_notes)) not between 1 and 2000 then return false; end if;
  insert into public.best_department_reviews(nomination_id,reviewer_id,reviewer_role,deliverables_score,task_completion_score,
    deadlines_score,quality_score,quarterly_report_score,evidence_notes)
  values(p_nomination_id,person,reviewer_role,p_deliverables_score,p_task_completion_score,p_deadlines_score,p_quality_score,p_quarterly_report_score,btrim(p_evidence_notes))
  on conflict(nomination_id,reviewer_id) do update set reviewer_role=excluded.reviewer_role,deliverables_score=excluded.deliverables_score,
    task_completion_score=excluded.task_completion_score,deadlines_score=excluded.deadlines_score,quality_score=excluded.quality_score,
    quarterly_report_score=excluded.quarterly_report_score,evidence_notes=excluded.evidence_notes,reviewed_at=statement_timestamp();
  return true;
end $$;

create function public.best_department_selection_status(p_quarter_start date)
returns table(ceo_eligible bigint,admin_eligible bigint,ceo_submitted bigint,admin_submitted bigint,
  ceo_department text,admin_department text,ceo_has_majority boolean,admin_has_majority boolean,agreed boolean)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not eba_private.best_department_management() then raise insufficient_privilege; end if;
  if p_quarter_start is null or extract(month from p_quarter_start) not in (1,4,7,10) or extract(day from p_quarter_start)<>1 then return; end if;
  return query
  with eligible as (
    select m.user_id,m.role from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.role in('ceo','admin') and m.status='active' and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
  ), totals as (
    select count(*) filter(where e.role='ceo')::bigint ceo_count,count(*) filter(where e.role='admin')::bigint admin_count from eligible e
  ), votes as (
    select e.role,s.department,count(*)::bigint vote_count from eligible e
      join public.best_department_selections s on s.reviewer_id=e.user_id and s.reviewer_role=e.role and s.quarter_start=p_quarter_start
    group by e.role,s.department
  ), qualified as (
    select v.role,v.department from votes v cross join totals t
    where (v.role='ceo' and v.vote_count*2>t.ceo_count) or (v.role='admin' and v.vote_count*2>t.admin_count)
  ), choice as (
    select count(*) filter(where q.role='ceo')::bigint ceo_choices,
      count(*) filter(where q.role='admin')::bigint admin_choices,
      max(q.department) filter(where q.role='ceo') ceo_choice,
      max(q.department) filter(where q.role='admin') admin_choice from qualified q
  ), submitted as (
    select count(*) filter(where e.role='ceo' and s.reviewer_id is not null)::bigint ceo_count,
      count(*) filter(where e.role='admin' and s.reviewer_id is not null)::bigint admin_count
    from eligible e left join public.best_department_selections s on s.reviewer_id=e.user_id
      and s.reviewer_role=e.role and s.quarter_start=p_quarter_start
  )
  select t.ceo_count,t.admin_count,submitted.ceo_count,submitted.admin_count,choice.ceo_choice,choice.admin_choice,
    choice.ceo_choices=1,choice.admin_choices=1,
    choice.ceo_choices=1 and choice.admin_choices=1 and choice.ceo_choice is not distinct from choice.admin_choice
  from totals t cross join submitted cross join choice;
end $$;

create function public.best_department_select(p_quarter_start date,p_department text,p_rationale text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare person uuid:=(select auth.uid()); reviewer_role text; current_q date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if not eba_private.best_department_management() then raise insufficient_privilege; end if;
  if p_quarter_start is null or extract(month from p_quarter_start) not in (1,4,7,10) or extract(day from p_quarter_start)<>1
    or p_quarter_start>=current_q or (p_department is not null and length(btrim(p_department)) not between 1 and 80)
    or p_rationale is null or length(btrim(p_rationale)) not between 1 and 2000 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('best_department:'||p_quarter_start::text,0));
  if not eba_private.best_department_management() or exists(select 1 from public.best_department_results r where r.quarter_start=p_quarter_start) then return false; end if;
  select m.role into reviewer_role from public.staff_memberships m where m.user_id=person and m.status='active' and m.role in('ceo','admin');
  if not found then return false; end if;
  if p_department is not null and not exists(select 1 from public.best_department_nominations n where n.quarter_start=p_quarter_start and n.department=btrim(p_department)) then return false; end if;
  if exists(select 1 from public.best_department_nominations n where n.quarter_start=p_quarter_start and not eba_private.best_department_review_pair(n.id)) then return false; end if;
  insert into public.best_department_selections(quarter_start,reviewer_id,reviewer_role,department,rationale)
  values(p_quarter_start,person,reviewer_role,nullif(btrim(p_department),''),btrim(p_rationale))
  on conflict(quarter_start,reviewer_id) do update set reviewer_role=excluded.reviewer_role,department=excluded.department,
    rationale=excluded.rationale,selected_at=statement_timestamp();
  return true;
end $$;

create function public.best_department_publish(p_quarter_start date,p_department text,p_public_reason text,p_confirm boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare person uuid:=(select auth.uid()); current_q date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date;
  status record; label text;
begin
  if not eba_private.best_department_management() then raise insufficient_privilege; end if;
  if p_confirm is distinct from true or p_quarter_start is null or extract(month from p_quarter_start) not in (1,4,7,10)
    or extract(day from p_quarter_start)<>1 or p_quarter_start>=current_q
    or (p_department is not null and length(btrim(p_department)) not between 1 and 80)
    or p_public_reason is null or length(btrim(p_public_reason)) not between 1 and 500 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('best_department:'||p_quarter_start::text,0));
  if not eba_private.best_department_management() or exists(select 1 from public.best_department_results r where r.quarter_start=p_quarter_start) then return false; end if;
  if exists(select 1 from public.best_department_nominations n where n.quarter_start=p_quarter_start and not eba_private.best_department_review_pair(n.id)) then return false; end if;
  select * into status from public.best_department_selection_status(p_quarter_start);
  if not found or not status.agreed or status.ceo_department is distinct from status.admin_department
    or status.ceo_department is distinct from nullif(btrim(p_department),'') then return false; end if;
  if p_department is null then label:='No award published'; else label:=btrim(p_department); end if;
  insert into public.best_department_results(quarter_start,department,outcome,result_label,public_reason,published_by)
  values(p_quarter_start,nullif(btrim(p_department),''),case when p_department is null then 'no_award' else 'winner' end,label,btrim(p_public_reason),person);
  return true;
end $$;

revoke all on function public.best_department_nominate(date,text,text,text,text,text,text,text),
  public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text),
  public.best_department_select(date,text,text),public.best_department_selection_status(date),
  public.best_department_publish(date,text,text,boolean) from public,anon;
grant execute on function public.best_department_nominate(date,text,text,text,text,text,text,text),
  public.best_department_review(uuid,smallint,smallint,smallint,smallint,smallint,text),
  public.best_department_select(date,text,text),public.best_department_selection_status(date),
  public.best_department_publish(date,text,text,boolean) to authenticated;

notify pgrst,'reload schema';
commit;

begin;

do $$ begin
  if to_regclass('public.staff_memberships') is null or to_regclass('auth.users') is null
    or to_regclass('public.period_recognition_results') is null
    or to_regprocedure('eba_private.employee_recognition_member()') is null
    or to_regprocedure('eba_private.period_recognition_management_member()') is null
    or not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='staff_memberships' and column_name in ('user_id','role','status') group by table_schema,table_name having count(*)=3)
  then raise exception 'Employee Month ballot prerequisites are missing; run the read-only preflight first'; end if;
end $$;

create table public.period_employee_month_ballots (
  period_start date not null check(extract(day from period_start)=1),
  voter_id uuid not null references auth.users(id) on delete cascade,
  nominee_id uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz not null default statement_timestamp(),
  primary key(period_start,voter_id)
);
create index period_employee_month_ballots_totals on public.period_employee_month_ballots(period_start,nominee_id);
alter table public.period_employee_month_ballots enable row level security;
revoke all on public.period_employee_month_ballots from public,anon;
revoke all on public.period_employee_month_ballots from authenticated;
grant all on public.period_employee_month_ballots to service_role;

create or replace function public.period_recognition_employee_month_candidates()
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path=''
as $$
 select m.user_id,left(coalesce(nullif(btrim(cp.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
   nullif(btrim(u.raw_user_meta_data->>'name'),''),split_part(u.email,'@',1)),120)
 from public.staff_memberships m join auth.users u on u.id=m.user_id
 left join public.connect_profiles cp on cp.user_id=m.user_id
 where eba_private.employee_recognition_member() and m.role='staff' and m.status='active'
  and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=statement_timestamp())
 order by 2,1
$$;

create or replace function public.period_recognition_employee_month_submitted()
returns boolean language plpgsql stable security definer set search_path=''
as $$ declare person uuid:=(select auth.uid()); period date:=date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
 if not eba_private.employee_recognition_member() then raise insufficient_privilege; end if;
 return exists(select 1 from public.period_employee_month_ballots b where b.period_start=period and b.voter_id=person);
end $$;

create or replace function public.period_recognition_employee_month_vote(p_nominee uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare person uuid:=(select auth.uid()); period date:=date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
 if not eba_private.employee_recognition_member() then raise insufficient_privilege; end if;
 if p_nominee is null or not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
   where m.user_id=p_nominee and m.role='staff' and m.status='active' and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())) then return false; end if;
 insert into public.period_employee_month_ballots(period_start,voter_id,nominee_id) values(period,person,p_nominee)
 on conflict(period_start,voter_id) do nothing;
 return found;
end $$;

create or replace function public.period_recognition_employee_month_vote_totals(p_period date)
returns table(nominee_id uuid,vote_count bigint)
language plpgsql stable security definer set search_path=''
as $$ begin
 if not eba_private.period_recognition_management_member() then raise insufficient_privilege; end if;
 if p_period is null or extract(day from p_period)<>1 then return; end if;
 return query select b.nominee_id,count(*) from public.period_employee_month_ballots b
 where b.period_start=p_period group by b.nominee_id order by count(*) desc,b.nominee_id;
end $$;

revoke all on function public.period_recognition_employee_month_candidates(),public.period_recognition_employee_month_submitted(),
 public.period_recognition_employee_month_vote(uuid),public.period_recognition_employee_month_vote_totals(date) from public,anon;
grant execute on function public.period_recognition_employee_month_candidates(),public.period_recognition_employee_month_submitted(),
 public.period_recognition_employee_month_vote(uuid) to authenticated;
grant execute on function public.period_recognition_employee_month_vote_totals(date) to authenticated;

notify pgrst,'reload schema';
commit;

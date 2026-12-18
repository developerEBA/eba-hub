begin;

do $$ begin
  if to_regclass('public.period_recognition_results') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.period_recognition_nominations') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)') is null
    or to_regclass('public.period_recognition_reviews') is null
    or to_regprocedure('eba_private.period_recognition_both_reviews(text,date)') is null
    or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='period_recognition_results'
      and column_name in ('award_type','published_at') group by table_schema,table_name having count(*)=2)
  then raise exception 'Employee of the Month result prerequisites are missing; run the read-only preflight first'; end if;
end $$;

create or replace function eba_private.employee_recognition_member()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $$;
revoke all on function eba_private.employee_recognition_member() from public,anon;
grant execute on function eba_private.employee_recognition_member() to authenticated,service_role;

create or replace function eba_private.period_recognition_management_member()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.role in ('ceo','admin') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $$;
revoke all on function eba_private.period_recognition_management_member() from public,anon;
grant execute on function eba_private.period_recognition_management_member() to authenticated,service_role;

-- `hub_is_active()` was broadened for Connect; it no longer means executive.
-- Narrow the old permissive result policy before adding Employee Month access.
drop policy if exists "Active executives read published period recognition" on public.period_recognition_results;
create policy "Active executives read published period recognition" on public.period_recognition_results
for select to authenticated using (eba_private.period_recognition_management_member());

drop policy if exists "Employees read published Employee of the Month result" on public.period_recognition_results;
create policy "Employees read published Employee of the Month result" on public.period_recognition_results
for select to authenticated using (award_type='employee_month' and published_at is not null
  and eba_private.employee_recognition_member());

-- Connect's active-member helper also admits HODs and Employees. Keep
-- unpublished nominations and individual executive reviews restricted.
drop policy if exists "Active executives read period recognition nominations" on public.period_recognition_nominations;
create policy "Active executives read period recognition nominations" on public.period_recognition_nominations
for select to authenticated using (eba_private.period_recognition_management_member());
drop policy if exists "Reviewers see own period review until both submit" on public.period_recognition_reviews;
create policy "Reviewers see own period review until both submit" on public.period_recognition_reviews
for select to authenticated using (eba_private.period_recognition_management_member() and
  (reviewer_id=(select auth.uid()) or eba_private.period_recognition_both_reviews(award_type,period_start)));

do $$ declare definition text; updated text; old text; replacement text;
begin
 definition:=pg_get_functiondef('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'::regprocedure);
 old:='if not eba_private.hub_is_active() then raise insufficient_privilege; end if;';
 replacement:='if not eba_private.period_recognition_management_member() then raise insufficient_privilege; end if;';
 if position(old in definition)=0 then raise exception 'Expected recognition management authorization was not found'; end if;
 updated:=replace(definition,old,replacement);
 execute updated;
end $$;

create or replace function public.period_recognition_winner_profiles(p_award_type text,p_period_start date)
returns table(user_id uuid,display_name text,avatar_path text,departments text[])
language sql stable security definer set search_path=''
as $$
 select m.user_id,
   left(coalesce(nullif(btrim(cp.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
     nullif(btrim(u.raw_user_meta_data->>'name'),''),split_part(u.email,'@',1)),120),
   case when cp.avatar_url ~ '^/account/profile/photo/[0-9a-f-]{36}$' then cp.avatar_url else null end,
   coalesce(array_agg(distinct a.department order by a.department) filter(where a.department is not null),array[]::text[])
 from public.period_recognition_results r
 join public.period_recognition_nominations n on n.id=r.nomination_id and n.award_type=r.award_type and n.period_start=r.period_start
 cross join lateral unnest(n.contributor_ids) c(user_id)
 join public.staff_memberships m on m.user_id=c.user_id and m.status='active' and m.role='staff'
 join auth.users u on u.id=m.user_id and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
 left join public.connect_profiles cp on cp.user_id=m.user_id
 left join public.staff_department_assignments a on a.user_id=m.user_id
 where p_award_type='employee_month' and r.award_type='employee_month' and r.period_start=p_period_start and r.outcome='winner'
   and (eba_private.period_recognition_management_member()
     or (r.published_at is not null and (eba_private.employee_recognition_member()
       or eba_private.hod_dashboard_member((select auth.uid())))))
 group by m.user_id,cp.display_name,cp.avatar_url,u.raw_user_meta_data,u.email
 order by display_name,user_id
$$;
revoke all on function public.period_recognition_winner_profiles(text,date) from public,anon;
grant execute on function public.period_recognition_winner_profiles(text,date) to authenticated;

commit;

begin;

do $$ begin
  if to_regclass('public.period_employee_month_ballots') is null
    or to_regprocedure('public.period_recognition_hod_employee_month_candidates()') is null
    or to_regprocedure('public.period_recognition_hod_employee_month_vote(uuid)') is null
    or to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') is null
    or to_regprocedure('eba_private.period_recognition_management_member()') is null
    or to_regprocedure('eba_private.hod_employee_month_voter()') is null then
    raise exception 'Employee Month scope prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

create or replace function public.period_recognition_hod_employee_month_candidates()
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path='' as $$
  select m.user_id,left(coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
    nullif(btrim(u.raw_user_meta_data->>'name'),''),split_part(u.email,'@',1)),120)
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  left join public.connect_profiles p on p.user_id=m.user_id
  where eba_private.hod_employee_month_voter() and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by 2,1
$$;

create or replace function public.period_recognition_hod_employee_month_vote(p_nominee uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); period date:=date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if not eba_private.hod_employee_month_voter() then raise insufficient_privilege; end if;
  if p_nominee is null or not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_nominee and m.role='staff' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) then return false; end if;
  insert into public.period_employee_month_ballots(period_start,voter_id,nominee_id)
    values(period,person,p_nominee) on conflict(period_start,voter_id) do nothing;
  return found;
end $$;

drop policy if exists "Active CEO and Admin read Employee Month ballots" on public.period_employee_month_ballots;
revoke select on public.period_employee_month_ballots from public,anon,authenticated;

-- Keep 20261217001300's CEO/Admin publication permissions unchanged. This
-- migration adjusts voting scope only and does not rewrite the publisher RPC.

notify pgrst,'reload schema';
commit;

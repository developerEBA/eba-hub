-- Rollback-only behavioral regression for private Employee Month ballots.
-- Run only in a disposable local Supabase database after 20261217001200.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('f2000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ballot-ceo@enibrand.com','',statement_timestamp(),'{}','{}',statement_timestamp(),statement_timestamp()),
 ('f2000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ballot-admin@enibrand.com','',statement_timestamp(),'{}','{}',statement_timestamp(),statement_timestamp()),
 ('f2000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000000','authenticated','authenticated','ballot-voter@enibrand.com','',statement_timestamp(),'{}','{}',statement_timestamp(),statement_timestamp()),
 ('f2000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000000','authenticated','authenticated','ballot-nominee@enibrand.com','',statement_timestamp(),'{}','{}',statement_timestamp(),statement_timestamp()) on conflict(id) do nothing;
insert into public.staff_memberships(user_id,role,status) values
 ('f2000000-0000-4000-8000-000000000001','ceo','active'),
 ('f2000000-0000-4000-8000-000000000002','admin','active'),
 ('f2000000-0000-4000-8000-000000000003','staff','active'),
 ('f2000000-0000-4000-8000-000000000004','staff','active')
on conflict(user_id) do update set role=excluded.role,status=excluded.status;
insert into public.period_employee_month_ballots(period_start,voter_id,nominee_id)
values (date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date,
 'f2000000-0000-4000-8000-000000000003','f2000000-0000-4000-8000-000000000004')
on conflict(period_start,voter_id) do update set nominee_id=excluded.nominee_id;

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
do $$ declare n bigint; begin
  if has_table_privilege('anon','public.period_employee_month_ballots','select')
     or has_table_privilege('authenticated','public.period_employee_month_ballots','select') then
    raise exception 'FAIL: browser roles can select individual ballots';
  end if;
  if not has_table_privilege('service_role','public.period_employee_month_ballots','select') then
    raise exception 'FAIL: service_role lost ballot access';
  end if;

  perform set_config('request.jwt.claim.sub','f2000000-0000-4000-8000-000000000003',true);
  perform set_config('request.jwt.claims','{"sub":"f2000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
  begin
    execute 'select count(*) from public.period_employee_month_ballots';
    raise exception 'FAIL: Employee selected individual ballots';
  exception when insufficient_privilege then null; end;
  if not public.period_recognition_employee_month_submitted() then
    raise exception 'FAIL: Employee submission-state SECURITY DEFINER RPC lost access';
  end if;
  begin
    perform * from public.period_recognition_employee_month_vote_totals(date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date);
    raise exception 'FAIL: Employee obtained management-only aggregate totals';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub','f2000000-0000-4000-8000-000000000001',true);
  perform set_config('request.jwt.claims','{"sub":"f2000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
  select coalesce(sum(vote_count),0) into n from public.period_recognition_employee_month_vote_totals(date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date);
  if n<>1 then raise exception 'FAIL: CEO could not obtain the authorized aggregate total'; end if;

  perform set_config('request.jwt.claim.sub','f2000000-0000-4000-8000-000000000002',true);
  perform set_config('request.jwt.claims','{"sub":"f2000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
  select coalesce(sum(vote_count),0) into n from public.period_recognition_employee_month_vote_totals(date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date);
  if n<>1 then raise exception 'FAIL: Admin could not obtain the authorized aggregate total'; end if;
  raise notice 'PASS: private ballot rows, Employee state RPC, and CEO/Admin-only aggregate totals';
end $$;
rollback;

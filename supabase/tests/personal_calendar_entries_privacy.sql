-- Execute only in a disposable local Supabase database after 20261218001000.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('c1000000-0000-4000-8000-000000000001','authenticated','authenticated','private-owner@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c1000000-0000-4000-8000-000000000002','authenticated','authenticated','private-other@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c1000000-0000-4000-8000-000000000003','authenticated','authenticated','private-ceo@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c1000000-0000-4000-8000-000000000004','authenticated','authenticated','private-admin@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c1000000-0000-4000-8000-000000000005','authenticated','authenticated','private-hod@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('c1000000-0000-4000-8000-000000000001','staff','active'),('c1000000-0000-4000-8000-000000000002','staff','active'),
 ('c1000000-0000-4000-8000-000000000003','ceo','active'),('c1000000-0000-4000-8000-000000000004','admin','active'),('c1000000-0000-4000-8000-000000000005','hod','active');
insert into public.staff_department_assignments(user_id,department) values('c1000000-0000-4000-8000-000000000005','communications');

set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
insert into public.personal_calendar_entries(owner_id,request_id,title,starts_at,ends_at)
values('c1000000-0000-4000-8000-000000000001','c1100000-0000-4000-8000-000000000001','Owner private entry',statement_timestamp()+interval '1 day',statement_timestamp()+interval '1 day 1 hour');
do $$ begin
 if (select count(*) from public.personal_calendar_entries)<>1 then raise exception 'Owner must read own private entry'; end if;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000005',true);
insert into public.personal_calendar_entries(owner_id,request_id,title,starts_at,ends_at)
values('c1000000-0000-4000-8000-000000000005','c1100000-0000-4000-8000-000000000005','HOD private entry',statement_timestamp()+interval '2 days',statement_timestamp()+interval '2 days 1 hour');
do $$ begin if (select count(*) from public.personal_calendar_entries)<>1 then raise exception 'HOD must create and read own private entry only'; end if; end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.personal_calendar_entries)<>0 then raise exception 'Other Employee must not read private entry'; end if;
 update public.personal_calendar_entries set title='changed by other';
 if found then raise exception 'Other Employee must not update private entry'; end if;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000003',true);
do $$ begin if (select count(*) from public.personal_calendar_entries)<>0 then raise exception 'CEO must not read Employee private entry'; end if; end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000004',true);
do $$ begin if (select count(*) from public.personal_calendar_entries)<>0 then raise exception 'Admin must not read Employee private entry'; end if; end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000005',true);
do $$ begin if (select count(*) from public.personal_calendar_entries)<>0 then raise exception 'HOD must not read another user private entry'; end if; end $$;
reset role;
do $$ begin
 if exists(select 1 from public.personal_calendar_entries where owner_id='c1000000-0000-4000-8000-000000000001' and title<>'Owner private entry') then raise exception 'Cross-account update changed owner entry'; end if;
 if exists(select 1 from public.calendar_occurrences where title='Owner private entry') then raise exception 'Personal entry leaked into company meetings'; end if;
 raise notice 'PASS: owner read/write works; other Employee, HOD, CEO and Admin cannot read or mutate private entry';
end $$;
rollback;

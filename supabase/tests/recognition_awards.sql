-- Disposable Supabase regression for 20261218001500.
-- Before applying the migration in the disposable database, seed at least one
-- legacy monthly award row in each relevant table to exercise the historical
-- checksum preservation assertion. Run this script after installation.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('c6100000-0000-4000-8000-000000000001','authenticated','authenticated','award-ceo@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000002','authenticated','authenticated','award-admin-a@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000003','authenticated','authenticated','award-admin-b@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000004','authenticated','authenticated','award-admin-c@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000005','authenticated','authenticated','award-hod@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000006','authenticated','authenticated','award-employee-a@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000007','authenticated','authenticated','award-employee-b@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c6100000-0000-4000-8000-000000000008','authenticated','authenticated','award-ceo-b@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('c6100000-0000-4000-8000-000000000001','ceo','active'),
 ('c6100000-0000-4000-8000-000000000002','admin','active'),
 ('c6100000-0000-4000-8000-000000000003','admin','active'),
 ('c6100000-0000-4000-8000-000000000004','admin','active'),
 ('c6100000-0000-4000-8000-000000000005','hod','active'),
 ('c6100000-0000-4000-8000-000000000006','staff','active'),
 ('c6100000-0000-4000-8000-000000000007','staff','active'),
 ('c6100000-0000-4000-8000-000000000008','ceo','active');
insert into public.staff_department_assignments(user_id,department) values
 ('c6100000-0000-4000-8000-000000000005','graphics'),
 ('c6100000-0000-4000-8000-000000000006','graphics'),
 ('c6100000-0000-4000-8000-000000000007','graphics'),
 ('c6100000-0000-4000-8000-000000000007','marketing');

-- Current-quarter eligibility and multiple independent nominations for one department.
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000006',true);
do $$ declare q date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date; n1 uuid; n2 uuid; denied boolean:=false; begin
  if not eba_private.best_department_member() then raise exception 'active Employee lacks award access'; end if;
  n1:=public.best_department_nominate(q,'graphics','Employee A deliverables','Task records','Due dates','Work samples','Quarter report','https://evidence.example/a');
  n2:=public.best_department_nominate(q,'graphics','Employee A deliverables','Task records','Due dates','Work samples','Quarter report','https://evidence.example/a');
  if n1 is distinct from n2 then raise exception 'same person created duplicate department nominations instead of idempotent retry'; end if;
  begin perform public.best_department_nominate(q,'marketing','Wrong department','Tasks','Dates','Quality','Report','https://evidence.example/no');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Employee nominated a department outside current assignment'; end if;
  denied:=false;
  begin perform public.best_department_nominate((q-interval '3 months')::date,'graphics','Closed quarter','Tasks','Dates','Quality','Report','https://evidence.example/old');
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'Employee nomination was accepted outside the open quarter'; end if;
  if (select count(*) from public.best_department_nominations)<>0 then raise exception 'Employee read restricted nomination evidence'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000005',true);
do $$ declare q date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date; begin
  perform public.best_department_nominate(q,'graphics','HOD deliverables','Completed tasks','Deadline records','Reviewed quality','Quarter report','https://evidence.example/hod');
end $$;
reset role;

-- Seed closed-quarter evidence from two nominators for Graphics and one for Marketing.
set local role service_role;
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  insert into public.best_department_nominations(quarter_start,department,nominated_by,deliverables,task_completion,deadlines,quality,quarterly_report,evidence_url) values
   (q,'graphics','c6100000-0000-4000-8000-000000000005','HOD Graphics outputs','Plan completion','Delivery log','Approved samples','Quarterly report','https://evidence.example/g1'),
   (q,'graphics','c6100000-0000-4000-8000-000000000006','Employee Graphics outputs','Task completion','Due-date log','Reviewed files','Quarterly report','https://evidence.example/g2'),
   (q,'marketing','c6100000-0000-4000-8000-000000000007','Marketing outputs','Task completion','Due-date log','Reviewed campaign','Quarterly report','https://evidence.example/m1');
end $$;
reset role;

-- CEO and one Admin review every evidence submission. Different individual
-- accounts may cast the Admin role's quarterly selection votes.
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000001',true);
do $$ declare n record; q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; denied boolean:=false; begin
  if (select count(*) from public.best_department_nominations where quarter_start=q and department='graphics')<>2 then raise exception 'multiple nominations for a department were not retained'; end if;
  for n in select id from public.best_department_nominations where quarter_start=q loop
    if not public.best_department_review(n.id,5,4,4,5,4,'CEO reviewed the submitted supporting evidence.') then raise exception 'CEO review did not save'; end if;
  end loop;
  if (select ceo_eligible from public.best_department_selection_status(q))<>2 then raise exception 'multiple CEO accounts were not included in quorum'; end if;
  if (select admin_eligible from public.best_department_selection_status(q))<>3 then raise exception 'multiple Admin accounts were not included in quorum'; end if;
  begin perform public.best_department_selection_status(q); exception when insufficient_privilege then denied:=true; end;
  if denied then raise exception 'authorized CEO could not view selection status'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000008',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  if not public.best_department_select(q,'graphics','CEO B independently selects Graphics.') then raise exception 'second CEO selection failed'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000002',true);
do $$ declare n record; q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  for n in select id from public.best_department_nominations where quarter_start=q loop
    if not public.best_department_review(n.id,4,5,4,4,5,'Admin A reviewed the evidence.') then raise exception 'Admin review did not save'; end if;
  end loop;
end $$;
reset role;

-- Role majorities disagree: CEO selects Graphics; two of three Admins select Marketing.
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000001',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  if not public.best_department_select(q,'graphics','CEO selects Graphics based on the evidence.') then raise exception 'CEO selection failed'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000002',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  if not public.best_department_select(q,'marketing','Admin A selects Marketing.') then raise exception 'Admin A selection failed'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000003',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  if not public.best_department_select(q,'marketing','Admin B selects Marketing.') then raise exception 'Admin B selection failed'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000004',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; s record; denied boolean:=false; begin
  if not public.best_department_select(q,'graphics','Admin C selects Graphics.') then raise exception 'Admin C selection failed'; end if;
  select * into s from public.best_department_selection_status(q);
  if not s.admin_has_majority or not s.ceo_has_majority or s.agreed then raise exception 'role-majority disagreement was not detected'; end if;
  if public.best_department_publish(q,'graphics','Disagreement must not publish.',true) then raise exception 'disagreeing majorities published'; end if;
  if (select count(*) from public.best_department_reviews where nomination_id in(select id from public.best_department_nominations where quarter_start=q))<6 then raise exception 'supporting reviews were not consolidated for management'; end if;
  if public.best_department_select(q,'marketing','Admin C changes selection to Marketing.') is distinct from true then raise exception 'Admin C could not update own vote before publication'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000001',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; begin
  if not public.best_department_select(q,'marketing','CEO A updates to the Admin majority.') then raise exception 'CEO A could not update selection'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000008',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; s record; begin
  if not public.best_department_select(q,'marketing','CEO B updates to the Admin majority.') then raise exception 'CEO B could not update selection'; end if;
  select * into s from public.best_department_selection_status(q);
  if not s.agreed or s.ceo_department is distinct from s.admin_department then raise exception 'matching role majorities were not recognized'; end if;
  if not public.best_department_publish(q,'marketing','Marketing led the agreed quarterly evidence review.',true) then raise exception 'agreed quarterly result did not publish'; end if;
  if public.best_department_select(q,'graphics','Post-publication changes are forbidden.') then raise exception 'selection changed after publication'; end if;
  if public.best_department_publish(q,'graphics','Post-publication result change is forbidden.',true) then raise exception 'result changed after publication'; end if;
end $$;
reset role;

-- Employees/HODs can read published results but not evidence, reviews, selections,
-- private monthly ballots or management vote totals.
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000006',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; denied boolean:=false; begin
  if (select count(*) from public.best_department_results where quarter_start=q and published_at is not null)<>1 then raise exception 'Employee cannot read published result'; end if;
  if (select count(*) from public.best_department_nominations)<>0 or (select count(*) from public.best_department_reviews)<>0 or (select count(*) from public.best_department_selections)<>0 then raise exception 'Employee accessed restricted award evidence'; end if;
  begin perform public.best_department_selection_status(q); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Employee accessed management selection status'; end if;
  denied:=false;
  begin perform (select count(*) from public.period_employee_month_ballots); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Employee selected private ballots'; end if;
  denied:=false;
  begin perform public.period_recognition_employee_month_vote_totals(date_trunc('month',statement_timestamp())::date); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Employee accessed management ballot totals'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6100000-0000-4000-8000-000000000005',true);
do $$ declare q date:=(date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date-interval '3 months')::date; denied boolean:=false; begin
  if (select count(*) from public.best_department_results where quarter_start=q and published_at is not null)<>1 then raise exception 'HOD cannot read published result'; end if;
  if (select count(*) from public.best_department_nominations)<>0 or (select count(*) from public.best_department_reviews)<>0 or (select count(*) from public.best_department_selections)<>0 then raise exception 'HOD accessed restricted award evidence'; end if;
  begin perform public.best_department_selection_status(q); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'HOD accessed management selection status'; end if;
end $$;
reset role;

-- A digest comparison verifies non-EOM historical rows still match the migration snapshot.
do $$ begin
  if (select count(*) from eba_private.recognition_legacy_award_snapshot)<3 then raise exception 'historical fixture did not seed legacy awards across all monthly tables'; end if;
  if exists(
    with current_legacy as (
      select table_name,award_type,count(*)::bigint row_count,md5(string_agg(row_data,E'\n' order by row_data)) row_digest
      from (
        select 'period_recognition_nominations'::text table_name,n.award_type,to_jsonb(n)::text row_data from public.period_recognition_nominations n where n.award_type<>'employee_month'
        union all select 'period_recognition_reviews'::text,r.award_type,to_jsonb(r)::text from public.period_recognition_reviews r where r.award_type<>'employee_month'
        union all select 'period_recognition_results'::text,r.award_type,to_jsonb(r)::text from public.period_recognition_results r where r.award_type<>'employee_month'
      ) rows group by table_name,award_type
    ) select 1 from eba_private.recognition_legacy_award_snapshot s full join current_legacy c
      on c.table_name=s.table_name and c.award_type=s.award_type
      where s.row_count is distinct from c.row_count or s.row_digest is distinct from c.row_digest
  ) then raise exception 'historical monthly award rows differ from their pre-migration snapshot'; end if;
end $$;
raise notice 'PASS: role-majority quorum, multi-nomination department evidence, disagreement lockout, published result, ballot privacy and historical-row checks';
rollback;

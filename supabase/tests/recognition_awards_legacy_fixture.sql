-- Run in a disposable baseline database before applying 20261218001500.
-- Seeds one historical teamwork_month row in each monthly table so the
-- migration snapshot and post-install checksum test prove those rows survive.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values('c6200000-0000-4000-8000-000000000001','authenticated','authenticated','recognition-history@enibrand.com','',
  statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}') on conflict(id) do nothing;
with nomination as (
  insert into public.period_recognition_nominations(award_type,period_start,contributor_ids,what_they_did,collaboration,who_benefited,what_changed,evidence_date,evidence_url,submitted_by)
  values('teamwork_month','2020-01-01',array['c6200000-0000-4000-8000-000000000001'::uuid,'c6200000-0000-4000-8000-000000000002'::uuid],
    'Archived collaborative delivery','Archived cross-team support','Internal team','Completed historic work','2020-01-15','https://history.example/recognition','c6200000-0000-4000-8000-000000000001')
  on conflict do nothing returning id
), existing as (
  select id from nomination union all
  select id from public.period_recognition_nominations where award_type='teamwork_month' and period_start='2020-01-01'
    and contributor_ids=array['c6200000-0000-4000-8000-000000000001'::uuid,'c6200000-0000-4000-8000-000000000002'::uuid] limit 1
)
insert into public.period_recognition_reviews(award_type,period_start,reviewer_role,reviewer_id,nomination_id,impact,contribution,evidence_strength)
select 'teamwork_month','2020-01-01','ceo','c6200000-0000-4000-8000-000000000001',id,'Archived impact','Archived contribution','Archived source evidence'
from existing on conflict do nothing;
insert into public.period_recognition_results(award_type,period_start,outcome,nomination_id,result_label,public_reason,published_by)
select 'teamwork_month','2020-01-01','winner',n.id,'Historical collaboration award','Published before award categories changed.','c6200000-0000-4000-8000-000000000001'
from public.period_recognition_nominations n where n.award_type='teamwork_month' and n.period_start='2020-01-01'
  and n.contributor_ids=array['c6200000-0000-4000-8000-000000000001'::uuid,'c6200000-0000-4000-8000-000000000002'::uuid]
on conflict do nothing;
commit;

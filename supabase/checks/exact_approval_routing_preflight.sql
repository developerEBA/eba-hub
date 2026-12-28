begin read only;
with expected(signature,hash) as (values
 ('eba_private.connect_is_active(uuid)','dcd8bd5e659506ff96590fede8e3d058'),
 ('eba_private.decide_approval(uuid,text,text)','fd5c1086db5c6e375671089424c5f066'),
 ('eba_private.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)','9544ad5413a9d047e6b0968e4abf13b6'),
 ('eba_private.hod_approval_recipient_allowed(uuid,uuid)','7032bf4cbda93aea0b269eceb258ef18'),
 ('eba_private.hod_can_review_approval(uuid,uuid)','21a2eb00cb824246bf65fec9e8e90197'),
 ('eba_private.notify_assigned_hod_reviewer()','5f05e333d1fed9e413193de766278ec9'),
 ('eba_private.notify_pending_approval()','b1488b97a1e2e76f953b6333523e8238'),
 ('eba_private.notify_request_decision()','50753a5a0935d83ea4d82832c98cfcba'),
 ('eba_private.web_push_approval_visible(uuid,uuid)','d25fd40d21a5822c5ba775ac2a282efc'),
 ('public.hod_department_approval_summary()','f22400d5ac1a14292721163028d55cd3'))
select signature,coalesce(md5(pg_get_functiondef(to_regprocedure(signature)))=hash,false) as reviewed_definition_matches from expected;
select to_regprocedure('public.approval_reviewers(text)') is null as new_rpc_available,
 not exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name='routing_version') as new_column_available,
 (select relrowsecurity from pg_class where oid='public.approval_requests'::regclass) as approval_rls,
 (select relrowsecurity from pg_class where oid='public.approval_review_feedback'::regclass) as feedback_rls,
 (select count(*) from pg_policies where schemaname='public' and tablename='approval_requests' and cmd='INSERT')=2 as expected_existing_insert_policies,
 exists(select 1 from pg_constraint where conrelid='public.approval_requests'::regclass and conname='approval_requests_request_type_check') as expected_legacy_constraint;
select policyname,cmd,qual,with_check from pg_policies where schemaname='public' and tablename='approval_requests' order by policyname;
rollback;

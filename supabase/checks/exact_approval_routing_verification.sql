begin read only;
select
 (select relrowsecurity from pg_class where oid='public.approval_requests'::regclass) as approval_rls,
 (select relrowsecurity from pg_class where oid='public.approval_review_feedback'::regclass) as feedback_rls,
 has_function_privilege('authenticated','public.approval_reviewers(text)','EXECUTE') as reviewer_list_authenticated,
 not has_function_privilege('anon','public.approval_reviewers(text)','EXECUTE') as reviewer_list_private,
 has_function_privilege('authenticated','public.approval_can_decide(uuid)','EXECUTE') as decision_check_authenticated,
 not has_function_privilege('anon','public.approval_can_decide(uuid)','EXECUTE') as decision_check_private,
 not has_column_privilege('authenticated','public.approval_requests','routing_version','INSERT') as no_routing_override,
 not has_column_privilege('authenticated','public.approval_requests','assigned_reviewer_role','INSERT') as no_role_override,
 not has_column_privilege('authenticated','public.approval_requests','assigned_reviewer_name','INSERT') as no_name_override,
 (select count(*)=1 from pg_policies where schemaname='public' and tablename='approval_requests' and cmd in ('INSERT','ALL')) as one_insert_policy,
 exists(select 1 from pg_trigger where tgrelid='public.approval_requests'::regclass and tgname='approval_route_insert_guard' and tgenabled<>'D') as insert_guard_enabled,
 not exists(select 1 from public.approval_requests r where routing_version=1 and (assigned_reviewer_id is null or requester_id=assigned_reviewer_id or (status<>'pending' and reviewer_id is distinct from assigned_reviewer_id))) as exact_rows_invariant;
select routing_version,count(*) as request_count from public.approval_requests group by routing_version order by routing_version;
select not exists(select 1 from public.hub_notifications n join public.approval_requests r on r.id=n.approval_id where r.routing_version=1 and n.recipient_id is distinct from r.assigned_reviewer_id and n.recipient_id is distinct from r.requester_id) as exact_notification_recipients;
rollback;

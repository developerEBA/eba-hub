-- Disposable local PostgreSQL regression after the combined migration and reviewed
-- task/workflow migrations. Includes an HOD as assigner for both task types.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('c2000000-0000-4000-8000-000000000001','authenticated','authenticated','task-hod@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000002','authenticated','authenticated','task-employee@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000003','authenticated','authenticated','task-outsider@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('c2000000-0000-4000-8000-000000000001','hod','active'),('c2000000-0000-4000-8000-000000000002','staff','active'),('c2000000-0000-4000-8000-000000000003','staff','active');
insert into public.staff_department_assignments(user_id,department) values
 ('c2000000-0000-4000-8000-000000000001','communications'),('c2000000-0000-4000-8000-000000000002','communications'),('c2000000-0000-4000-8000-000000000003','marketing');
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000001',true);
insert into public.employee_project_tasks(id,title,status,assigned_by,assignee_user_id,assigned_by_role)
values('c2100000-0000-4000-8000-000000000001','Standalone task','completed','c2000000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000002','hod');
insert into public.employee_project_task_completion_events(task_id,employee_id,assignment_version)
values('c2100000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000002',1);
insert into public.department_plans(id,department,period_kind,period_start,title,status)
values('c2200000-0000-4000-8000-000000000001','communications','week',date_trunc('week',current_date)::date,'Submitted test plan','submitted');
insert into public.department_plan_items(id,plan_id,title,owner,status,assignee_user_id,assigned_by,assigned_by_role)
values('c2200000-0000-4000-8000-000000000002','c2200000-0000-4000-8000-000000000001','Plan task','Employee','completed','c2000000-0000-4000-8000-000000000002','c2000000-0000-4000-8000-000000000001','hod');
insert into public.department_plan_item_completion_events(item_id,employee_id,event_kind)
values('c2200000-0000-4000-8000-000000000002','c2000000-0000-4000-8000-000000000002','employee_reported');
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000001',true);
do $$ declare n integer; begin
 select count(*) into n from public.notification_task_completion_targets(array(select id from public.hub_notifications where recipient_id=auth.uid()));
 if n<>2 then raise exception 'HOD assigner must resolve both standalone and department-plan completion tasks'; end if;
 if exists(select 1 from public.notification_task_completion_targets(array(select id from public.hub_notifications where recipient_id=auth.uid())) where task_title not in('Standalone task','Plan task')) then raise exception 'Completion resolver returned unexpected task data'; end if;
 if not exists(select 1 from public.notification_task_completion_targets(array(select id from public.hub_notifications where recipient_id=auth.uid())) where record_type='employee_task' and target_path='/dashboard/projects?tab=my-tasks#task-c2100000-0000-4000-8000-000000000001') then raise exception 'Standalone assignment notification must open the assigner task view'; end if;
 if not exists(select 1 from public.notification_task_completion_targets(array(select id from public.hub_notifications where recipient_id=auth.uid())) where record_type='department_plan' and target_path like '%department=communications&period=week&date=%&plan=c2200000-0000-4000-8000-000000000001#task-c2200000-0000-4000-8000-000000000002') then raise exception 'Department task notification must identify department, period, date, plan and task'; end if;
 raise notice 'PASS: HOD assigner resolves standalone and plan completion notifications to their tasks';
end $$;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000003',true);
do $$ begin
 if (select count(*) from public.notification_task_completion_targets(array(select id from public.hub_notifications)))<>0 then raise exception 'Unrelated user retrieved completion targets'; end if;
 raise notice 'PASS: unrelated user cannot resolve another recipient task notification';
end $$;
reset role;
rollback;

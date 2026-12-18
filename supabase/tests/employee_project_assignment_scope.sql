-- Behavioral PostgreSQL regression for 20261218000800. Run only on a disposable
-- local Supabase database after dependencies and this forward migration. Rolls back.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('e8800000-0000-4000-8000-000000000001','authenticated','authenticated','scope-hod-dev@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000002','authenticated','authenticated','scope-hod-peer@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000003','authenticated','authenticated','scope-hod-other@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000004','authenticated','authenticated','scope-ceo@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000005','authenticated','authenticated','scope-admin@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000006','authenticated','authenticated','scope-admin-recipient@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000007','authenticated','authenticated','scope-employee@enibrand.com','',now(),now(),now(),'{}','{}'),
 ('e8800000-0000-4000-8000-000000000008','authenticated','authenticated','scope-employee-2@enibrand.com','',now(),now(),now(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('e8800000-0000-4000-8000-000000000001','hod','active'),('e8800000-0000-4000-8000-000000000002','hod','active'),
 ('e8800000-0000-4000-8000-000000000003','hod','active'),('e8800000-0000-4000-8000-000000000004','ceo','active'),
 ('e8800000-0000-4000-8000-000000000005','admin','active'),('e8800000-0000-4000-8000-000000000006','admin','active'),
 ('e8800000-0000-4000-8000-000000000007','staff','active'),('e8800000-0000-4000-8000-000000000008','staff','active');
insert into public.staff_department_assignments(user_id,department) values
 ('e8800000-0000-4000-8000-000000000001','development'),
 ('e8800000-0000-4000-8000-000000000002','development'),
 ('e8800000-0000-4000-8000-000000000003','design'),
 ('e8800000-0000-4000-8000-000000000007','development'),
 ('e8800000-0000-4000-8000-000000000008','design');

-- HOD: self, Employee and same-department HOD peer allowed; other department
-- HOD and Admin denied. Picker must match this same recipient scope.
set local role authenticated;
select set_config('request.jwt.claim.sub','e8800000-0000-4000-8000-000000000001',true);
do $$ declare v jsonb; begin
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000001',null,null,'HOD self task',null,'e8800000-0000-4000-8000-000000000001');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000002',null,null,'HOD to Employee',null,'e8800000-0000-4000-8000-000000000007');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000003',null,null,'HOD to peer',null,'e8800000-0000-4000-8000-000000000002');
  if exists(select 1 from public.employee_project_people() p where p.user_id in('e8800000-0000-4000-8000-000000000003','e8800000-0000-4000-8000-000000000006')) then raise exception 'FAIL: HOD picker exposed an unauthorized recipient'; end if;
  if not exists(select 1 from public.employee_project_people() p where p.user_id in('e8800000-0000-4000-8000-000000000002','e8800000-0000-4000-8000-000000000007')) then raise exception 'FAIL: HOD picker omitted an authorized recipient'; end if;
  begin
    perform public.employee_project_task_save('e8810000-0000-4000-8000-000000000004',null,null,'HOD cross-department',null,'e8800000-0000-4000-8000-000000000003');
    raise exception 'FAIL: HOD assigned to a peer outside assigned departments';
  exception when raise_exception then if sqlerrm='FAIL: HOD assigned to a peer outside assigned departments' then raise; end if; end;
  begin
    perform public.employee_project_task_save('e8810000-0000-4000-8000-000000000005',null,null,'HOD to Admin',null,'e8800000-0000-4000-8000-000000000006');
    raise exception 'FAIL: HOD assigned to Admin';
  exception when raise_exception then if sqlerrm='FAIL: HOD assigned to Admin' then raise; end if; end;
end $$;

-- CEO and Admin may assign to active verified Employees, HODs and Admins.
select set_config('request.jwt.claim.sub','e8800000-0000-4000-8000-000000000004',true);
do $$ declare v jsonb; begin
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000006',null,null,'CEO self task',null,'e8800000-0000-4000-8000-000000000004');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000007',null,null,'CEO to Employee',null,'e8800000-0000-4000-8000-000000000007');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000008',null,null,'CEO to HOD',null,'e8800000-0000-4000-8000-000000000001');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000009',null,null,'CEO to Admin',null,'e8800000-0000-4000-8000-000000000006');
  if not exists(select 1 from public.employee_project_people() p where p.user_id in('e8800000-0000-4000-8000-000000000001','e8800000-0000-4000-8000-000000000006','e8800000-0000-4000-8000-000000000007')) then raise exception 'FAIL: CEO picker omitted an allowed recipient role'; end if;
end $$;

select set_config('request.jwt.claim.sub','e8800000-0000-4000-8000-000000000005',true);
do $$ declare v jsonb; begin
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000010',null,null,'Admin self task',null,'e8800000-0000-4000-8000-000000000005');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000011',null,null,'Admin to Employee',null,'e8800000-0000-4000-8000-000000000007');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000012',null,null,'Admin to HOD',null,'e8800000-0000-4000-8000-000000000003');
  v:=public.employee_project_task_save('e8810000-0000-4000-8000-000000000013',null,null,'Admin to Admin',null,'e8800000-0000-4000-8000-000000000006');
end $$;

-- Employees may only create their own tasks and cannot expose peer recipients.
select set_config('request.jwt.claim.sub','e8800000-0000-4000-8000-000000000007',true);
do $$ begin
  perform public.employee_project_task_save('e8810000-0000-4000-8000-000000000014',null,null,'Employee self task',null,'e8800000-0000-4000-8000-000000000007');
  if exists(select 1 from public.employee_project_people()) then raise exception 'FAIL: Employee picker returned recipients'; end if;
  begin
    perform public.employee_project_task_save('e8810000-0000-4000-8000-000000000015',null,null,'Employee to colleague',null,'e8800000-0000-4000-8000-000000000008');
    raise exception 'FAIL: Employee assigned task to colleague';
  exception when raise_exception then if sqlerrm='FAIL: Employee assigned task to colleague' then raise; end if; end;
end $$;
reset role;
rollback;

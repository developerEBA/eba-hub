-- Behavioral regression for the 20261218001000 consolidated migration.
-- Execute only in a disposable local Supabase database after that migration.
-- All fixture data is rolled back.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data) values
 ('c2000000-0000-4000-8000-000000000001','authenticated','authenticated','security-admin@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000002','authenticated','authenticated','security-editor@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000003','authenticated','authenticated','security-other@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000004','authenticated','authenticated','security-marketing@enibrand.com','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}'),
 ('c2000000-0000-4000-8000-000000000005','authenticated','authenticated','legacy-client@example.org','',statement_timestamp(),statement_timestamp(),statement_timestamp(),'{}','{}');
insert into public.staff_memberships(user_id,role,status) values
 ('c2000000-0000-4000-8000-000000000001','admin','active'),
 ('c2000000-0000-4000-8000-000000000002','staff','active'),
 ('c2000000-0000-4000-8000-000000000003','staff','active'),
 ('c2000000-0000-4000-8000-000000000004','staff','active');
insert into public.staff_department_assignments(user_id,department) values
 ('c2000000-0000-4000-8000-000000000002','communications'),
 ('c2000000-0000-4000-8000-000000000004','marketing');
insert into public.client_directory(id,name) values
 ('c2100000-0000-4000-8000-000000000001','Security test client A'),
 ('c2100000-0000-4000-8000-000000000002','Security test client B');

set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000001',true);
insert into public.client_reference_grants(client_id,user_id,can_edit,granted_by) values
 ('c2100000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000002',true,'c2000000-0000-4000-8000-000000000001');
do $$ begin
  begin
    insert into public.client_reference_grants(client_id,user_id,can_edit,granted_by)
    values('c2100000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000003',false,'c2000000-0000-4000-8000-000000000003');
    raise exception 'spoofed granted_by unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000002',true);
do $$ begin
  if (select count(*) from public.client_directory)<>1 then raise exception 'editor saw a client outside its reference grant'; end if;
end $$;
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('client-reference-assets','c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001',
  'c2000000-0000-4000-8000-000000000002','{}'::jsonb);
insert into public.client_reference_assets(id,client_id,asset_type,object_path,filename,content_type,size_bytes,created_by) values
 ('c2200000-0000-4000-8000-000000000001','c2100000-0000-4000-8000-000000000001','brand_asset',
  'c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001','fixture.png','image/png',12,
  'c2000000-0000-4000-8000-000000000002');
do $$ begin
  if (select count(*) from public.client_reference_assets where id='c2200000-0000-4000-8000-000000000001')<>1 then
    raise exception 'authorized editor cannot read own client asset';
  end if;
  begin
    insert into public.client_reference_assets(id,client_id,asset_type,object_path,filename,content_type,size_bytes,created_by)
    values('c2200000-0000-4000-8000-000000000002','c2100000-0000-4000-8000-000000000002','brand_asset',
      'c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001','cross-client.png','image/png',12,
      'c2000000-0000-4000-8000-000000000002');
    raise exception 'Cross-client asset metadata unexpectedly succeeded';
  exception when others then
    if sqlerrm='Cross-client asset metadata unexpectedly succeeded' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000003',true);
do $$ begin
  if (select count(*) from public.client_reference_assets)<>0 then raise exception 'unrelated user read client metadata'; end if;
  if (select count(*) from storage.objects where bucket_id='client-reference-assets')<>0 then raise exception 'unauthorized client object read'; end if;
  delete from storage.objects where bucket_id='client-reference-assets'
    and name='c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001';
end $$;
reset role;
set local role service_role;
do $$ begin
  if not exists(select 1 from storage.objects where bucket_id='client-reference-assets'
    and name='c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001') then
    raise exception 'unauthorized client object deletion succeeded';
  end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000002',true);
delete from storage.objects where bucket_id='client-reference-assets'
  and name='c2100000-0000-4000-8000-000000000001/c2200000-0000-4000-8000-000000000001';
delete from public.client_reference_assets where id='c2200000-0000-4000-8000-000000000001';
do $$ begin
  if exists(select 1 from public.client_reference_assets where id='c2200000-0000-4000-8000-000000000001') then
    raise exception 'authorized editor could not remove client metadata';
  end if;
end $$;
reset role;

-- Admin edits must work through the authenticated grants/RLS path and record
-- the authenticated Admin as actor. Service-role edits are tagged separately.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000001',true);
update public.client_directory set primary_contact='Updated by Admin' where id='c2100000-0000-4000-8000-000000000001';
do $$ begin
  if not exists(select 1 from public.client_directory where id='c2100000-0000-4000-8000-000000000001' and primary_contact='Updated by Admin') then
    raise exception 'authenticated Admin client edit did not persist';
  end if;
  if not exists(select 1 from public.client_reference_audit where client_id='c2100000-0000-4000-8000-000000000001'
    and actor_id='c2000000-0000-4000-8000-000000000001' and actor_kind='user' and action='client_updated') then
    raise exception 'authenticated Admin edit has incorrect audit attribution';
  end if;
end $$;
reset role;
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
update public.client_directory set primary_contact='Updated by service role' where id='c2100000-0000-4000-8000-000000000001';
do $$ begin
  if not exists(select 1 from public.client_reference_audit where client_id='c2100000-0000-4000-8000-000000000001' and actor_kind='service_role' and actor_id is null) then
    raise exception 'service-role client edit did not create a safe audit record';
  end if;
  if not exists(select 1 from public.client_reference_audit where client_id='c2100000-0000-4000-8000-000000000001' and action='asset_removed') then
    raise exception 'authorized asset removal was not audited';
  end if;
end $$;

-- A department-targeted audience snapshot matches recipient access; managers
-- without a current target department are not silently included.
insert into public.announcements(id,author_id,status,current_revision)
values('c2300000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000001','published',1);
insert into public.announcement_revisions(announcement_id,revision,title,body,audience_type,departments,published_at,published_by)
values('c2300000-0000-4000-8000-000000000001',1,'Security audience test','Audience fixture','departments',array['communications'],statement_timestamp(),'c2000000-0000-4000-8000-000000000001');
insert into public.announcement_audit(announcement_id,revision,actor_id,action)
values('c2300000-0000-4000-8000-000000000001',1,'c2000000-0000-4000-8000-000000000001','published');
do $$ begin
  if not exists(select 1 from public.announcement_recipient_tracking where announcement_id='c2300000-0000-4000-8000-000000000001' and recipient_id='c2000000-0000-4000-8000-000000000002') then raise exception 'current target department member missing'; end if;
  if exists(select 1 from public.announcement_recipient_tracking where announcement_id='c2300000-0000-4000-8000-000000000001' and recipient_id in('c2000000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-000000000004')) then raise exception 'department audience snapshot included excluded roles/departments'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000002',true);
select public.announcement_acknowledge('c2300000-0000-4000-8000-000000000001',1);
do $$ begin
  if not exists(select 1 from public.announcement_recipient_tracking where announcement_id='c2300000-0000-4000-8000-000000000001'
    and recipient_id=auth.uid() and acknowledged_at is not null and first_viewed_at is null) then
    raise exception 'acknowledgement manufactured a first-view timestamp';
  end if;
end $$;
select public.announcement_record_view('c2300000-0000-4000-8000-000000000001',1);
do $$ begin
  if not exists(select 1 from public.announcement_recipient_tracking where announcement_id='c2300000-0000-4000-8000-000000000001'
    and recipient_id=auth.uid() and acknowledged_at is not null and first_viewed_at is not null) then
    raise exception 'view and acknowledgement timestamps were not independently retained';
  end if;
end $$;
reset role;
set local role service_role;
update public.staff_memberships set status='inactive' where user_id='c2000000-0000-4000-8000-000000000002';
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000002',true);
do $$ begin
  if (select count(*) from public.announcement_recipient_tracking where announcement_id='c2300000-0000-4000-8000-000000000001')<>0 then
    raise exception 'deactivated account can read announcement tracking';
  end if;
end $$;

-- Retained portal records are invisible to ordinary staff, while authorized
-- Admins can revoke historical access. Null and unknown actions stay closed.
reset role;
set local role service_role;
insert into public.client_portal_invites(id,client_id,email,token_hash,expires_at)
values('c2400000-0000-4000-8000-000000000001','c2100000-0000-4000-8000-000000000001','legacy@outside.example',repeat('a',64),statement_timestamp()+interval '1 day');
insert into public.client_portal_access(user_id,client_id,email)
values('c2000000-0000-4000-8000-000000000005','c2100000-0000-4000-8000-000000000001','legacy-client@example.org');
insert into public.client_portal_shares(id,client_id,kind,object_path,filename,title,description)
values('c2400000-0000-4000-8000-000000000002','c2100000-0000-4000-8000-000000000001','file',
  'c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000001','legacy.pdf','Historical file','Retained');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('client-shared-files','c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000001',
  'c2000000-0000-4000-8000-000000000001','{}'::jsonb),
 ('client-shared-files','c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000002',
  'c2000000-0000-4000-8000-000000000001','{}'::jsonb);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000005',true);
do $$ declare deleted_rows integer; begin
  if (select count(*) from public.client_portal_shares)<>0 then raise exception 'external client read retained portal shares'; end if;
  if (select count(*) from storage.objects where bucket_id='client-shared-files')<>0 then raise exception 'external client read retained portal files'; end if;
  delete from storage.objects where bucket_id='client-shared-files'
    and name='c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000001';
  get diagnostics deleted_rows=row_count;
  if deleted_rows<>0 then raise exception 'external client deleted a retained portal file'; end if;
end $$;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000003',true);
do $$ begin
  if (select count(id) from public.client_portal_invites)<>0 then raise exception 'legacy portal invite visible to non-management user'; end if;
end $$;
select set_config('request.jwt.claim.sub','c2000000-0000-4000-8000-000000000001',true);
do $$ begin
  if has_column_privilege('authenticated','public.client_portal_shares','object_path','SELECT') then
    raise exception 'authenticated role can select private legacy object paths';
  end if;
  if public.manage_client_portal('c2100000-0000-4000-8000-000000000001',null,'{}')<>'portal-disabled' then raise exception 'NULL portal action was not rejected'; end if;
  if public.manage_client_portal('c2100000-0000-4000-8000-000000000001','invite_created','{}')<>'portal-disabled' then raise exception 'unknown portal action was not rejected'; end if;
  if public.manage_client_portal('c2100000-0000-4000-8000-000000000001','invite_revoked',jsonb_build_object('id','c2400000-0000-4000-8000-000000000001'))<>'ok' then
    raise exception 'authorized Admin could not revoke legacy invite';
  end if;
end $$;
delete from storage.objects where bucket_id='client-shared-files'
  and name='c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000001';
delete from storage.objects where bucket_id='client-shared-files'
  and name='c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000002';
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='client-shared-files'
    and name='c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000001') then
    raise exception 'Admin deleted a historically shared portal file';
  end if;
  if exists(select 1 from storage.objects where bucket_id='client-shared-files'
    and name='c2100000-0000-4000-8000-000000000001/c2500000-0000-4000-8000-000000000002') then
    raise exception 'Admin could not delete an unshared legacy staging file';
  end if;
end $$;
reset role;
do $$ begin
  if not exists(select 1 from public.client_portal_invites where id='c2400000-0000-4000-8000-000000000001' and revoked_at is not null) then
    raise exception 'authorized portal revocation was not persisted';
  end if;
  raise notice 'PASS: client metadata/storage boundaries, audit, announcement access/timestamps and portal lockout';
end $$;
rollback;

begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$ begin
 if to_regprocedure('eba_private.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)') is null
 or not (select relrowsecurity from pg_class where oid='public.approval_requests'::regclass)
 or exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name='routing_version')
 then raise exception 'Approval routing prerequisites changed; inspect before migration'; end if;
end $$;
alter table public.approval_requests add column routing_version smallint not null default 0;
alter table public.approval_requests add column assigned_reviewer_role text;
alter table public.approval_requests add column assigned_reviewer_name text;
alter table public.approval_requests alter column routing_version set default 1;
alter table public.approval_requests add constraint approval_requests_routing_guard check (
  (routing_version=0 and assigned_reviewer_role is null and assigned_reviewer_name is null)
  or (routing_version=1 and requester_id is not null and assigned_reviewer_id is not null
    and requester_id<>assigned_reviewer_id and assigned_reviewer_role in('ceo','admin','hod')
    and assigned_reviewer_role is not null and assigned_reviewer_name is not null
    and length(btrim(assigned_reviewer_name)) between 1 and 120
    and (status='pending' or reviewer_id=assigned_reviewer_id))
);
create function eba_private.department_approval_type(p_department text,p_type text) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce(p_department in('graphics','development','communications','events','marketing','administration') and (
 p_type in ('leave','sick','absence','other') or
 case p_department
 when 'graphics' then p_type in('graphics_design','graphics_logo','graphics_flyer','graphics_social','graphics_print')
 when 'development' then p_type in('development_website','development_update','development_app','development_software','development_launch')
 when 'communications' then p_type in('communications_content','communications_caption','communications_announcement','communications_email','communications_press')
 when 'events' then p_type in('events_event','events_budget','events_venue','events_vendor','events_programme')
 when 'marketing' then p_type in('marketing_campaign','marketing_advertising','marketing_budget','marketing_promotion','marketing_partnership')
 when 'administration' then p_type in('administration_recruitment','administration_purchase','administration_payment','administration_welfare','administration_policy')
 else false end),false);
$$;
revoke all on function eba_private.department_approval_type(text,text) from public,anon,authenticated,service_role;
grant execute on function eba_private.department_approval_type(text,text) to authenticated,service_role;
alter table public.approval_requests drop constraint approval_requests_request_type_check;
alter table public.approval_requests add constraint approval_requests_request_type_check check (
 (routing_version=0 and request_type in('graphics','marketing','website','leave','sick','absence'))
 or (routing_version=1 and eba_private.department_approval_type(department,request_type))
);
-- Current active actors, current assignment, no self selection, no employee approvers.
create function eba_private.approval_route_candidates(p_department text)
returns table(id uuid,name text,role text) language sql stable security definer set search_path='' as $$
 select reviewer.user_id,
 left(coalesce(nullif(btrim(profile.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1)),120),
 reviewer.role::text
 from public.staff_memberships sender
 join public.staff_memberships reviewer on reviewer.user_id<>sender.user_id
 join auth.users u on u.id=reviewer.user_id
 left join public.connect_profiles profile on profile.user_id=reviewer.user_id
 where sender.user_id=auth.uid() and sender.status='active' and eba_private.connect_is_active(sender.user_id)
 and reviewer.status='active' and eba_private.connect_is_active(reviewer.user_id)
 and p_department in('graphics','development','communications','events','marketing','administration')
 and (
  (sender.role='admin' and reviewer.role='ceo')
  or (sender.role in('hod','staff') and exists(select 1 from public.staff_department_assignments a where a.user_id=sender.user_id and a.department=p_department)
    and (reviewer.role in('admin','ceo') or (sender.role='staff' and reviewer.role='hod'
      and exists(select 1 from public.staff_department_assignments a where a.user_id=reviewer.user_id and a.department=p_department)))
  )
 )
 order by reviewer.role::text,2,1;
$$;
revoke all on function eba_private.approval_route_candidates(text) from public,anon,authenticated,service_role;
grant execute on function eba_private.approval_route_candidates(text) to authenticated;
create function public.approval_reviewers(p_department text)
returns table(id uuid,name text,role text) language sql stable security invoker set search_path='' as $$
 select * from eba_private.approval_route_candidates(p_department);
$$;
revoke all on function public.approval_reviewers(text) from public,anon,authenticated,service_role;
grant execute on function public.approval_reviewers(text) to authenticated;
create function eba_private.approval_route_insert_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare target record;
begin
 if new.routing_version<>1 or new.requester_id is distinct from auth.uid() or new.assigned_reviewer_id is null
 or new.status<>'pending' or new.reviewer_id is not null or new.reviewer_email is not null or new.decided_at is not null
 or new.decision_note is not null or not eba_private.department_approval_type(new.department,new.request_type)
 then raise insufficient_privilege using message='An eligible exact approver is required'; end if;
 select * into target from eba_private.approval_route_candidates(new.department) c where c.id=new.assigned_reviewer_id;
 if not found then raise insufficient_privilege using message='Selected approver is not eligible'; end if;
 new.assigned_reviewer_role:=target.role; new.assigned_reviewer_name:=target.name;
 return new;
end $$;
revoke all on function eba_private.approval_route_insert_guard() from public,anon,authenticated,service_role;
create trigger approval_route_insert_guard before insert on public.approval_requests for each row execute function eba_private.approval_route_insert_guard();
drop policy "Active employees submit requests for themselves" on public.approval_requests;
drop policy "HODs submit requests for themselves" on public.approval_requests;
create policy "Active staff submit to exact authorized approver" on public.approval_requests for insert to authenticated
with check (routing_version=1 and requester_id=(select auth.uid()) and status='pending'
 and reviewer_id is null and reviewer_email is null and decided_at is null and decision_note is null
 and exists(select 1 from eba_private.approval_route_candidates(department) c where c.id=assigned_reviewer_id and c.role=assigned_reviewer_role));
-- Column grants are explicit to preserve least privilege (snapshots populated by trigger).
grant select (routing_version,assigned_reviewer_role,assigned_reviewer_name) on public.approval_requests to authenticated;
-- Do not grant INSERT or UPDATE on routing_version or role/name snapshots.
do $$ begin
 if exists(select 1 from pg_policies where schemaname='public' and tablename='approval_requests' and cmd in('INSERT','ALL') and policyname<>'Active staff submit to exact authorized approver') then raise exception 'Unexpected approval INSERT policy'; end if;
end $$;
CREATE OR REPLACE FUNCTION eba_private.hod_approval_recipient_allowed(person uuid, request_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select person is not null and exists(
    select 1 from public.approval_requests r
    join public.staff_memberships m on m.user_id=person and m.role='hod' and m.status='active'
    join auth.users u on u.id=person and u.email_confirmed_at is not null
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    join public.staff_department_assignments a on a.user_id=person and a.department=r.department
    where r.id=request_id and r.assigned_reviewer_id=person
      and ((r.routing_version=0 and r.request_type in('leave','sick','absence')) or (r.routing_version=1 and r.assigned_reviewer_role='hod'))
  )
$function$;

create function eba_private.approval_can_decide(p_request uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(exists(select 1 from public.approval_requests r
 where r.id=p_request and (
  (r.routing_version=0 and (eba_private.can_review_approvals() or eba_private.hod_can_review_approval(auth.uid(),r.id)))
  or (r.routing_version=1 and r.assigned_reviewer_id=auth.uid() and r.requester_id<>auth.uid()
   and exists(select 1 from public.staff_memberships m where m.user_id=auth.uid() and m.status='active' and m.role::text=r.assigned_reviewer_role)
   and eba_private.connect_is_active(auth.uid())
   and ((r.assigned_reviewer_role in('admin','ceo') and eba_private.can_review_approvals())
      or (r.assigned_reviewer_role='hod' and eba_private.hod_can_review_approval(auth.uid(),r.id))))
 )),false);
$$;
revoke all on function eba_private.approval_can_decide(uuid) from public,anon,authenticated,service_role;
grant execute on function eba_private.approval_can_decide(uuid) to authenticated;
create function public.approval_can_decide(p_request uuid) returns boolean
language sql stable security invoker set search_path='' as $$ select eba_private.approval_can_decide(p_request); $$;
revoke all on function public.approval_can_decide(uuid) from public,anon,authenticated,service_role;
grant execute on function public.approval_can_decide(uuid) to authenticated;

CREATE OR REPLACE FUNCTION eba_private.decide_approval(request_id uuid, decision text, note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  clean_note text:=nullif(btrim(note,E' \t\r\n'),'');
begin
  if not eba_private.approval_can_decide(request_id) then
    raise insufficient_privilege using message='Review access denied';
  end if;
  if decision is null or decision not in('approved','changes_requested','rejected')
    or (decision='changes_requested' and clean_note is null) or length(clean_note)>2000 then
    raise invalid_parameter_value using message='Invalid approval decision';
  end if;
  update public.approval_requests r set status=decision,reviewer_id=auth.uid(),reviewer_email=auth.jwt()->>'email',
    decided_at=statement_timestamp(),decision_note=case when decision='approved' then null else clean_note end
  where r.id=request_id and r.status='pending'
    and eba_private.approval_can_decide(r.id)
    and (r.request_type<>'leave' or exists(select 1 from storage.objects f where f.bucket_id='approval-request-files'
      and split_part(f.name,'/',2)=any(r.attachment_names) and f.name=r.id::text||'/'||split_part(f.name,'/',2)));
  if found then return 'saved'; end if;
  if exists(select 1 from public.approval_requests r where r.id=request_id
      and eba_private.approval_can_decide(r.id) and r.status<>'pending') then return 'decided'; end if;
  return 'unavailable';
end $function$;

CREATE OR REPLACE FUNCTION eba_private.decide_approval_with_feedback(p_request uuid, p_decision text, p_note text, p_submission uuid, p_fingerprint text, p_files jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  current_status text;
  previous public.approval_review_feedback;
  item jsonb;
  item_id text;
  item_path text;
  item_mime text;
  item_bytes integer;
  total_bytes integer := 0;
  has_recording boolean := false;
  seen_ids text[] := '{}';
  result text;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if actor is null or not coalesce(
    eba_private.approval_can_decide(p_request),false
  ) then raise insufficient_privilege using message='Review access denied'; end if;
  if p_request is null or p_submission is null or p_fingerprint is null
    or p_fingerprint !~ '^[0-9a-f]{64}$' or p_files is null
    or jsonb_typeof(p_files)<>'array'
    or p_decision is null or p_decision not in ('approved','changes_requested','rejected')
    or length(coalesce(p_note,''))>2000
    or (p_decision='changes_requested' and nullif(btrim(p_note),'') is null)
  then raise invalid_parameter_value using message='Invalid approval feedback'; end if;
  if jsonb_array_length(p_files)>5 then raise invalid_parameter_value using message='Too many feedback attachments'; end if;

  select r.status into current_status from public.approval_requests r where r.id=p_request for update;
  if not found then return 'unavailable'; end if;
  -- Check permissions again after acquiring the row lock.
  if not coalesce(eba_private.approval_can_decide(p_request),false) then
    raise insufficient_privilege using message='Review access denied';
  end if;
  if current_status<>'pending' then
    select * into previous from public.approval_review_feedback where request_id=p_request;
    if found and previous.reviewer_id=actor and previous.submission_id=p_submission then
      if previous.fingerprint=p_fingerprint then return 'replayed'; end if;
      return 'conflict';
    end if;
    return 'decided';
  end if;

  for item in select value from jsonb_array_elements(p_files) loop
    if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'bytes') is distinct from 'number'
      or jsonb_typeof(item->'id') is distinct from 'string'
      or jsonb_typeof(item->'path') is distinct from 'string'
      or jsonb_typeof(item->'mime') is distinct from 'string'
      or jsonb_typeof(item->'name') is distinct from 'string'
      or jsonb_typeof(item->'sha256') is distinct from 'string'
      or (item->>'bytes') !~ '^[1-9][0-9]{0,6}$'
    then raise invalid_parameter_value using message='Invalid feedback attachment'; end if;
    item_id:=item->>'id'; item_path:=item->>'path'; item_mime:=item->>'mime'; item_bytes:=(item->>'bytes')::integer;
    if item_id !~ uuid_pattern or item_id=any(seen_ids)
      or item_path <> p_request::text||'/'||actor::text||'/'||split_part(item_path,'/',3)||'/'||item_id
      or split_part(item_path,'/',3) !~ uuid_pattern
      or length(item->>'name') not between 1 and 180
      or (item->>'name') ~ '[[:cntrl:]/]' or strpos(item->>'name',chr(92))>0
      or (item->>'sha256') !~ '^[0-9a-f]{64}$'
      or item_bytes>3500000 or item_mime not in (
        'image/png','image/jpeg','image/webp','application/pdf','text/plain','application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','video/mp4','video/webm'
      )
    then raise invalid_parameter_value using message='Invalid feedback attachment'; end if;
    if (select count(*) from jsonb_object_keys(item))<>6 or nullif(btrim(item->>'name'),'') is null then
      raise invalid_parameter_value using message='Invalid feedback attachment';
    end if;
    has_recording:=has_recording or item_mime like 'audio/%' or item_mime like 'video/%';
    seen_ids:=array_append(seen_ids,item_id);
    total_bytes:=total_bytes+item_bytes;
    if total_bytes>3500000 then raise invalid_parameter_value using message='Feedback upload limit exceeded'; end if;
    if not exists(select 1 from storage.objects o where o.bucket_id='approval-review-feedback'
      and o.name=item_path and o.metadata->>'mimetype'=item_mime and o.metadata->>'size'=item_bytes::text)
    then raise invalid_parameter_value using message='Feedback attachment is unavailable'; end if;
  end loop;
  if p_decision='changes_requested' and p_note='Please listen to the attached reviewer recording for the requested changes.' and not has_recording then
    raise invalid_parameter_value using message='The referenced reviewer recording is missing';
  end if;
  result:=eba_private.decide_approval(p_request,p_decision,p_note);
  if result='saved' then
    insert into public.approval_review_feedback(request_id,reviewer_id,submission_id,fingerprint,files)
      values (p_request,actor,p_submission,p_fingerprint,p_files);
  end if;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION eba_private.notify_pending_approval()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status<>'pending' or (tg_op='UPDATE' and old.status='pending') then return new; end if;
  if new.routing_version=1 then
    insert into public.hub_notifications(recipient_id,approval_id) values(new.assigned_reviewer_id,new.id) on conflict(recipient_id,approval_id) do nothing;
    return new;
  end if;
  insert into public.hub_notifications(recipient_id,approval_id)
    select m.user_id,new.id from public.staff_memberships m
    where m.status='active' and m.role in('ceo','admin') and m.user_id is distinct from new.requester_id
      and eba_private.connect_is_active(m.user_id)
    on conflict(recipient_id,approval_id) do nothing;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION eba_private.notify_assigned_hod_reviewer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.routing_version=0 and new.status='pending' and new.assigned_reviewer_id is not null
    and new.request_type in('leave','sick','absence') then
    insert into public.hub_notifications(recipient_id,approval_id)
      values(new.assigned_reviewer_id,new.id) on conflict(recipient_id,approval_id) do nothing;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION eba_private.web_push_approval_visible(p_person uuid, p_approval uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(select 1 from public.approval_requests r
    join public.staff_memberships m on m.user_id=p_person and m.status='active'
    join auth.users u on u.id=p_person and u.email_confirmed_at is not null
      and u.email ~* '^[^@]+@enibrand[.]com$' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    where r.id=p_approval and (r.routing_version=0 or p_person=r.requester_id or (p_person=r.assigned_reviewer_id and m.role::text=r.assigned_reviewer_role)) and (
      m.role in('ceo','admin')
      or (to_jsonb(r)->>'requester_id'=p_person::text and m.role in('hod','staff')
        and exists(select 1 from public.staff_department_assignments a where a.user_id=p_person and a.department=r.department))
      or (m.role='hod' and eba_private.hod_approval_recipient_allowed(p_person,r.id))
    ))
$function$;
create or replace function public.hod_department_approval_summary()
returns jsonb language sql stable security definer set search_path='' as $$
  with authorized as (select auth.uid() as user_id where eba_private.hod_dashboard_member(auth.uid())),
  pending as (
    select r.request_type,r.department,r.submitted_at,r.status
    from public.approval_requests r join authorized a on a.user_id=r.assigned_reviewer_id
    where r.status='pending' and eba_private.hod_can_review_approval(a.user_id,r.id)
  )
  select case when exists(select 1 from authorized) then jsonb_build_object(
    'pending_count',(select count(*) from pending),
    'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.submitted_at desc)
      from (select request_type,department,submitted_at,status from pending order by submitted_at desc limit 5) x),'[]'::jsonb))
  else jsonb_build_object('pending_count',null,'items','[]'::jsonb) end
$$;
revoke all on function public.hod_department_approval_summary() from public,anon;
grant execute on function public.hod_department_approval_summary() to authenticated;
commit;

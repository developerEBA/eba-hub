-- Add private reviewer feedback without modifying the existing decision RPC,
-- request table, notifications, submission storage bucket or reviewer scopes.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
begin
  if to_regprocedure('eba_private.decide_approval(uuid,text,text)') is null
    or to_regprocedure('eba_private.can_review_approvals()') is null
    or to_regprocedure('eba_private.hod_can_review_approval(uuid,uuid)') is null
    or not (select relrowsecurity from pg_class where oid='public.approval_requests'::regclass)
    or not (select relrowsecurity from pg_class where oid='storage.objects'::regclass)
    or not exists(select 1 from storage.buckets where id='approval-request-files' and not public)
    or exists(select 1 from storage.buckets where id='approval-review-feedback')
    or to_regclass('public.approval_review_feedback') is not null
  then raise exception 'Approval feedback prerequisites changed; inspect before migrating'; end if;
end $$;

create table public.approval_review_feedback (
  request_id uuid primary key references public.approval_requests(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id),
  submission_id uuid not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  files jsonb not null check (jsonb_typeof(files)='array' and jsonb_array_length(files)<=5),
  created_at timestamptz not null default statement_timestamp()
);
alter table public.approval_review_feedback enable row level security;
revoke all on public.approval_review_feedback from public, anon, authenticated, service_role;
grant select on public.approval_review_feedback to authenticated;
grant select on public.approval_review_feedback to service_role;

-- The existing request policies (owner, executives, explicitly routed HOD)
-- are the only authorization source; no extra role grant or membership scope.
create policy "Read feedback on visible approval requests" on public.approval_review_feedback
  for select to authenticated using (exists (
    select 1 from public.approval_requests r where r.id=approval_review_feedback.request_id
    and r.reviewer_id=approval_review_feedback.reviewer_id and r.status<>'pending'
  ));

-- A separate bucket leaves the original seven-format submission restrictions
-- untouched. The server alone stages content-validated files with its service key.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('approval-review-feedback','approval-review-feedback',false,3500000,array[
  'image/png','image/jpeg','image/webp','application/pdf','text/plain','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','video/mp4','video/webm'
]);

create policy "Read only committed visible approval feedback" on storage.objects
  for select to authenticated using (
    bucket_id='approval-review-feedback' and exists (
      select 1 from public.approval_review_feedback f
      cross join lateral jsonb_array_elements(f.files) a
      where f.request_id::text=split_part(storage.objects.name,'/',1)
        and a->>'path'=storage.objects.name
    )
  );

-- The private wrapper locks the request row and reuses the existing
-- decision RPC. Decision, feedback metadata and existing notifications
-- commit together, even when two reviewers click simultaneously.
create function eba_private.decide_approval_with_feedback(
  p_request uuid, p_decision text, p_note text, p_submission uuid, p_fingerprint text, p_files jsonb
) returns text language plpgsql security definer set search_path='' as $$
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
    eba_private.can_review_approvals() or eba_private.hod_can_review_approval(actor,p_request),false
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
  if not coalesce(eba_private.can_review_approvals() or eba_private.hod_can_review_approval(actor,p_request),false) then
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
end $$;
revoke all on function eba_private.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function eba_private.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb) to authenticated;

create function public.decide_approval_with_feedback(
  p_request uuid, p_decision text, p_note text, p_submission uuid, p_fingerprint text, p_files jsonb
) returns text language sql security invoker set search_path='' as $$
  select eba_private.decide_approval_with_feedback(p_request,p_decision,p_note,p_submission,p_fingerprint,p_files);
$$;
revoke all on function public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb) to authenticated;
commit;

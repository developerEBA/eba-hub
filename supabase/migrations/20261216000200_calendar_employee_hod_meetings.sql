begin;

do $$ begin
 if to_regclass('public.calendar_occurrences') is null
   or to_regclass('public.calendar_occurrence_participant_sources') is null
   or to_regclass('public.calendar_requests') is null
   or to_regclass('public.calendar_reminders') is null
   or to_regclass('public.calendar_sync_jobs') is null
   or to_regclass('public.staff_memberships') is null
   or to_regclass('public.staff_department_assignments') is null
   or to_regclass('public.hub_notifications') is null
   or to_regclass('auth.users') is null
   or to_regprocedure('public.calendar_hod_create(uuid,uuid,jsonb)') is null
   or to_regprocedure('public.calendar_mutate_v1(uuid,uuid,text,uuid,text,integer,jsonb)') is null
   or to_regprocedure('public.calendar_record_mutation_sources(uuid,uuid[])') is null
   or to_regprocedure('public.calendar_reminder_account_active(uuid)') is null
   or to_regprocedure('eba_private.calendar_required_source(uuid)') is null
   or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null
   or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name='source')
   or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name='reminder_revision') then
   raise exception 'Employee/HOD calendar prerequisites are missing; run the read-only calendar preflight first';
 end if;
end $$;

-- Existing records have no trustworthy invitation-mode or override metadata.
-- Keep them explicitly legacy and protect moved historical rows as exceptions;
-- new writes record their mode so later role changes cannot reclassify them.
alter table public.calendar_occurrences
  add column if not exists invitation_mode text not null default 'legacy',
  add column if not exists individual_override boolean not null default false;
update public.calendar_occurrences
  set individual_override=true
  where source is distinct from 'google' and starts_at is distinct from original_starts_at and individual_override is false;
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.calendar_occurrences'::regclass and conname='calendar_occurrences_invitation_mode_check') then
    alter table public.calendar_occurrences add constraint calendar_occurrences_invitation_mode_check
      check(invitation_mode in('legacy','required','explicit')) not valid;
    alter table public.calendar_occurrences validate constraint calendar_occurrences_invitation_mode_check;
  end if;
end $$;

-- Employee membership is intentionally calendar-specific. Do not widen the
-- shared calendar_access/calendar_current_member helpers.
create or replace function eba_private.employee_calendar_member() returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=(select auth.uid()) and m.status='active' and m.role='staff'
      and u.email_confirmed_at is not null and u.email ~* '^[^@]+@enibrand[.]com$'
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  );
$$;
revoke all on function eba_private.employee_calendar_member() from public,anon;
grant execute on function eba_private.employee_calendar_member() to authenticated,service_role;
create or replace function public.calendar_employee_access() returns boolean
language sql stable security invoker set search_path='' as $$
 select eba_private.employee_calendar_member();
$$;
revoke all on function public.calendar_employee_access() from public,anon;
grant execute on function public.calendar_employee_access() to authenticated;
create or replace function eba_private.verified_calendar_executive_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.status='active' and m.role in('ceo','admin')
   and u.email_confirmed_at is not null and u.email ~* '^[^@]+@enibrand[.]com$'
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()));
$$;
revoke all on function eba_private.verified_calendar_executive_member() from public,anon;
grant execute on function eba_private.verified_calendar_executive_member() to authenticated,service_role;

drop policy if exists "Active executives read all meetings" on public.calendar_occurrences;
create policy "Active executives read all meetings" on public.calendar_occurrences
  for select to authenticated using ((select public.calendar_access()) and (select eba_private.verified_calendar_executive_member()) and exists(
    select 1 from public.staff_memberships m where m.user_id=(select auth.uid())
      and m.status='active' and m.role in('ceo','admin')) and source is distinct from 'google');
drop policy if exists "Active HODs read company meetings" on public.calendar_occurrences;
create policy "Active HODs read company meetings" on public.calendar_occurrences
  for select to authenticated using ((select public.calendar_access())
    and eba_private.hod_dashboard_member((select auth.uid()))
    and source is distinct from 'google');
drop policy if exists "Active Employees read explicit invitations" on public.calendar_occurrences;
create policy "Active Employees read explicit invitations" on public.calendar_occurrences
  for select to authenticated using ((select eba_private.employee_calendar_member())
    and (select auth.uid())=any(attendee_ids));

-- In HOD-created company meetings, attendee_ids are precisely selected people.
-- Existing records and lists are untouched. Executive-created company meetings
-- retain mandatory participants; imported Google invitation lists stay private.
create or replace function public.calendar_enforce_required_participants()
returns trigger language plpgsql security invoker set search_path='' as $$
declare legacy uuid[]:='{}'::uuid[];ids uuid[];
begin
  if new.source='google' and coalesce(current_setting('eba.google_import',true),'')='on' then
    perform set_config('eba.google_original_attendees',to_jsonb(coalesce(new.attendee_ids,'{}'::uuid[]))::text,true);
    return new;
  end if;
  if new.source='google' or coalesce(current_setting('eba.google_import',true),'')='on' then return new; end if;
  if coalesce(current_setting('eba.calendar_required_wrapper',true),'')='on' then
    if new.invitation_mode='legacy' then new.invitation_mode:='required'; end if;
    if tg_op='UPDATE' and coalesce(current_setting('eba.calendar_mutation_scope',true),'')='one' then new.individual_override:=true; end if;
    if tg_op='UPDATE' and coalesce(current_setting('eba.calendar_mutation_scope',true),'')='remaining' and old.individual_override then return null; end if;
  end if;
  if tg_op='INSERT' and coalesce(current_setting('eba.calendar_required_wrapper',true),'')<>'on'
    and exists(select 1 from public.staff_memberships m where m.user_id=new.organizer_id and m.status='active' and m.role='hod') then
    new.invitation_mode:='explicit';
  end if;
  if new.invitation_mode in('explicit','legacy') then
    return new;
  end if;
  if new.status='scheduled' and new.ends_at>statement_timestamp() then
    if tg_op='UPDATE' then
      select coalesce(array_agg(distinct s.user_id order by s.user_id),'{}'::uuid[]) into legacy
      from public.calendar_occurrence_participant_sources s
      where s.occurrence_id=old.id and s.source in('legacy_unclassified','google_invitation')
        and not(coalesce(current_setting('eba.google_import',true),'')='on' and s.source='google_invitation');
    end if;
    select coalesce(array_agg(distinct x.user_id order by x.user_id),'{}'::uuid[]) into ids
    from (select unnest(coalesce(new.attendee_ids,'{}'::uuid[])||coalesce(legacy,'{}'::uuid[])) user_id
      union select m.user_id from public.staff_memberships m
        where m.status='active' and m.role in('ceo','admin','hod') and m.user_id<>new.organizer_id
          and eba_private.calendar_required_source(m.user_id) is not null) x
    where x.user_id<>new.organizer_id;
    new.attendee_ids:=ids;
    if cardinality(new.attendee_ids)>100 then raise exception 'Required participants would exceed the 100-attendee limit'; end if;
  end if;
  return new;
end $$;

create or replace function public.calendar_record_participant_sources()
returns trigger language plpgsql security invoker set search_path='' as $$
declare original_json text;original_ids uuid[];imported uuid[];
begin
  if new.status<>'scheduled' or new.ends_at<=statement_timestamp() then return new; end if;
  if new.source is distinct from 'google' and new.invitation_mode in('explicit','legacy') then
    if new.invitation_mode='legacy' then return new; end if;
    delete from public.calendar_occurrence_participant_sources s
      where s.occurrence_id=new.id and s.source in('required_ceo','required_admin','required_communications_hod');
    delete from public.calendar_occurrence_participant_sources s
      where s.occurrence_id=new.id and s.source='explicit_invite' and not(s.user_id=any(new.attendee_ids));
    insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
      select new.id,p.user_id,'explicit_invite' from unnest(new.attendee_ids) p(user_id)
      where p.user_id<>new.organizer_id on conflict do nothing;
    return new;
  end if;
  delete from public.calendar_occurrence_participant_sources s
    where s.occurrence_id=new.id and s.source in('required_ceo','required_admin','required_communications_hod')
      and eba_private.calendar_required_source(s.user_id) is null;
  insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
    select new.id,p.user_id,eba_private.calendar_required_source(p.user_id)
    from unnest(new.attendee_ids) p(user_id)
    where eba_private.calendar_required_source(p.user_id) is not null on conflict do nothing;
  delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=new.id and s.source='revoked_required'
    and eba_private.calendar_required_source(s.user_id) is not null;
  if new.source='google' and coalesce(current_setting('eba.google_import',true),'')='on' then
    original_json:=coalesce(current_setting('eba.google_original_attendees',true),'[]');
    begin select coalesce(array_agg(distinct value::uuid),'{}'::uuid[]) into original_ids from jsonb_array_elements_text(original_json::jsonb) items(value);
    exception when others then original_ids:='{}'::uuid[];end;
    delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=new.id and s.source='google_invitation' and not(s.user_id=any(original_ids));
    original_json:=coalesce(current_setting('eba.google_preexisting_invites',true),'{}');
    begin select coalesce(array_agg(distinct value::uuid),'{}'::uuid[]) into imported from jsonb_array_elements_text(coalesce((original_json::jsonb)->new.provider_event_id,'[]'::jsonb)) ids(value);
    exception when others then imported:='{}'::uuid[];end;
    insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
      select new.id,p.user_id,'google_invitation' from unnest(imported) p(user_id)
      where p.user_id<>new.organizer_id and p.user_id=any(original_ids)
        and not exists(select 1 from public.calendar_occurrence_participant_sources s where s.occurrence_id=new.id and s.user_id=p.user_id and s.source='revoked_required')
      on conflict do nothing;
    delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=new.id and s.source='revoked_required' and not(s.user_id=any(original_ids));
  end if;
  return new;
end $$;

-- Replace the hosted-baseline expansion, which includes department CEO/Admin
-- and HOD accounts only. Department invitations include active, verified
-- assigned HODs and Employees even if no executive is assigned there.
create or replace function public.calendar_record_mutation_sources(p_occurrence uuid,p_explicit uuid[])
returns void language plpgsql security invoker set search_path='' as $$
declare o public.calendar_occurrences;current_ids uuid[];
begin
 select * into o from public.calendar_occurrences where id=p_occurrence;
 if not found or o.source='google' then return; end if;
 delete from public.calendar_occurrence_participant_sources where occurrence_id=o.id and source in('explicit_invite','department_invite');
 insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
  select o.id,p.user_id,'explicit_invite' from unnest(coalesce(p_explicit,'{}'::uuid[])) p(user_id)
  where p.user_id<>o.organizer_id and public.calendar_reminder_account_active(p.user_id) on conflict do nothing;
 insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
  select o.id,a.user_id,'department_invite' from public.staff_department_assignments a join public.staff_memberships m on m.user_id=a.user_id
  where a.department=any(o.department_targets) and m.status='active' and m.role in('ceo','admin','hod','staff')
   and public.calendar_reminder_account_active(a.user_id) and a.user_id<>o.organizer_id on conflict do nothing;
 delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.source='revoked_required'
  and exists(select 1 from public.calendar_occurrence_participant_sources keep where keep.occurrence_id=o.id and keep.user_id=s.user_id
   and keep.source in('explicit_invite','department_invite'));
 select coalesce(array_agg(distinct s.user_id order by s.user_id),'{}'::uuid[]) into current_ids
  from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.user_id<>o.organizer_id and s.source<>'revoked_required';
 if cardinality(current_ids)>100 then raise exception 'Selected department attendees exceed the 100-attendee limit'; end if;
 if current_ids is distinct from o.attendee_ids then
  update public.calendar_occurrences set attendee_ids=current_ids,version=version+1,updated_at=clock_timestamp() where id=o.id;
 end if;
end $$;
revoke all on function public.calendar_record_mutation_sources(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.calendar_record_mutation_sources(uuid,uuid[]) to service_role;

create or replace function eba_private.calendar_reconcile_occurrence(p_occurrence uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare o public.calendar_occurrences;next_ids uuid[];current_ids uuid[];
begin
 select * into o from public.calendar_occurrences where id=p_occurrence for update;
 if not found or o.status<>'scheduled' or o.ends_at<=statement_timestamp() then return false; end if;
 -- Existing HOD invitation arrays are historical snapshots. Only the HOD's
 -- explicit mutation endpoint changes them; membership reconciliation never
 -- infers or rewrites their invitees.
 if o.source is distinct from 'google' and o.invitation_mode in('explicit','legacy') then return false; end if;
 delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.source='department_invite'
  and not exists(select 1 from public.staff_department_assignments a where a.user_id=s.user_id and a.department=any(o.department_targets) and public.calendar_reminder_account_active(a.user_id));
 insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
  select o.id,s.user_id,'revoked_required' from public.calendar_occurrence_participant_sources s
  where s.occurrence_id=o.id and s.source in('required_ceo','required_admin','required_communications_hod') and eba_private.calendar_required_source(s.user_id) is null
   and not exists(select 1 from public.calendar_occurrence_participant_sources keep where keep.occurrence_id=o.id and keep.user_id=s.user_id and keep.source in('explicit_invite','department_invite','google_invitation','legacy_unclassified')) on conflict do nothing;
 delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.source in('required_ceo','required_admin','required_communications_hod') and eba_private.calendar_required_source(s.user_id) is null;
 if o.source is distinct from 'google' and o.invitation_mode='required' then
  insert into public.calendar_occurrence_participant_sources(occurrence_id,user_id,source)
   select o.id,m.user_id,eba_private.calendar_required_source(m.user_id) from public.staff_memberships m join auth.users u on u.id=m.user_id
   where m.status='active' and m.role in('ceo','admin','hod') and m.user_id<>o.organizer_id and eba_private.calendar_required_source(m.user_id) is not null on conflict do nothing;
 end if;
 delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.source='revoked_required' and eba_private.calendar_required_source(s.user_id) is not null;
 select coalesce(array_agg(distinct s.user_id order by s.user_id),'{}'::uuid[]) into next_ids from public.calendar_occurrence_participant_sources s where s.occurrence_id=o.id and s.user_id<>o.organizer_id and s.source<>'revoked_required';
 current_ids:=o.attendee_ids;
 if cardinality(next_ids)>100 then raise exception 'Required participants would exceed the 100-attendee limit for occurrence %',o.id; end if;
 if current_ids is distinct from next_ids then
  update public.calendar_occurrences set attendee_ids=next_ids,version=version+case when o.source is distinct from 'google' then 1 else 0 end,updated_at=clock_timestamp() where id=o.id;return true;
 end if;
 return false;
end $$;

create or replace function public.calendar_reminder_account_active(p_user uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_user and m.status='active' and m.role in('ceo','admin','hod','staff')
      and u.email ~* '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (m.role<>'hod' or exists(select 1 from public.staff_department_assignments a where a.user_id=m.user_id)));
$$;
revoke all on function public.calendar_reminder_account_active(uuid) from public,anon,authenticated;
grant execute on function public.calendar_reminder_account_active(uuid) to service_role;

create or replace function public.calendar_google_people(p_ids uuid[]) returns table(user_id uuid,email text)
language sql stable security invoker set search_path='' as $$
 select u.id,u.email::text from auth.users u join public.staff_memberships m on m.user_id=u.id
 where u.id=any(coalesce(p_ids,'{}'::uuid[])) and m.status='active'
   and m.role in('ceo','admin','hod','staff') and public.calendar_reminder_account_active(u.id);
$$;
revoke all on function public.calendar_google_people(uuid[]) from public,anon,authenticated;
grant execute on function public.calendar_google_people(uuid[]) to service_role;

-- Keep the executive mutation contract while exposing edit scope to row
-- triggers so single-occurrence edits become durable exceptions.
create or replace function public.calendar_mutate(p_actor uuid,p_request uuid,p_command text,p_occurrence uuid,p_scope text,p_version integer,p_payload jsonb default '{}')
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;base_row public.calendar_occurrences;target record;v_explicit uuid[];v_executives uuid[];v_departments text[];v_fallback uuid;v_payload jsonb;
 existing_request public.calendar_requests;wrapped_hash text;legacy_hash text;legacy_wrapper_hash text;v_after integer;
 previous text:=coalesce(current_setting('eba.calendar_required_wrapper',true),'');
 prior_explicit text:=coalesce(current_setting('eba.requested_explicit',true),'');
 prior_scope text:=coalesce(current_setting('eba.calendar_mutation_scope',true),'');
begin
 if current_user<>'service_role' then raise exception 'Server only'; end if;
 if not coalesce(eba_private.calendar_required_source(p_actor) in('required_ceo','required_admin'),false) then raise exception 'An active verified CEO or Admin account is required'; end if;
 if p_command in('create','update') then
  select coalesce(array_agg(distinct value::uuid),'{}'::uuid[]) into v_explicit from jsonb_array_elements_text(coalesce(p_payload->'attendees','[]')) ids(value);
  select coalesce(array_agg(distinct value order by value),'{}'::text[]) into v_departments from jsonb_array_elements_text(coalesce(p_payload->'departments','[]')) ids(value);
  select coalesce(array_agg(distinct selected.user_id order by selected.user_id),'{}'::uuid[]) into v_executives
   from unnest(v_explicit) selected(user_id) join public.staff_memberships m on m.user_id=selected.user_id
   where m.status='active' and m.role in('ceo','admin') and selected.user_id<>p_actor;
  if cardinality(v_executives)=0 then
   select m.user_id into v_fallback from public.staff_memberships m where m.user_id<>p_actor and m.status='active' and m.role in('ceo','admin')
    and eba_private.calendar_required_source(m.user_id) in('required_ceo','required_admin') order by m.role,m.user_id limit 1;
   if v_fallback is not null then v_executives:=array[v_fallback]; end if;
  end if;
  v_payload:=coalesce(p_payload,'{}'::jsonb)||jsonb_build_object('attendees',to_jsonb(v_executives),'eba_explicit_attendees',to_jsonb(v_explicit));
  legacy_wrapper_hash:=md5(jsonb_build_object('command',p_command,'id',p_occurrence,'scope',p_scope,'version',p_version,'payload',v_payload)::text);
  v_payload:=v_payload||jsonb_build_object('departments','[]'::jsonb,'eba_department_targets',to_jsonb(v_departments));
  if p_request is not null then
   perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
   select * into existing_request from public.calendar_requests where actor_id=p_actor and request_id=p_request;
   if found then
    wrapped_hash:=md5(jsonb_build_object('command',p_command,'id',p_occurrence,'scope',p_scope,'version',p_version,'payload',v_payload)::text);
    legacy_hash:=md5(jsonb_build_object('command',p_command,'id',p_occurrence,'scope',p_scope,'version',p_version,'payload',coalesce(p_payload,'{}'::jsonb))::text);
    if existing_request.request_hash not in(wrapped_hash,legacy_wrapper_hash,legacy_hash) then raise exception 'Request ID was already used for another change'; end if;
    return existing_request.occurrence_id;
   end if;
  end if;
  if exists(select 1 from unnest(v_explicit) selected(user_id) where not exists(select 1 from public.staff_memberships m where m.user_id=selected.user_id
    and m.status='active' and m.role in('ceo','admin','hod','staff') and public.calendar_reminder_account_active(m.user_id))) then
   raise exception 'Select only active, verified CEO, Admin, HOD or Employee attendees'; end if;
  if cardinality(v_departments)>5 or exists(select 1 from unnest(v_departments) d where d not in('graphics','development','communications','events','marketing')) then raise exception 'Invalid department selection'; end if;
  if exists(select 1 from unnest(v_departments) d where not exists(select 1 from public.staff_department_assignments a join public.staff_memberships m on m.user_id=a.user_id
    where a.department=d and m.status='active' and m.role in('ceo','admin','hod','staff') and public.calendar_reminder_account_active(m.user_id))) then
   raise exception 'Each selected department must have an active, verified company assignment'; end if;
  if cardinality(v_executives)=0 then raise exception 'An additional active CEO or Admin is required to schedule this meeting'; end if;
 else v_explicit:='{}'::uuid[];v_departments:='{}'::text[]; end if;
 -- The hosted v1 validator accepts executive invitees and requires a CEO/Admin
 -- assignment in every department. It receives only executives; verified
 -- department targets are validated and persisted by this wrapper.
 perform set_config('eba.calendar_required_wrapper','on',true);
 perform set_config('eba.calendar_mutation_scope',p_scope,true);
 perform set_config('eba.requested_explicit',to_jsonb(v_explicit)::text,true);
 v_id:=public.calendar_mutate_v1(p_actor,p_request,p_command,p_occurrence,p_scope,p_version,coalesce(v_payload,p_payload));
 perform set_config('eba.requested_explicit',prior_explicit,true);
 perform set_config('eba.calendar_mutation_scope',prior_scope,true);
 if p_command in('update','cancel') and p_scope='remaining' then
  select version into v_after from public.calendar_occurrences where id=p_occurrence;
  if v_after is null or v_after<=p_version then raise exception 'Selected occurrence was not changed; refresh and edit or cancel this occurrence only'; end if;
 end if;
 if p_command in('create','update') then
  select * into base_row from public.calendar_occurrences where id=v_id;
  if found then
   for target in select id from public.calendar_occurrences where series_id=base_row.series_id and status='scheduled' and ends_at>statement_timestamp()
     and ((p_command='create') or id=base_row.id or (p_scope='remaining' and ordinal>=base_row.ordinal))
     and (p_command='create' or p_scope<>'remaining' or not individual_override) order by ordinal
   loop
    -- calendar_mutate_v1 deliberately receives only the executive subset. Put
    -- the validated explicit audience back onto every occurrence produced by
    -- this wrapper (including each row of a newly-created weekly series), so
    -- Employee RLS and reminders see the same invitees as provenance does.
    update public.calendar_occurrences occurrence
      set department_targets=v_departments,
          attendee_ids=(select coalesce(array_agg(distinct selected.user_id order by selected.user_id),'{}'::uuid[])
            from unnest(coalesce(occurrence.attendee_ids,'{}'::uuid[])||coalesce(v_explicit,'{}'::uuid[])) selected(user_id)
            where selected.user_id<>occurrence.organizer_id)
      where occurrence.id=target.id and occurrence.source is distinct from 'google';
    perform public.calendar_record_mutation_sources(target.id,v_explicit);
   end loop;
  end if;
 end if;
 perform set_config('eba.calendar_required_wrapper',previous,true);
 return v_id;
end $$;
revoke all on function public.calendar_mutate(uuid,uuid,text,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.calendar_mutate(uuid,uuid,text,uuid,text,integer,jsonb) to service_role;

-- A single guarded HOD mutation endpoint supports explicit participants and
-- ownership. Request locking and the existing request table make retries safe.
create or replace function public.calendar_hod_mutate(
 p_actor uuid,p_request uuid,p_command text,p_occurrence uuid,p_scope text,p_version integer,p_payload jsonb default '{}')
returns uuid language plpgsql security invoker set search_path='' set timezone='Africa/Lagos' as $$
declare r public.calendar_occurrences; s public.calendar_series; existing public.calendar_requests;
  v_title text;v_agenda text;v_start timestamptz;v_end timestamptz;v_until date;v_frequency text;
  v_attendees uuid[];v_id uuid;v_hash text;v_series uuid;v_count integer;i integer;v_first uuid;v_selected_updated boolean:=false;
begin
 if current_user<>'service_role' then raise exception 'Server only'; end if;
 if not eba_private.hod_dashboard_member(p_actor) then raise exception 'Active assigned HOD required'; end if;
 if p_request is null or p_command is null or p_scope is null or p_command not in('create','update','cancel') or p_scope not in('one','remaining') then raise exception 'Invalid meeting command'; end if;
 if p_command='create' and (p_scope<>'one' or p_occurrence is not null) then raise exception 'Invalid meeting creation scope'; end if;
 v_hash:=md5(jsonb_build_object('command',p_command,'id',p_occurrence,'scope',p_scope,'version',p_version,'payload',coalesce(p_payload,'{}'::jsonb))::text);
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
 select * into existing from public.calendar_requests where actor_id=p_actor and request_id=p_request;
 if found then if existing.request_hash<>v_hash then raise exception 'Request ID was already used for another change'; end if; return existing.occurrence_id; end if;
 if p_command<>'create' then
   select * into r from public.calendar_occurrences where id=p_occurrence and organizer_id=p_actor for update;
   if not found or r.source='google' then raise exception 'Meeting unavailable or you are not its organizer'; end if;
   if r.status<>'scheduled' or r.ends_at<=statement_timestamp() then raise exception 'This occurrence is cancelled or has ended'; end if;
   if p_version is null or r.version is distinct from p_version then raise exception 'Meeting changed. Refresh before editing'; end if;
   if p_scope='remaining' and r.individual_override then
     raise exception 'Selected occurrence is an individual exception; edit or cancel this occurrence only';
   end if;
   select * into s from public.calendar_series where id=r.series_id for update;
   v_id:=r.id;v_series:=r.series_id;
   if p_command='cancel' then
     if p_scope='remaining' then
       update public.calendar_series set cancelled_from=least(coalesce(cancelled_from,r.ordinal),r.ordinal) where id=r.series_id;
       update public.calendar_occurrences set status='cancelled',cancellation_reason='series',version=version+1,updated_at=clock_timestamp(),sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_cancel' end
        where series_id=r.series_id and status='scheduled' and ends_at>statement_timestamp()
          and not individual_override and ordinal>=r.ordinal;
     else
       update public.calendar_occurrences set status='cancelled',cancellation_reason='organizer',version=version+1,updated_at=clock_timestamp(),sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_cancel' end where id=r.id;
     end if;
     insert into public.calendar_requests values(p_actor,p_request,v_hash,v_id,clock_timestamp());return v_id;
   end if;
 end if;
 v_title:=btrim(p_payload->>'title');v_agenda:=nullif(btrim(p_payload->>'agenda'),'');v_start:=(p_payload->>'startsAt')::timestamptz;v_end:=(p_payload->>'endsAt')::timestamptz;
 v_frequency:=p_payload->>'frequency';if p_command<>'create' then v_frequency:=coalesce(v_frequency,r.frequency);end if;v_until:=(p_payload->>'until')::date;
 if v_title is null or length(v_title) not between 1 and 160 or length(v_agenda)>4000 or v_start is null or v_end is null or v_start<=statement_timestamp() or v_end<=v_start or v_end>v_start+interval '24 hours' then raise exception 'Invalid title, agenda or meeting times'; end if;
 if v_frequency is null or v_frequency not in('once','weekly') or (v_frequency='weekly' and (v_until is null or v_until<(v_start at time zone 'Africa/Lagos')::date or v_until>(v_start at time zone 'Africa/Lagos')::date+364)) then raise exception 'Weekly end date must be within 52 weeks'; end if;
 if v_frequency='once' then v_until:=null; end if;
 select coalesce(array_agg(distinct value::uuid),'{}'::uuid[]) into v_attendees from jsonb_array_elements_text(coalesce(p_payload->'attendees','[]')) ids(value);
 if cardinality(v_attendees) not between 1 and 100 or exists(select 1 from unnest(v_attendees) x where x=p_actor or not public.calendar_reminder_account_active(x)) then raise exception 'Select 1 to 100 other active, verified company participants'; end if;
 if p_command='create' then
   v_series:=p_request;insert into public.calendar_series(id,organizer_id,frequency,recurrence_until) values(v_series,p_actor,v_frequency,v_until);
   v_count:=case when v_frequency='weekly' then ((v_until-(v_start at time zone 'Africa/Lagos')::date)/7)+1 else 1 end;
   for i in 0..v_count-1 loop
     insert into public.calendar_occurrences(series_id,organizer_id,ordinal,original_starts_at,title,agenda,starts_at,ends_at,frequency,recurrence_until,attendee_ids,department_targets,invitation_mode,individual_override)
       values(v_series,p_actor,i,v_start+i*interval '7 days',v_title,v_agenda,v_start+i*interval '7 days',v_end+i*interval '7 days',v_frequency,v_until,v_attendees,'{}','explicit',false) returning id into v_id;
     if i=0 then v_first:=v_id;end if;
     perform public.calendar_record_mutation_sources(v_id,v_attendees);
   end loop;
   v_id:=v_first;
 elsif p_scope='remaining' and s.frequency='weekly' then
   if v_frequency<>'weekly' then raise exception 'Keep the weekly recurrence type; change one occurrence or start a new series'; end if;
   update public.calendar_series set recurrence_until=v_until where id=r.series_id;
   v_count:=((v_until-(v_start at time zone 'Africa/Lagos')::date)/7)+1;
   for i in 0..v_count-1 loop
     if s.cancelled_from is not null and r.ordinal+i>=s.cancelled_from then continue; end if;
     v_id:=null;
     insert into public.calendar_occurrences(series_id,organizer_id,ordinal,original_starts_at,title,agenda,starts_at,ends_at,frequency,recurrence_until,attendee_ids,department_targets,invitation_mode,individual_override)
       values(r.series_id,p_actor,r.ordinal+i,v_start+i*interval '7 days',v_title,v_agenda,v_start+i*interval '7 days',v_end+i*interval '7 days','weekly',v_until,v_attendees,'{}','explicit',false)
       on conflict(series_id,ordinal) do update set title=excluded.title,agenda=excluded.agenda,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
         frequency='weekly',recurrence_until=excluded.recurrence_until,attendee_ids=excluded.attendee_ids,department_targets='{}',
         invitation_mode='explicit',
         status='scheduled',cancellation_reason=null,version=calendar_occurrences.version+1,updated_at=clock_timestamp(),
         sync_status=case when calendar_occurrences.provider_event_id is null then 'pending_setup' else 'pending_update' end
       where (calendar_occurrences.status='scheduled' or calendar_occurrences.cancellation_reason='series_shortened')
         and calendar_occurrences.ends_at>statement_timestamp()
         and not calendar_occurrences.individual_override
       returning id into v_id;
     if v_id=r.id then v_selected_updated:=true; end if;
     if v_id is not null then
       delete from public.calendar_occurrence_participant_sources ps where ps.occurrence_id=v_id and ps.user_id<>all(v_attendees);
       perform public.calendar_record_mutation_sources(v_id,v_attendees);
     end if;
   end loop;
   if not v_selected_updated then raise exception 'Selected occurrence was not updated; refresh and edit the occurrence individually'; end if;
   update public.calendar_occurrences set status='cancelled',cancellation_reason='series_shortened',version=version+1,updated_at=clock_timestamp(),sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_cancel' end
     where series_id=r.series_id and ordinal>=r.ordinal+v_count and ends_at>statement_timestamp()
       and not individual_override and status='scheduled';
   v_id:=r.id;
 else
   update public.calendar_occurrences set title=v_title,agenda=v_agenda,starts_at=v_start,ends_at=v_end,attendee_ids=v_attendees,department_targets='{}',invitation_mode='explicit',individual_override=true,version=version+1,updated_at=clock_timestamp(),sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_update' end where id=r.id;
   delete from public.calendar_occurrence_participant_sources s where s.occurrence_id=r.id and s.user_id<>all(v_attendees);
   perform public.calendar_record_mutation_sources(r.id,v_attendees);
   v_id:=r.id;
 end if;
 insert into public.calendar_requests values(p_actor,p_request,v_hash,v_id,clock_timestamp());return v_id;
end $$;
revoke all on function public.calendar_hod_mutate(uuid,uuid,text,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.calendar_hod_mutate(uuid,uuid,text,uuid,text,integer,jsonb) to service_role;

-- Preserve the old create entry point for compatibility, now using the
-- explicit-only validator and same idempotent mutation path.
create or replace function public.calendar_hod_create(p_actor uuid,p_request uuid,p_payload jsonb)
returns uuid language sql security invoker set search_path='' as $$
 select public.calendar_hod_mutate(p_actor,p_request,'create',null,'one',null,p_payload);
$$;
revoke all on function public.calendar_hod_create(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.calendar_hod_create(uuid,uuid,jsonb) to service_role;

-- Employees may read only their own meeting reminders, and only while the
-- occurrence still lists them explicitly at the current reminder revision.
drop policy if exists "Calendar alerts require current occurrence visibility" on public.hub_notifications;
create policy "Calendar alerts require current occurrence visibility" on public.hub_notifications as restrictive for all to authenticated
 using(calendar_occurrence_id is null or exists(select 1 from public.calendar_occurrences o where o.id=calendar_occurrence_id
   and o.reminder_revision=calendar_revision and (o.organizer_id=(select auth.uid()) or (select auth.uid())=any(o.attendee_ids))
   and ((select public.calendar_access()) or (select eba_private.employee_calendar_member()))))
 with check(calendar_occurrence_id is null or exists(select 1 from public.calendar_occurrences o where o.id=calendar_occurrence_id
   and o.reminder_revision=calendar_revision and (o.organizer_id=(select auth.uid()) or (select auth.uid())=any(o.attendee_ids))
   and ((select public.calendar_access()) or (select eba_private.employee_calendar_member()))));
drop policy if exists "Read own authorized alerts" on public.hub_notifications;
create policy "Read own authorized alerts" on public.hub_notifications for select to authenticated
 using(recipient_id=(select auth.uid()) and ((eba_private.connect_is_active(auth.uid()) and (conversation_id is null or eba_private.connect_can_read(conversation_id)))
   or (calendar_occurrence_id is not null and eba_private.employee_calendar_member())));
drop policy if exists "Mark own authorized alerts read" on public.hub_notifications;
create policy "Mark own authorized alerts read" on public.hub_notifications for update to authenticated
 using(recipient_id=(select auth.uid()) and ((eba_private.connect_is_active(auth.uid()) and (conversation_id is null or eba_private.connect_can_read(conversation_id)))
   or (calendar_occurrence_id is not null and eba_private.employee_calendar_member())))
 with check(recipient_id=(select auth.uid()) and read_at is not null and ((eba_private.connect_is_active(auth.uid()) and (conversation_id is null or eba_private.connect_can_read(conversation_id)))
   or (calendar_occurrence_id is not null and eba_private.employee_calendar_member())));

notify pgrst,'reload schema';
commit;

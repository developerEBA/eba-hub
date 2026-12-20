-- DESTRUCTIVE: the user explicitly approved these three invitation UUIDs.
-- This single transaction locks and verifies all three before deletion. It
-- aborts unless all rows exist, are named Damian/Damien, and are not protected
-- test identities. Do not broaden the UUID list or remove the guards.
-- This script deletes only public.staff_access_invites rows. It never deletes
-- Auth users, memberships, department assignments, audit entries or other data.
begin;

create temporary table approved_staff_invitation_ids (
  id uuid primary key
) on commit drop;

insert into pg_temp.approved_staff_invitation_ids(id) values
  ('204b2074-5b8b-4b53-b763-8e7b50e0e84c'),
  ('1f8a76d8-1a87-48b4-9def-44ce98eab556'),
  ('25ae980b-4608-44b2-b689-82487d934890');

-- Show the exact target rows inside this transaction; the guard below must
-- confirm these are the approved Damian/Damien invitations before deleting.
select invite.id as approved_invitation_id,
       invite.name,
       invite.email,
       invite.role,
       invite.department,
       invite.status,
       invite.created_at
from public.staff_access_invites as invite
join pg_temp.approved_staff_invitation_ids as approved on approved.id = invite.id
order by invite.id;

do $guard$
declare
  v_invites regclass := to_regclass('public.staff_access_invites');
  v_approved_count bigint;
  v_matching_count bigint;
  v_damian_count bigint;
  v_foreign_key_count bigint;
begin
  if v_invites is null then
    raise exception 'public.staff_access_invites is absent; nothing was deleted';
  end if;

  select count(*) into v_approved_count from pg_temp.approved_staff_invitation_ids;
  if v_approved_count <> 3 then
    raise exception 'Expected exactly three approved invitation UUIDs; nothing was deleted';
  end if;

  -- Lock the approved records before validating identity and dependencies.
  perform invite.id
  from public.staff_access_invites as invite
  join pg_temp.approved_staff_invitation_ids as approved on approved.id = invite.id
  for update of invite;

  select count(*) into v_matching_count
  from pg_temp.approved_staff_invitation_ids as approved
  join public.staff_access_invites as invite on invite.id = approved.id;
  if v_matching_count <> 3 then
    raise exception 'Expected exactly three matching invitation records; nothing was deleted';
  end if;

  select count(*) into v_damian_count
  from pg_temp.approved_staff_invitation_ids as approved
  join public.staff_access_invites as invite on invite.id = approved.id
  where lower(btrim(invite.name)) ~ '(^|[^[:alpha:]])dami(a|e)n([^[:alpha:]]|$)';
  if v_damian_count <> 3 then
    raise exception 'The approved UUIDs do not all match Damian/Damien invitation records; nothing was deleted';
  end if;

  if exists (
    select 1
    from pg_temp.approved_staff_invitation_ids as approved
    join public.staff_access_invites as invite on invite.id = approved.id
    where lower(btrim(invite.email)) in (
      'eba-ceo-test@enibrand.com',
      'eba-admin-test@enibrand.com',
      'hub-hod-test@enibrand.com',
      'hub-employee-test@enibrand.com',
      'hub-admin-test@enibrand.com',
      'eba-calendar-uninvited-test@enibrand.com',
      'eba-recognition-test@enibrand.com'
    )
  ) then
    raise exception 'A confirmed test identity is selected; nothing was deleted';
  end if;

  select count(*) into v_foreign_key_count
  from pg_constraint as con
  where con.contype = 'f' and con.confrelid = v_invites::oid;
  if v_foreign_key_count > 0 then
    raise exception 'Inbound foreign keys exist for staff_access_invites; inspect the preview and resolve dependencies first';
  end if;
end
$guard$;

delete from public.staff_access_invites as invite
using pg_temp.approved_staff_invitation_ids as approved
where invite.id = approved.id
  and lower(btrim(invite.name)) ~ '(^|[^[:alpha:]])dami(a|e)n([^[:alpha:]]|$)'
  and lower(btrim(invite.email)) not in (
    'eba-ceo-test@enibrand.com',
    'eba-admin-test@enibrand.com',
    'hub-hod-test@enibrand.com',
    'hub-employee-test@enibrand.com',
    'hub-admin-test@enibrand.com',
    'eba-calendar-uninvited-test@enibrand.com',
    'eba-recognition-test@enibrand.com'
  )
returning invite.id as deleted_invitation_id,
          invite.name,
          invite.email,
          invite.role,
          invite.department,
          invite.status,
          invite.created_at;

commit;

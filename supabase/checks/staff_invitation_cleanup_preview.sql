-- READ ONLY. Shows every staff invitation without exposing token_hash.
-- Exact test identities are protected by email equality, never by name matching.
-- First run with approved_invitation_ids empty to review the full list. After
-- review, paste only specifically approved UUIDs into the CTE and rerun to see
-- the exact rows the separate corrective script would delete.
begin transaction read only;

select current_database() as database_name,
       to_regclass('public.staff_access_invites') as invitation_table,
       current_user as inspection_role;

with confirmed_test_identities(email, evidence) as (
  values
    ('eba-ceo-test@enibrand.com', 'docs/calendar-part1.md and calendar_part2.md'),
    ('eba-admin-test@enibrand.com', 'confirmed test identity supplied for this cleanup'),
    ('hub-hod-test@enibrand.com', 'confirmed test identity supplied for this cleanup'),
    ('hub-employee-test@enibrand.com', 'confirmed test identity supplied for this cleanup'),
    ('hub-admin-test@enibrand.com', 'docs/calendar-part1.md and calendar_part2.md'),
    ('eba-calendar-uninvited-test@enibrand.com', 'supabase/checks/calendar_part1_preflight.sql'),
    ('eba-recognition-test@enibrand.com', 'supabase/checks/recognition_evidence_reviews.sql')
),
approved_invitation_ids(id) as (
  -- After review only, replace with: select unnest(array['<approved-uuid>'::uuid])
  select unnest(array[]::uuid[])
)
select i.id as invitation_id,
       i.name,
       i.email,
       i.role,
       i.department,
       i.status as stored_status,
       case when i.status = 'pending' and i.expires_at <= clock_timestamp()
            then 'expired' else i.status end as effective_status,
       i.created_at,
       i.expires_at,
       i.accepted_at,
       i.invited_by,
       i.account_id,
       case when t.email is not null then 'CONFIRMED TEST IDENTITY - KEEP'
            else 'REVIEW IDENTITY BEFORE APPROVAL' end as test_identity_review,
       t.evidence as test_identity_evidence,
       lower(btrim(i.name)) ~ '(^|[^[:alpha:]])dami(a|e)n([^[:alpha:]]|$)' as name_mentions_damian_or_damien,
       a.id is not null as selected_for_deletion_if_approved
from public.staff_access_invites as i
left join confirmed_test_identities as t on lower(btrim(i.email)) = t.email
left join approved_invitation_ids as a on a.id = i.id
order by i.created_at desc, i.id;

-- Inbound foreign keys must be reviewed before any approved deletion.
select con.conname as foreign_key_name,
       con.conrelid::regclass as referencing_table,
       pg_get_constraintdef(con.oid) as definition
from pg_constraint as con
where con.contype = 'f'
  and con.confrelid = to_regclass('public.staff_access_invites')
order by con.conrelid::regclass::text, con.conname;

rollback;

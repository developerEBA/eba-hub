-- Read-only verification for Employee announcements.
select to_regprocedure('eba_private.employee_announcement_member()') is not null as employee_gate_installed,
 position('employee_announcement_member' in pg_get_functiondef('eba_private.announcement_recipient_access(uuid,integer)'::regprocedure))>0 as employee_recipient_gate,
 position('announcement_recipient_access' in pg_get_functiondef('public.announcement_next()'::regprocedure))>0 as pending_feed_scoped,
 position('employee_announcement_member' in pg_get_expr(polqual,polrelid))>0 as own_ack_read_policy
from pg_policy where polrelid='public.announcement_acknowledgements'::regclass and polname='Users read own announcement acknowledgements';
select status,audience_type,count(*) as current_published
from public.announcements a join public.announcement_revisions r
 on r.announcement_id=a.id and r.revision=a.current_revision
where a.status='published' and r.published_at is not null and r.superseded_at is null and r.archived_at is null
 and (r.expires_at is null or r.expires_at>statement_timestamp())
group by status,audience_type order by audience_type;

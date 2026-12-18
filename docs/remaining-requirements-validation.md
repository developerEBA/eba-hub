# Remaining requirements validation

## Performance evidence

Source inspection found duplicate scoped work in the dashboard shell: Overview and Messages loaded `connect_unread_counts`, then the shell issued the same user-scoped RPC again. The shell now accepts the already-loaded count on those routes and falls back to the RPC only on routes that do not pass one. Employee Overview also passes its Calendar eligibility result to the shell instead of repeating the membership check. This reduces those duplicate RPCs from two to one per rendered page; it does not establish a wall-clock improvement.

No authenticated production-like session or hosted database timing was available in this checkout. No before/after latency or bundle improvement is claimed. To measure: use the same authorized test accounts and role, device, browser version, network, production build, database region, and cache state; run at least 10 cold and 10 warm navigations each to Overview, Messages, Projects, and Announcements; export DevTools network HARs and record route TTFB/LCP, duplicate RPC counts, transferred JS, and realtime/polling requests. Compare medians and p95s, keeping cold and warm runs separate. Repeat with account switching and logout to confirm counts and cached state remain user-scoped. Capture hosted query plans only with read-only access and representative authorized queries.

## Test account checklist

- CEO and Admin accounts: publish an announcement, inspect its tracking page, and confirm only management can open that page.
- Active HOD/Employee accounts from two departments: verify only current authorized announcement content and granted client references are visible.
- A permitted client editor and a read-only grantee: verify their separate update/upload permissions; verify an unrelated user cannot list, search, read, preview, or download the record or files.
- Change a grantee's department and deactivate another test member; retry direct record and asset URLs and confirm access is denied.
- On a disposable HOD/Employee account with queued test push data and unfinished assigned/created tasks, deactivate from an already signed-in session; confirm access denial, queue suppression, retained history, and that tasks remain assigned pending explicit reassignment.
- Verify existing-account invitation links direct the account holder to sign-in/recovery and never replace an existing password.
- With the consolidated migration installed in a disposable database, run `supabase/tests/private_personal_calendar_entries_security.sql` to exercise cross-client metadata and Storage denial, authorized client edits, service-role audit writes, inactive announcement tracking, separate view/acknowledgement timestamps, department audience snapshots, legacy portal denial, and Admin-only historical revocation.
- Confirm a previously issued client/portal Storage signed URL is rejected after its own expiry; before expiry, signed URLs remain bearer credentials and cannot be individually revoked without deleting the stored object. The app uses authenticated download routes for these files and does not mint such URLs.
- For deactivation, inject Auth-ban, outbox-update, and subscription-delete failures independently. Confirm the membership fence still denies requests, retries repeat cleanup safely, and reactivation restores the captured pre-existing Auth ban before enabling membership.

The consolidated pending migration is `20261218001000_private_personal_calendar_entries.sql`; it bundles the former 011/012 destination changes, 013 tracking/reference changes, portal lockout, and 014 staff lifecycle changes. Apply once after reviewing `supabase/checks/remaining_requirements_preflight.sql`; use `supabase/checks/remaining_requirements_verification.sql` afterward. `supabase/checks/approval_submission_diagnostic.sql` stays separate and read-only.

Automated source/mock tests do not establish database behavior. The preflight, verifier, and rollback-only SQL regression were not executed because PostgreSQL/Docker are unavailable in this environment. No hosted SQL or authenticated browser test was run.

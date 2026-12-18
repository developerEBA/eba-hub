# EBA Hub rollout handoff

## Installation status

The status list below reflects the manual rollout facts supplied for this review, not a database connection or a migration-history query.

| Status | Migration / observation |
| --- | --- |
| Confirmed applied | `20261216000200_calendar_employee_hod_meetings.sql` |
| Confirmed applied | `20261217001800_web_push_outbox.sql` |
| Confirmed applied | `20261218000100_employee_department_plans.sql` |
| Confirmed applied | `20261217000700_employee_games_access.sql` |
| Confirmed applied | `20261217001400_game_colleague_challenges.sql` |
| Confirmed applied | `20261218000500_game_group_challenges.sql` |
| Games checks passed | All seven Games installation checks passed, per the supplied rollout confirmation. This does not imply live invitation-push behavior was exercised. |
| Unknown | Every other rollout migration, including `20261216000100`, `20261217000100`–`20261217000600`, `20261217000800`–`20261217001300`, `20261217001500`–`20261217001700`, and `20261218000200`–`20261218000400`, `20261218000600`–`20261218000900` |
| Live behavior pending | Employee Calendar is empty; attendees on existing meetings are not confirmed. VAPID configuration is saved, while device registration and background delivery are unverified. |

Run [eba_hub_rollout_preflight.sql](../supabase/checks/eba_hub_rollout_preflight.sql) first. It reports one JSON result with actual object presence, columns/defaults, function definitions/signatures, grants, constraints, policies and triggers. Object presence cannot prove behavior. Compare the installed definitions against the reviewed migrations and database regression scripts before applying any absent migration. Do not infer installation from this document or earlier implementation reports.

## Candidate dependency order

These are candidates, not a declaration that every entry is pending. Check each against the preflight and verified migration history. Skip only migrations confirmed installed; stop if a prerequisite or definition differs.

1. Calendar baseline: `20261216000100_calendar_executive_meeting_policy.sql`; `20261216000200_calendar_employee_hod_meetings.sql` (confirmed applied; skip).
2. Employee foundations, in order: `20261217000100_employee_task_progress.sql`, `20261217000200_employee_approval_requests.sql`, `20261217000300_employee_projects.sql`, `20261217000400_employee_projects_personal_bulk.sql`, `20261217000500_employee_approval_decision_notifications.sql`, `20261217000600_employee_connect_access.sql`.
3. Games / announcements / task provenance: `20261217000700_employee_games_access.sql` (confirmed applied; skip), `20261217000800_employee_announcements.sql`, `20261217000900_projects_provenance_and_today_focus.sql`, `20261217001000_task_deadline_reminders.sql`.
4. Recognition: `20261217001100_employee_month_result_visibility.sql`, `20261217001200_employee_month_ballots.sql`, `20261217001300_employee_month_admin_publication.sql`.
5. Games / probes / Connect: `20261217001400_game_colleague_challenges.sql` (confirmed applied; skip), `20261217001500_employee_announcement_access_probe.sql`, `20261217001600_employee_connect_access_probe.sql`, `20261217001700_connect_active_chat_notifications.sql`; `20261217001800_web_push_outbox.sql` (confirmed applied; skip).
6. Employee plans: `20261218000100_employee_department_plans.sql` (confirmed applied; skip).
7. Task and workflow follow-ups: `20261218000200_task_assignment_completion_updates.sql`, `20261218000300_workflow_event_notifications.sql`, `20261218000400_hod_overview_scopes.sql`.
8. Games/voting follow-ups: `20261218000500_game_group_challenges.sql` (confirmed applied; skip), `20261218000600_employee_month_voting_scope.sql`, `20261218000700_games_web_push_and_expiry.sql`.
9. New forward corrections prepared in this review: `20261218000800_employee_project_recipient_scope.sql`, then `20261218000900_games_current_invitation_eligibility.sql`.

`18000800` resolves the task assignment discrepancy without changing `18000200`: every role may create and edit its own personal tasks; CEO/Admin may assign to active verified Employees, HODs and Admins; HOD may assign to Employees and HOD peers who share an assigned department; Employees cannot assign to other people. The picker and save RPC use the same role and department rules. HOD-to-HOD approval reviewer routing remains a separate workflow permission. `18000900` makes pending game invitation pushes fail closed if the invited account is no longer eligible or no seat remains. `18000700` is still required for expiry and game-response notifications; it is not duplicated by `18000900`.

## Games review

The local `17000700` candidate allows game alert `is_mention` values absent/null/false in the game-specific check and rejects true. Its preflight validates the installed default is `false`; it retains the existing notification-shape constraint and branches. The eight-argument `games_commit` explicitly rejects a null version before comparing it; its seven-argument wrapper passes through to the guarded function. Lobby/version mutation checks and request/action/payload/room bindings remain in place. `17001400` supports one colleague challenges; `18000500` supports up to three invitees for Ludo/Trivia and one for two-player games. Current selection filters use the active verified company colleague helper, including eligible HODs across departments, without changing department-chat policy.

`supabase/tests/employee_games_access_regression.sql` exercises a real invitation trigger insert while omitting `is_mention`, checks the actual installed default, relaxes NOT NULL only within a rollback transaction to test null acceptance, rejects true, and calls the eight-argument commit with null version. It is executable PostgreSQL test SQL but was not executed. `18000900` must follow `18000700`, which depends on the earlier Game invitation/Web Push functions.

## Calendar manual validation (test accounts only)

Use one future company meeting and accounts whose organizer/attendee permissions are already authorized. Have an Admin organize it, explicitly select one Employee and one HOD (or use an explicitly selected department audience), and save one single occurrence. Confirm both selected users see the same event in Calendar and the Overview preview; confirm an uninvited Employee cannot open it by direct URL/API. Then edit a weekly series using the explicit “this occurrence” and “this and following” scopes: check that one-occurrence edits preserve the other weeks, remaining-series changes retain selected participants, and a manually overridden occurrence remains unchanged. Do not infer attendees from a title or silently update historical invitation lists. Manage Google-imported meetings only through the provider flow. No meeting was created or saved during this local review.

## Desktop notification validation

The protected endpoint is `POST /api/calendar/sync`. `X-EBA-Worker-Mode: work-push-only` delivers ordinary inbox-backed Web Push without running Good Vibes or calendar jobs; `web-push-only` retains the existing combined ordinary + Good Vibes mode. For local development, run `npm run dev` in one PowerShell window and `npm run calendar:push-worker` in another; the worker polls work alerts every five seconds and logs aggregate counts only. For a one-off local request, load the secret from `.env.local` without printing it and call:

```powershell
$secretLine = Get-Content .env.local | Where-Object { $_ -match '^CALENDAR_SYNC_SECRET=' } | Select-Object -First 1
$env:CALENDAR_SYNC_SECRET = $secretLine.Substring('CALENDAR_SYNC_SECRET='.Length).Trim().Trim('"').Trim("'")
Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/calendar/sync' -Headers @{ Authorization = "Bearer $env:CALENDAR_SYNC_SECRET"; 'X-EBA-Worker-Mode' = 'work-push-only' }
```

The local `scripts/calendar-worker.mjs --tasks-only` mode remains dedicated to task reminders; `--push-only` is the separate five-second work-alert loop. Repository inspection found no hosted cron/scheduler configuration. Production delivery still requires an independently hosted event-driven worker or persistent poller that posts to the deployed endpoint with the authorization header and `X-EBA-Worker-Mode: work-push-only`, plus server-side `CALENDAR_SYNC_SECRET`, Supabase service credential, and VAPID public/private/subject variables. Do not put secrets in the client or a committed scheduler file. A once-per-minute cron is too slow for prompt work alerts.

Good Vibes uses its own `good-vibes-only` worker mode, user preference, schedule state and push outbox. Schedule it independently (a one-minute cadence is adequate) and do not use compatibility mode `web-push-only`, which runs both systems. Apply `20261218001600_good_vibes_automation.sql` after its preflight check before enabling it. Delivery selects only one most recently updated eligible device subscription per user for each message; disabling Good Vibes skips queued messages without affecting work alerts. Timing and weekday working hours are enforced at schedule, claim and retry; prior-day messages are skipped. Defaults are 09:00–17:00 Africa/Lagos.

Use two test accounts and two devices/browser profiles for live validation: enable permission on each device; verify a subscription is attached to the signed-in account; send an eligible message/request/task/meeting event from one account; check inbox and foreground bell; check background tab/minimized/closed Hub delivery; open the alert and confirm protected navigation; sign out/switch account and ensure the prior endpoint is removed or cannot receive; test denied permission and OS/browser settings. Check active-chat suppression, no sender self-alert, one event per retry, and badge clear/read behavior. Record actual timings. Do not claim these live cases from local tests.

## PostgreSQL behavior tests

- `supabase/tests/employee_games_access_regression.sql`
- `supabase/tests/task_deadline_reminders_workflow.sql`
- `supabase/tests/web_push_outbox_regression.sql`

Run only in a disposable local PostgreSQL/Supabase stack after matching migrations. The regression SQL has not been run here; `psql` was unavailable in this environment. The source-based Node suites do not replace PostgreSQL execution.

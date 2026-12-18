# Task deadline reminders

Task deadlines are date-only. EBA Hub treats the deadline as a Lagos calendar date and schedules one reminder for **09:00 WAT on the preceding Lagos calendar day**. The alert says the deadline date and does not imply a due time.

If a task is first assigned or its deadline is changed after that reminder time but before the deadline date passes, the reminder is queued for the next existing worker cycle. Tasks already past their deadline are not reminded. If the worker is offline at the scheduled time, the durable reminder is delivered on its next cycle only while the task is still open, assigned to the same active recipient, and unchanged at the stored revision.

Department-plan reminders recheck current read eligibility at scheduling, delivery, and inbox visibility. CEO/Admin must retain active verified company membership; HOD/Employee recipients must still have an active assignment to the plan's department. The service worker checks the queued recipient ID directly, because `auth.uid()` is null when its RPC runs as `service_role`. Sent and cancelled rows keep their original `scheduled_for` value for audit/history; the worker selects only `status='scheduled'` rows.

Task deadline reminders run through the existing protected `POST /api/calendar/sync` worker cycle. The route attempts task reminders first, before call-ending, Google import/sync and calendar reminders, and isolates those jobs so a failure in one does not skip the task queue. The worker reports only aggregate `available`, `delivered`, `cancelled` and `checked` counts for task reminders, including when another job causes the endpoint to return HTTP 503. No task title, recipient or credential is logged. The job and inbox alert are stored transactionally and deduplicated by task revision and recipient. Completion, reassignment, deadline edits, plan visibility changes, and subsequent revisions invalidate pending work. RLS rechecks the current assignment before a task alert can be read or marked read.

## Local development

Automatic local processing requires **both** the Next.js server and the polling worker. From the repository root, use two terminals:

```powershell
# Terminal 1
npm run dev

# Terminal 2
npm run calendar:worker
```

The worker immediately POSTs to `http://localhost:3000/api/calendar/sync`, then repeats every 60 seconds after each request finishes. Keep the dev server on port 3000; the worker URL is fixed. `.env.local` must contain the app's Supabase URL and server-only service credential (`SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`) and `CALENDAR_SYNC_SECRET` (at least 32 characters). The worker loads that same file and sends its secret as a Bearer header; restart both processes after changing it. Keep all credential values private. The task reminder migration must already be installed in the database referenced by the app's Supabase URL. The route reports `task_deadline_reminders=available|unavailable delivered=N cancelled=N checked=N` in the worker terminal; `available=false` means the RPC/configuration is unavailable, not that the queue is empty.

For a verification cycle that cannot run Google sync, imports, meeting-ending, or calendar meeting reminders, use this instead of the normal worker command in Terminal 2:

```powershell
npm run calendar:worker -- --tasks-only
```

This sets the authenticated `X-EBA-Worker-Mode: task-reminders-only` request header. The protected route validates the same `CALENDAR_SYNC_SECRET`, invokes only the task reminder RPC with the existing server-side service credential, and returns aggregate task delivery counts. Unsupported mode values are rejected; no mode header preserves the existing full worker cycle. Stop either local worker with Ctrl+C.

Both modes call real database jobs; task-only mode can create task notifications. Normal mode may also create/update Google events, invitations, calendar reminders or end eligible calls. Point local development at an isolated development database before starting either worker; running against a hosted database performs writes there. Stop it with Ctrl+C. Running `npm run dev` by itself does **not** process reminders.

## Hosted scheduling

The repository contains the protected endpoint and local polling script, but no deployed scheduler configuration. Hosted automatic delivery requires an external scheduler to POST to the deployed `/api/calendar/sync` once per minute, with `Authorization: Bearer <CALENDAR_SYNC_SECRET>` held in the scheduler's secret store. Configure the identical secret on the server and scheduler. Confirm scheduler invocations and aggregate endpoint results in that environment; a successful manual service-role RPC proves the delivery function works for that row, but does not prove the endpoint is being invoked automatically.

New alerts use the existing `hub_notifications` realtime stream. On stream disconnection, reconnect and focus trigger recovery; polling runs while disconnected. Audio is unlocked by pointer or keyboard interaction and only a later unread notification ID plays the chime. Existing unread notifications are recorded as the current baseline and are not replayed.

Install `20261217001000_task_deadline_reminders.sql` only after reviewing the read-only preflight. Verify afterward with `task_deadline_reminders_verification.sql`. The focused test suite includes an optional PostgreSQL workflow that applies the migration and exercises behavior inside a transaction which is rolled back. It runs only against loopback port 54322 when `TASK_DEADLINE_REMINDERS_TEST_DATABASE_URL` is configured. Fake-clock timing tests do not measure hosted scheduler or browser notification latency.

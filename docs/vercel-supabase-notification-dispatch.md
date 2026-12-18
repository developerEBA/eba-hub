# Vercel and Supabase notification dispatch

The installed inbox and durable queues remain the source of truth. After a `web_push_outbox` row commits, an AFTER INSERT trigger queues a content-free `pg_net` POST to the protected `https://eba-hub.vercel.app/api/calendar/sync` endpoint using `work-push-only`. The pg_net headers contain a short-lived HMAC plus one-time nonce, never the reusable `CALENDAR_SYNC_SECRET`; the route validates the HMAC in constant time and consumes the nonce through a server-only service-role RPC. Supabase Cron recovers missed/failed dispatches, due task reminders, and Good Vibes through their separate worker modes. No browser polling or Vercel Cron loop is added.

Migration `01800` inserts its three recovery jobs with `cron.schedule`, whose pg_cron default is `active=true`. Its separate dispatcher state still gates all production HTTP calls, but those database jobs continue waking and checking queues. Migration `02000` corrects this: it first pauses the three named jobs, then replaces the owner-only activation function so dispatcher state and Cron active flags change atomically. Ordinary push has a two-second insert wake throttle and 20-second recovery cooldown; task reminders recover every 30 seconds and Good Vibes every minute, only within its existing Africa/Lagos work window. Existing claim tokens, uniqueness, backoff, eligibility checks and `FOR UPDATE SKIP LOCKED` remain authoritative. Calendar and Google schedules are never updated. See the [pg_cron job API](https://github.com/citusdata/pg_cron/blob/main/README.md) for the `active` default and `cron.alter_job` control.

## Before installation

1. The hosted application confirms migrations `20261218001000`, `20261218001500`, and `20261218001700` are installed. Migration `20261218001600` has not been confirmed. Run the preflight and verify its live schema objects, signatures, grants, RLS/policies, and complete `gv-001` through `gv-200` library. Migration history is shown separately as `recorded`, `not recorded`, or `HISTORY_UNAVAILABLE`; manual SQL Editor installations may not appear there. Neither migration nor preflight treats history alone as proof.
2. Run the preflight before making changes. It is read-only, safe if Vault, pg_net, Cron, migration history, or feature tables are absent, and does not emit Cron commands, HTTP headers, Vault values, or notification content. Review its generic Calendar-sync overlap flag and pg_net integration/grant inventory. The migration aborts on an active generic `/api/calendar/sync` schedule or existing notification dispatcher job so an existing Calendar/Google worker is not silently overlapped or replaced. Resolve the schedule intentionally before retrying installation.
3. Confirm Supabase has Vault, `pg_net`, `pg_cron`, and `extensions.hmac(bytea,bytea,text)` from pgcrypto. The preflight reports actual installed `pg_cron` extension version and Postgres server version. Seconds syntax requires a pg_cron version with sub-minute schedule support (1.5+) and a compatible Supabase Postgres release (documented minimum 15.1.1.61). The migration fails if the installed extension is below 1.5 or Postgres is below 15.1; confirm the Supabase platform patch level from the dashboard if `version()` does not expose it. Supabase documents the sub-minute release requirement in its [Cron quickstart](https://supabase.com/docs/guides/cron/quickstart).
4. In Supabase Dashboard → Vault, create:
   - `eba_hub_vercel_origin` = exactly `https://eba-hub.vercel.app` (no trailing slash/path).
   - `eba_hub_calendar_sync_secret` = the same random bearer value set as `CALENDAR_SYNC_SECRET` in Vercel Production; at least 32 characters, no whitespace/newlines.

Do not print decrypted secrets or enter them in SQL literals or Cron command text. The preflight and verification return only boolean validity. Supabase pg_net may allow API roles to read its shared queue, so the migration leaves all pg_net permissions/integrations unchanged and places no reusable bearer credential there. A captured dispatch signature is mode-limited, time-limited and single-use. Preflight reports pg_net grants and functions that call `net.http_post`; review them without changing shared ACLs.

## Vercel Production variables

Verify these exist in Project → Settings → Environment Variables for Production. The Supabase service credential name should match the one the current application uses.

| Variable | Exposure |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public |
| `SUPABASE_SECRET_KEY` or existing `SUPABASE_SERVICE_ROLE_KEY` | Server only |
| `CALENDAR_SYNC_SECRET` | Server only; same value as Vault |
| `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY` | Public application-server key |
| `WEB_PUSH_VAPID_PUBLIC_KEY` | Server configuration, same public key |
| `WEB_PUSH_VAPID_PRIVATE_KEY` | Server only |
| `WEB_PUSH_VAPID_SUBJECT` | Server only |

Use Vercel’s environment variable UI and a password manager to generate/enter the worker credential. Avoid CLI arguments, build logs, SQL editor history, tickets, and browser variables for private values. Changing Vercel variables requires a deployment for them to take effect; deployment remains a separately approved operation.

The current `/api/calendar/sync` route uses Node.js and `maxDuration = 120`. Vercel documents 300 seconds maximum for Hobby with Fluid Compute, and 800 seconds for Pro/Enterprise; Hobby without Fluid Compute has a 60-second limit. Confirm the actual project setting before rollout. [Vercel duration limits](https://vercel.com/docs/functions/configuring-functions/duration)

## Install and activate, in this order

1. Run `supabase/checks/vercel_notification_dispatch_preflight.sql` in Supabase SQL Editor as a read-only check. Confirm required installed feature objects, 200 messages, grants, RLS, secret validity, pg_cron version, pg_net grants/integrations, and current scheduler inventory. Do not proceed with missing prerequisites or an unresolved active generic worker.
2. Confirm the Vercel Production deployment currently serves this repository’s worker modes (`work-push-only`, `task-reminders-only`, `good-vibes-only`) at the exact production origin. Check the deployment/revision in Vercel; do not rely on an old deployment responding with HTTP 200.
3. Migration `01800` is already installed in this hosted project. **Do not reapply it.** Its jobs may currently be active by pg_cron default, although dispatcher state prevents calls unless enabled.
4. Run `supabase/checks/vercel_notification_dispatch_cron_activation_preflight.sql` read-only. Resolve any mismatch in the exact three dispatcher job names, schedules, commands, or owner. This forward correction refuses to alter unrelated jobs.
5. Have the database owner run `supabase/migrations/20261218002000_vercel_notification_dispatch_cron_activation.sql` as one transaction. It installs the corrected control function and pauses all three dispatcher modes and Cron jobs. It requires the original job owner because pg_cron enforces job ownership.
6. Run `supabase/checks/vercel_notification_dispatch_verification.sql` while paused. Confirm the three mode rows are disabled, all three Cron `active` flags are also false, and trigger/grant/queue checks pass.
7. After confirming the current Vercel deployment, environment variables, Vault values, and 01600 live schema/library preflight, activate all modes as the database owner:

   ```sql
   select eba_private.set_vercel_notification_dispatch_enabled(true);
   ```

   The corrected activation function rechecks the exact origin and worker secret, updates all three modes and all three Cron active flags in the same transaction, and is not executable by application/API roles. Run verification again and confirm each Cron flag matches its corresponding mode. The event trigger and recovery functions also recheck dispatcher state before making an HTTP call.

## Rollback / pause

Stop dispatch before changing the endpoint deployment or credentials:

```sql
select eba_private.set_vercel_notification_dispatch_enabled(false);
```

This atomically disables all three dispatcher modes and their Cron jobs while preserving outbox rows and all Calendar/Google jobs. Verify mode state and `cron.job.active` are all false. If removing the jobs is desired, unschedule only these three migration-owned jobs by name (never wildcard jobs):

```sql
select cron.unschedule(jobid)
from cron.job
where jobname in (
  'eba-hub-work-push-recovery',
  'eba-hub-task-reminder-recovery',
  'eba-hub-good-vibes-recovery'
);
```

Leave dispatcher tables/functions in place while paused; queued work remains durable. Do not drop shared pg_net objects, alter Calendar/Google schedules, or edit migration history. If the jobs were unscheduled, a separate approved forward change must restore them; the activation function deliberately refuses to silently recreate or replace jobs.

## Delivery semantics and monitoring

- Work notifications: the trigger uses pg_net, which dispatches after the transaction commits. Cron recovery runs every 10 seconds only at the database; Vercel is called only if an eligible notification/badge row is due and not already locked by a worker.
- Task reminders: Cron checks due `scheduled` rows every 30 seconds. The installed delivery RPC performs current task, department, assignment, membership and revision checks. It intentionally does not require a Web Push subscription because it must also create the inbox notification.
- Good Vibes: independent minute recovery checks the installed scheduler’s due state, active membership, explicit preference row/mute state, subscription, daily cap, pending queue, weekday and configured work hours. Migration 01600 continues to own the 200 messages, rotation, preferences and Message of the Day.
- The web-push claim RPC remains the final authority for notification/event type, current recipient permission, unread state, subscription, status and lease eligibility. Recovery mirrors these predicates; expired leases use the installed claim condition (`locked_until < now()`). Retries remain driven by durable `available_at`/lease state and existing backoff.
- The exact unread message count still comes from the recipient-scoped installed RPC. Background badge updates and logout clearing remain in the app/service-worker path; this migration does not change them.
- Push can reach a subscribed device with the Hub closed, including an installed PWA, when the browser/OS push service is available. Offline, powered-off, sleeping, or force-stopped devices may receive delivery later or not at all. Database latency measures provider acceptance, not time shown on a device.

Post-install verification aggregates pg_net HTTP status/timeouts, Cron run status, outbox/reminder queue age, and p50/p95 server-side queue latency. It omits URLs, headers, bodies, private message text, Vault values, and Cron command strings. It cannot prove device display latency. Use Vercel runtime logs and approved test devices for end-to-end observation.

## Local checks and limitations

Run `npm run test:vercel-notification-dispatch`, `npm run test:web-push`, `npm run test:good-vibes`, `npm run test:task-reminders`, `npm run test:workflow-notifications`, `npm run test:notification-inbox`, TypeScript, lint and production build. Local source/mock tests do not execute PostgreSQL or call hosted Vercel/Supabase. No hosted SQL, live schedule, account, Vercel setting, device, or push was changed for this rollout preparation.

# Desktop notifications and unread badges

Hub inbox notifications remain mandatory and recipient-scoped. Desktop notifications are an optional browser permission layer; denying it does not disable inbox history. Users enable permission from Settings → Desktop notifications. The request is made only after that button is pressed. If permission is blocked, the browser's site settings must be changed; EBA Hub cannot override browser/OS notification controls, volume, Do Not Disturb, sleep or offline state.

The service worker at `/sw.js` handles push and notification clicks. It has no fetch handler and does not cache private pages or API responses. Push text is deliberately generic; opening a target returns to a same-origin protected Hub route, which rechecks authorization. A visible, focused Hub tab refreshes the inbox instead of showing a duplicate OS notification. In-app sound still requires a prior user interaction to enable browser audio, and the existing per-account sound marker is shared across tabs with Web Locks where supported. Browser/OS behavior varies: desktop delivery and sound are not guaranteed, and push cannot reach a sleeping/offline computer or a browser that has stopped its push service.

## Database migration status

The rollout handoff records `20261217001800_web_push_outbox.sql` as confirmed installed; do not reapply it. Verify the badge-count, task-reminder, and Good Vibes migrations against hosted migration history and their preflights before the new dispatch migration. The outbox keeps inbox rows as the history source, deduplicates by inbox notification/device, and rechecks current recipient authorization before delivery.

## VAPID configuration

Configure these variables in the server secret manager and deployment environment:

- `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`: public P-256 application server key, base64url encoded.
- `WEB_PUSH_VAPID_PUBLIC_KEY`: same public key for the sender.
- `WEB_PUSH_VAPID_PRIVATE_KEY`: base64url encoded 32-byte P-256 private scalar; server-only.
- `WEB_PUSH_VAPID_SUBJECT`: a monitored `mailto:` contact or HTTPS contact URL.
- `CALENDAR_SYNC_SECRET`: existing server-only bearer secret (at least 32 characters), also stored as `eba_hub_calendar_sync_secret` in Supabase Vault for the protected database wake-up.

No production key has been generated or included in this repository. Never use a `NEXT_PUBLIC_` prefix for the private key or bearer secret. The sender accepts only known browser push service hostnames, uses VAPID ES256 and RFC 8291 payload encryption, rejects redirects, times out requests, retries with exponential delay, and removes subscriptions returned as expired (HTTP 404/410). Queue responses expose aggregate counts only.

## Hosted worker

The hosted Vercel/Supabase plan is documented in [Vercel and Supabase notification dispatch](vercel-supabase-notification-dispatch.md). Its new forward migration adds a content-free pg_net wake-up on `web_push_outbox` inserts and conditional Supabase Cron recovery. The trigger only wakes the existing protected worker; durable claim/lease state remains the source of delivery work. Review existing Cron schedules before installation to avoid duplicates.

The `work-push-only` mode processes ordinary inbox-backed work alerts without starting Google sync, calendar jobs, task reminders or Good Vibes. The protected endpoint is `/api/calendar/sync`:

```text
Authorization: Bearer <CALENDAR_SYNC_SECRET>
X-EBA-Worker-Mode: work-push-only
```

The protected route checks the same secret and invokes only ordinary Web Push delivery in this mode. `good-vibes-only` separately invokes only Good Vibes scheduling and delivery. Schedule that mode independently (a one-minute interval is adequate for its configured delays); do not use `web-push-only` for production because that compatibility mode runs both systems. The durable queue is safe to wake more than once: inbox/subscription/event uniqueness prevents duplicates and database row claims serialize overlapping workers. Each worker instance must await the response before its next poll; database claims remain the cross-instance guard. Retries use bounded backoff and expired messages are discarded by the queue policy.

Run the Next.js route on Vercel's Node.js runtime with its existing 120-second route limit. Hosting on Vercel is confirmed by EBA; the Production domain, project plan, Fluid Compute setting, and current hosted schedules are not available in this checkout. Verify those settings and the Supabase Cron inventory before rollout; see [Vercel and Supabase notification dispatch](vercel-supabase-notification-dispatch.md). No automatic production delivery has been observed here.

For local development, run `npm run dev` in one PowerShell window and `npm run calendar:push-worker` in a second. The local worker sends the protected `work-push-only` mode every five seconds, logs aggregate counts only, and does not run Good Vibes or calendar/Google jobs. It requires the same `CALENDAR_SYNC_SECRET` in `.env.local`; it must not be run against production from a developer machine.

## Badges

The browser title, Connect navigation badge, and supported installed-app badge use the active user's scoped `connect_unread_counts()` result (unread received messages). The bell keeps its existing total unread inbox count. The service worker updates the installed-app badge when the push payload contains the current scoped unread count, subject to browser support. If app-icon badging is unavailable, the tab and in-app counts still work. Installed app-icon badges require a separately installed/eligible PWA and device/browser support; ordinary browser tabs do not prove that capability.

## Verification limits

Automated tests can verify subscription ownership, payload privacy, deduplication, retry/expiry handling and safe click targets using mocks. Real foreground, second-tab, minimized, closed-tab, installed-app icon, denied-permission and cross-account delivery timings require authenticated devices and an installed migration plus hosted scheduler. No live subscriptions, test pushes or hosted delivery checks are performed by local validation.

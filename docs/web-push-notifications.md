# Desktop notifications and unread badges

Hub inbox notifications remain mandatory and recipient-scoped. Desktop notifications are an optional browser permission layer; denying it does not disable inbox history. Users enable permission from Settings → Desktop notifications. The request is made only after that button is pressed. If permission is blocked, the browser's site settings must be changed; EBA Hub cannot override browser/OS notification controls, volume, Do Not Disturb, sleep or offline state.

The service worker at `/sw.js` handles push and notification clicks. It has no fetch handler and does not cache private pages or API responses. Push text is deliberately generic; opening a target returns to a same-origin protected Hub route, which rechecks authorization. A visible, focused Hub tab refreshes the inbox instead of showing a duplicate OS notification. In-app sound still requires a prior user interaction to enable browser audio, and the existing per-account sound marker is shared across tabs with Web Locks where supported. Browser/OS behavior varies: desktop delivery and sound are not guaranteed, and push cannot reach a sleeping/offline computer or a browser that has stopped its push service.

## Unapplied database migration

Review `supabase/migrations/20261217001800_web_push_outbox.sql`. It creates private subscription and outbox tables, enqueues existing `hub_notifications` events only for recipients with registered devices, deduplicates by inbox notification, and rechecks active membership and current event visibility before claiming. It keeps inbox rows as the source of history. Review the read-only `supabase/checks/web_push_preflight.sql` before rollout and `supabase/checks/web_push_verification.sql` after installation. Do not run those against a production environment without the normal database review process. This repository change does not apply SQL.

## VAPID configuration

Configure these variables in the server secret manager and deployment environment:

- `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`: public P-256 application server key, base64url encoded.
- `WEB_PUSH_VAPID_PUBLIC_KEY`: same public key for the sender.
- `WEB_PUSH_VAPID_PRIVATE_KEY`: base64url encoded 32-byte P-256 private scalar; server-only.
- `WEB_PUSH_VAPID_SUBJECT`: a monitored `mailto:` contact or HTTPS contact URL.
- `CALENDAR_SYNC_SECRET`: existing server-only bearer secret (at least 32 characters), also configured in the hosted scheduler's secret store.

No production key has been generated or included in this repository. Never use a `NEXT_PUBLIC_` prefix for the private key or bearer secret. The sender accepts only known browser push service hostnames, uses VAPID ES256 and RFC 8291 payload encryption, rejects redirects, times out requests, retries with exponential delay, and removes subscriptions returned as expired (HTTP 404/410). Queue responses expose aggregate counts only.

## Hosted worker

The push queue must be run by hosted infrastructure, independent of a laptop, local Next.js process or open Hub tab. Configure a hosted cron/scheduler to POST once per minute to the deployed application's `/api/calendar/sync` endpoint with:

```text
Authorization: Bearer <CALENDAR_SYNC_SECRET>
X-EBA-Worker-Mode: web-push-only
```

The protected route checks the same secret and invokes only the push delivery job in this mode; it does not run Google sync, task reminders, calendar reminders or meeting-ending jobs. The Supabase service credential and VAPID private key stay in server-only environment variables. Deploy the reviewed migration and application together through the organization's approved process, then configure the scheduler. This repository has no hosted scheduler resource, so automatic production delivery has not been observed here.

## Badges

The browser title, Connect navigation badge, and supported installed-app badge use the active user's scoped `connect_unread_counts()` result (unread received messages). The bell keeps its existing total unread inbox count. The service worker updates the installed-app badge when the push payload contains the current scoped unread count, subject to browser support. If app-icon badging is unavailable, the tab and in-app counts still work. Installed app-icon badges require a separately installed/eligible PWA and device/browser support; ordinary browser tabs do not prove that capability.

## Verification limits

Automated tests can verify subscription ownership, payload privacy, deduplication, retry/expiry handling and safe click targets using mocks. Real foreground, second-tab, minimized, closed-tab, installed-app icon, denied-permission and cross-account delivery timings require authenticated devices and an installed migration plus hosted scheduler. No live subscriptions, test pushes or hosted delivery checks are performed by local validation.

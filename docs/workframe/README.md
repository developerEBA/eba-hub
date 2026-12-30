# Workframe portfolio demo (release candidate)

Workframe is an additional public-facing route in the existing EBA Hub repository. The production app and its existing data paths are unchanged. Permission to showcase the company-authorized work and publish a public demo must be confirmed before enabling it.

## Isolation design
- /demo does not create Supabase Auth accounts, staff memberships, or role claims. The four roles are fictional perspectives, switchable within one visitor's demo.
- The only backend table used by the demo API is public.workframe_demo_sessions; the only functions invoked are workframe_demo_start and workframe_demo_save. The SQL candidate has RLS enabled, no anon/authenticated access, service-only grants, bounded state size, capped allocation, expiration, conditional concurrent updates, and per-session write bounds.
- A random 256-bit token (SHA-256 hash stored; HttpOnly, SameSite Strict, secure in production cookie scoped to /demo) identifies a session. No production credentials or token are sent to client code. Production staff APIs and storage are not called. The server rejects cross-origin mutation requests and oversized bodies.
- Every session is capped at 40 records per collection, 180 mutations, and two hours. Expired sessions cannot be accessed and are pruned on new session allocation; entries cannot grow beyond 250. Set up a rate limit for /demo/api at the deployment edge before enabling the public route. The database workload shares the company project's free limits; capacity protection is not a guarantee against abuse or outages.
- Fake roles, requests, tasks, general/development chat, announcements, and meeting records only. File uploads, voice notes, actual push delivery, real meeting joins, real user management and third-party integrations are intentionally not enabled in this demo. No emails or calendar invitations are sent. The recreated Workframe UI uses the original visual assets/palette and a demo-specific guide; it is not a privileged copy of the live staff dashboard.

## Release sequence
1. Confirm business permission to use company code, brand-neutral demo, paid/free resource ownership and public link.
2. Verify exact current main before merging only Workframe additions. Ensure normal staff access remains unchanged.
3. Review and apply demo-storage.sql in the EXISTING EBA Hub Supabase project, never LifeOS. The candidate introduces one table and two invoker-only functions; no existing table is rewritten. Check production advisor output; verify anon/authenticated grants denied, no existing records differ, and demo table starts empty.
4. Deploy with WORKFRAME_DEMO_ENABLED initially absent/false. Set WORKFRAME_DEMO_ORIGIN to the exact canonical origin (https://eba-hub.vercel.app if that is the verified host); configure deployment-side rate limits; then enable WORKFRAME_DEMO_ENABLED=true. Public mode is intentionally opt-in. Set secrets only in server environment settings.
5. Verify the deployed /demo link and real entry point with two independent browser contexts, at desktop and mobile sizes, role switch, task/approval/message workflows, expiry, non-production-only behavior, no real content and no production writes. Check denial at staff routes without a staff session. Revert flag to false on any issue.
6. Only after the live demo is verified, apply the separate Workframe portfolio case study patch to Faith-loves/MYPORTFOLIO. It contains no private source link. Verify portfolio and demo links afterward.

## Local verification
Model and isolated PGlite SQL fixtures (5 tests), Next.js route HTTP test against synthetic local PostgREST fixture (successful request/review, cross-origin deny, separate visitors, stale version and reset), typecheck, scoped lint and Next production build passed. Actual browser screenshot/physical mobile QA pending: installed Chromium launcher has no browser executable and Playwright download was blocked. Do not claim this step passed. The portfolio cover is a clearly labelled dashboard illustration, not a real screenshot.

# Staff access lifecycle

## Confirmed implementation

- Hub invitations remain restricted to verified `@enibrand.com` identities and the existing CEO/Admin approval flow.
- A departing staff member is deactivated in Hub, their active membership no longer authorizes dashboard or RLS requests, their pending Web Push work is skipped, and registered push subscriptions are removed.
- The Auth identity and authored records remain. Deactivation records include actor, time, and optional reason.
- Unfinished personal tasks, department plan items, and items created by the departing staff member are listed before confirmation. They remain assigned until an authorized manager reassigns them.
- A long Auth ban blocks new sign-ins while the membership is inactive. It does not revoke existing Auth sessions: access tokens remain cryptographically valid until expiry, and Auth's global sign-out endpoint requires that user's access-token JWT. Hub does not retain another staff member's JWT or use direct writes to Auth's internal session tables. Hub routes and data policies recheck active membership and deny Hub access while inactive.
- If Auth ban or push cleanup fails after membership is marked inactive, membership/RLS still denies Hub access; the Admin UI reports the cleanup failure and a repeated deactivation retries cleanup. Reactivation first restores the user's pre-existing ban state, then activates Hub membership, so a failure leaves membership inactive and can be retried. The historical deactivation audit remains intact.
- Because supported user-ID-only admin APIs do not globally revoke that user's refresh sessions, an old session may resume Hub access after explicit reactivation if its access token remains valid. Admins should use the user's own authenticated logout/recovery flow when immediate session revocation is required. Already-issued signed storage URLs are bearer URLs and remain usable until their expiry; this app does not generate signed URLs for client reference or portal files.
- Hub deactivation does not disable a Google Workspace mailbox. The mailbox owner/admin must complete that separate offboarding action.

## Policy decisions still needed

1. Should Hub access begin only after company-email provisioning?
2. Are approved personal-email exceptions allowed?
3. Which role approves any exception?

No personal-email exception has been implemented. Until these decisions are approved, the existing company-domain invitation and verification flow remains in force.

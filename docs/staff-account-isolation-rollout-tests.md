# Staff account isolation rollout tests

Use only authorized test accounts in a non-production environment or approved test tenant. Do not put real staff data in fixtures. Use two Employees in one department, an Employee in another department, two HODs assigned to different departments, and CEO/Admin test accounts. Record generated user IDs securely in the test environment; never add them to source control.

## Invitation and lifecycle

1. Invite a fresh company address as Employee in department A. Accept with its own verified identity and password. Confirm the existing sign-in fallback routes to the shared dashboard and the account has exactly one matching active membership and department assignment.
2. Repeat with a fresh HOD invitation. Confirm HOD routing and only its assigned departments. Confirm no user-specific dashboard file or name/ID configuration was needed.
3. Deactivate each test account. Confirm sign-in, direct dashboard URLs, every relevant API, and RLS reads/writes fail. Reactivate and confirm access returns only after membership status is active and the intended assignments are restored.
4. Try an expired, revoked, reused, wrong-identity, and mismatched-email invite. Each must fail without setting a password or activating membership.

## Personal data isolation

1. Create distinct assigned tasks and private calendar entries for Employee A and Employee B (same department). Sign in as each; verify only own records and explicitly assigned work appear. Try the other record IDs directly through UI URLs and API requests.
2. Repeat across departments. Verify department-shared plans/meetings are visible only under current department rules; CEO/Admin management visibility remains intact.
3. Create private Connect conversations and notifications for separate test users. Verify message history, read receipts, inbox rows, badge counts, and push subscriptions stay recipient/account scoped. Verify authorized department rooms and company announcements remain shared according to current policy.
4. Change personal theme, notification, Good Vibes mute/timing where permitted, and assistant history as one account. Switch account in the same browser profile and confirm no previous user’s private content or preferences is reused. Confirm logout removes the active push subscription association and clears account-specific badge/storage state.
5. For every denied direct request, verify both the API response and database RLS deny access. For every authorized CEO/Admin/HOD action, verify only the documented management/department scope is granted.

## Production preflight

Run `supabase/checks/staff_account_isolation_preflight.sql` read-only in SQL Editor and compare its RLS definitions and control functions with migrations before rollout. Also run `supabase/checks/staff_access_diagnostic.sql` read-only. Review any missing relation, disabled RLS, broad policy, unexpected table grant, missing function, or intentional rollout-gate result before inviting staff.

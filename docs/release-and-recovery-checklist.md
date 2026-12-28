# Release and recovery checklist

## Before deploying
- Run `npm ci`; `npm audit` must be clean or explicitly risk-reviewed.
- Run `npm run check:release`. The regression runner uses disposable PGlite, not a hosted project; do not set a production database URL.
- GitHub quality checks run on main and pull requests. Review both the quality job and Vercel deployment. Requiring the job before merging is a separate repository protection decision.
- For database changes, use the migration-ledger audit and a forward-only reviewed migration. Do not automatically execute old SQL from CI.
- Do not commit credentials, backups, production records, or database URLs to the repository.

## Physical-device acceptance (synthetic test accounts)
- On a real iPhone (iOS 16.4+), open EBA Hub in Safari, add it to Home Screen as a web app, open that icon, and enable notifications in Settings. Test a work alert, Good Vibes quote, badge, OS sound and Focus settings with the app closed and device locked. Repeat on Android and a desktop browser.
- Confirm a fresh direct message progresses from sent to delivered to read only on actual acknowledgement; play a voice note and check the listened state. Group message information must list the correct original audience only.
- Confirm Employee → eligible HOD/Admin/CEO, HOD → Admin/CEO and Admin → CEO approvals, each with synthetic text and attachment. Check voice feedback and unauthorized access denial.
- Confirm employee, HOD, Admin and CEO role scopes, light/dark/system display, keyboard-open composer, compact dialogs and original robot loading. Don't change real records.
- Check representative dashboard and chat load over normal and slow networks. Compare request counts for similar usage; do not equate simulated tests or push-provider acceptance with phone delivery.

## Account security
- Existing sign-ins are unchanged. Only setting or changing a password through EBA Hub calls the Pwned Passwords range API with an anonymous five-hex-character hash prefix and padded responses. No user identifiers, raw password or full hash are sent or stored; if unavailable the app asks users to retry before consuming an invitation. This is an app-level check, not a replacement for provider-level leaked-password protection for direct Auth API calls.
- Provider-level leaked-password protection may require a paid Supabase plan. Never enable billing automatically. Management MFA requires an agreed enrollment/recovery plan and a tested sign-in experience before enforcement. See the [Free-plan security rollout runbook](free-plan-security-rollout.md) for the verified scope and pilot gates.
- Baseline response headers deny framing and plugin objects, prevent MIME sniffing/referrer leakage, and keep microphone/camera permitted for this origin. A stricter nonce-based script/content policy needs a separately tested rollout for Next.js streaming/prerendering, web push, Google integration and attachments.

## Backup and recovery
Use the [native encrypted backup runbook](backup-recovery-native.md). The backup tooling is manual and is never called in CI. Its isolated safety tests use synthetic data only.

1. In the existing company Supabase project, verify the backup plan, latest successful database backup and retention period. Do not assume backup availability from project health.
2. Choose company-authorized, access-controlled encrypted off-site storage. Database exports include sensitive records: never place them in GitHub, public Drive folders, or unencrypted shared folders.
3. Use a compatible native PostgreSQL client `pg_dump` over a securely stored database connection (no Docker required) or the authorized Supabase dashboard's backup download when available. Protect and rotate the connection credential; never paste it into chat or source control. Export only to the approved encrypted destination.
4. Back up all eight private Storage buckets separately via authenticated Storage download; database backups contain only their metadata. Keep bucket paths, MIME and checksum manifest private and verify every object count and hash.
5. Configure the appropriate retention, encryption keys and documented restore owner. On an isolated synthetic environment rehearse recovery of a row and a corresponding private attachment through authorized role-controlled access. Never restore over production as a test.
6. Record date, backup sizes/checksums, verified recovery result, owner and next scheduled review. Until the actual backup destination and access are approved/verified, do not label this checklist as a completed backup.

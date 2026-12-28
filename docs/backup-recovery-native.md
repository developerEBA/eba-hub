# Native encrypted EBA Hub backup and recovery

Project: `liasjjgcluhatdghitju` only. This backup does not create a project, change billing, run migrations, or require Docker. The script is **not a scheduled job** and has not been executed against hosted Supabase.

## Before the first export

1. Confirm the correct Supabase project and inspect Dashboard > Database > Backups: last successful backup, retention, restore availability. Built-in DB backups include Storage metadata, **not object bytes**.
2. Use an organization-approved, access-controlled backup destination outside the Git checkout (prefer dedicated encrypted removable/local drive or managed business vault). On Windows restrict the folder's ACL to the operator and designated recovery custodian. Never use a shared Downloads folder, GitHub, chat attachment or public cloud folder.
3. Install a trusted native PostgreSQL client (pg_dump compatible with the hosted server major version), Python 3.9+ and native age from their official releases. Obtain the actual database server CA certificate from the project's connection settings. The utility uses the project's direct IPv6 database hostname, full certificate verification, and cannot fall back to an unverified session pooler. If IPv6 is unavailable, stop and have an authorized operator establish a verified session connection rather than changing hostname checks.
4. Generate an age key **off the repo** (`age-keygen -o /secure/offline/eba-recovery-key.txt`); share only the public age recipient with the operator. Store the private identity separately, with a second authorized recovery custodian and an approved recovery process. Losing the identity makes archives unreadable; do not send it in chat.
5. The authorized operator needs the existing database password and a Storage service_role JWT with access to every project's object. The script prompts securely; never paste secrets into command history or commit config. The service_role credential is powerful: use only a trusted device, do not log it, and follow approved key handling/rotation policies.

## Export

Stop application writes for an approved short maintenance window if a consistent DB-and-object recovery point is required. PostgreSQL's logical dump is internally consistent, but Storage and DB exports are separate; uploads, deletes or edits occurring during the export can yield mismatches. The script does not pause users automatically.

From the repo directory run (replace the example placeholders on your own device):

```
python scripts/backup-eba-hub-encrypted.py --project liasjjgcluhatdghitju --destination /secure/approved-backups --ca-cert /secure/supabase-ca.pem --recipient age1YOUR_PUBLIC_RECIPIENT
```

On Windows use real absolute paths in quotes. Type the exact project ref when asked and enter credentials locally. The operator must authorize both the database export (potentially sensitive auth/application schemas) and Storage export. The script uses read-only transaction defaults and native pg_dump without SQL writes. It streams a custom-format dump directly to age and downloads Storage objects using the authorized HTTPS API, encrypting each stream into opaque filenames; the object-to-file mapping is itself encrypted. No known durable plaintext file is written by the script. An incomplete run fails and removes its own newly created output folder; an interrupted OS/process kill may leave an incomplete encrypted folder, identifiable by absent `manifest.json.age`. Do not rely on it.

## Verification and restoration

- Confirm successful export and that encrypted manifest, dump, and each referenced object file exist. Keep two approved copies with access controls and retention set by EBA.
- On an isolated trusted device with the separately held private age identity, decrypt the manifest into a process, not a plaintext file. Confirm project, timestamps and object inventory. Use `age -d -i <identity> database.dump.age | pg_restore --list` on a trusted shell; this lists archive content but does **not** perform a restore. Never paste inventory or output into chat.
- A true recovery test must use an approved isolated synthetic/local target, never the production database, and must be separately authorized. The logical dump may contain managed Supabase schemas and permissions that require project-specific restore handling; do not blindly restore an entire dump into the hosted project. Validate DB row/schema/role expectations and decrypt and re-upload the required object to a private bucket using an approved recovery procedure. Confirm a role-authorized user can open it and a non-authorized user cannot. Validate archive data and Storage contents independently. Record only PASS/FAIL and date, not staff records.
- If production recovery becomes necessary, stop writes first, confirm scope and backup revision, involve the database owner, agree a rollback plan, and explicitly approve the recovery. No restore action is implemented by this utility.
- Test the recovery process periodically and after database or Storage architecture changes. Confirm ownership, retention and whether project-native database backup alone is adequate before adding a paid backup feature. No paid project is required by this runbook.

## Test coverage and limitations

Run `python scripts/verify-backup-eba-hub.py`. Tests use mock transport and mock encryption/process calls; they verify project/path checks, pagination, redirect refusal, opaque filenames, TLS/read-only parameters, credential handling, and failure detection. They do not test native pg_dump, age cryptography, network connectivity or a real restore. The required native tools were unavailable in the audit environment; do not claim a successful real backup from these checks.

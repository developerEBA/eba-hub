import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const exists = async (path) => access(new URL(path, import.meta.url), constants.F_OK).then(() => true, () => false);

test('010 is the only consolidated pending migration and embeds 013 then 014 exactly once', async () => {
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  assert.equal((sql.match(/^begin;$/gim) ?? []).length, 1);
  assert.equal((sql.match(/^commit;$/gim) ?? []).length, 1);
  assert.equal((sql.match(/^notify pgrst,'reload schema';$/gim) ?? []).length, 1);
  assert.ok(sql.indexOf('create table public.personal_calendar_entries') < sql.indexOf('create table public.announcement_recipient_tracking'));
  assert.ok(sql.indexOf('create table public.announcement_recipient_tracking') < sql.indexOf('Disable all external Client Portal entrypoints'));
  assert.ok(sql.indexOf('Disable all external Client Portal entrypoints') < sql.indexOf('create or replace function public.staff_access_deactivate'));
  for (const split of [
    '../supabase/migrations/20261218001100_employee_project_notification_destinations.sql',
    '../supabase/migrations/20261218001200_web_push_task_completion_destinations.sql',
    '../supabase/migrations/20261218001300_announcement_tracking_client_references.sql',
    '../supabase/migrations/20261218001400_staff_deactivation_lifecycle.sql',
  ]) assert.equal(await exists(split), false, `${split} must not be independently applicable`);
  const preflight = await read('../supabase/checks/remaining_requirements_preflight.sql');
  assert.match(preflight, /combined_targets_not_installed/);
  assert.match(preflight, /Apply 20261218001000_private_personal_calendar_entries\.sql once/);
  assert.match(preflight, /Do not apply former split migration files independently/);
  assert.match(preflight, /client_table_level_grants/);
  assert.match(preflight, /no_browser_policy_without_literal_bucket_scope/);
  assert.match(preflight, /announcement_source/);
  assert.match(preflight, /'client_reference_manage',to_regprocedure\('eba_private\.client_reference_manage\(\)'\) is null/);
  assert.match(preflight, /'client_reference_can_read',to_regprocedure\('eba_private\.client_reference_can_read\(uuid\)'\) is null/);
  assert.match(preflight, /'client_reference_can_edit',to_regprocedure\('eba_private\.client_reference_can_edit\(uuid\)'\) is null/);
  const baselineRequirements = preflight.split("'required_function_signatures'")[1].split("'web_push_replacement_sources'")[0];
  assert.doesNotMatch(baselineRequirements, /client_reference_manage|client_reference_can_read|client_reference_can_edit/);
});

test('announcement views and acknowledgements are revision-specific and idempotent', async () => {
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  assert.match(sql, /primary key \(announcement_id,revision,recipient_id\)/);
  assert.match(sql, /first_viewed_at=coalesce\(announcement_recipient_tracking\.first_viewed_at,excluded\.first_viewed_at\)/);
  assert.match(sql, /acknowledged_at=coalesce\(public\.announcement_recipient_tracking\.acknowledged_at,excluded\.acknowledged_at\)/);
  assert.match(sql, /connect_is_active\(\(select auth\.uid\(\)\)\)/);
  assert.match(sql, /recipient_id=\(select auth\.uid\(\)\) and eba_private\.connect_is_active/);
  assert.match(sql, /audience_type='company' or coalesce\(d\.departments,'\{\}'::text\[\]\) && r\.departments/);
  assert.match(sql, /insert into public\.announcement_acknowledgements[\s\S]*?insert into public\.announcement_recipient_tracking[\s\S]*?acknowledged_at=coalesce\(public\.announcement_recipient_tracking\.acknowledged_at,excluded\.acknowledged_at\)/);
  const viewRoute = await read('../src/app/dashboard/announcements/api/view/route.ts');
  const tracker = await read('../src/app/dashboard/announcements/view-tracking.ts');
  assert.match(viewRoute, /announcement_record_view/);
  assert.match(tracker, /IntersectionObserver/);
});

test('internal references use per-record read/edit grants and private file access', async () => {
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  assert.match(sql, /client_reference_can_read\(p_client uuid\)/);
  assert.match(sql, /client_reference_can_edit\(p_client uuid\)/);
  assert.match(sql, /grant.*can_edit/si);
  assert.match(sql, /values\('client-reference-assets','client-reference-assets',false/);
  assert.match(sql, /Authorized client staff read reference assets/);
  assert.match(sql, /object_path is distinct from \(new\.client_id::text\|\|'\/'\|\|new\.id::text\)/);
  assert.match(sql, /o\.bucket_id='client-reference-assets'[\s\S]*?o\.name=new\.object_path[\s\S]*?owner_id'=auth\.uid\(\)::text/);
  assert.match(sql, /granted_by is distinct from auth\.uid\(\)/);
  assert.match(sql, /update storage\.buckets set public=false where id='client-shared-files'/);
  assert.match(sql, /create function eba_private\.client_portal_path_has_history\(p_object_path text\)[\s\S]*?if not eba_private\.client_reference_manage\(\) then[\s\S]*?return exists\(select 1 from public\.client_portal_shares s where s\.object_path=p_object_path\)/);
  assert.match(sql, /revoke all on function eba_private\.client_portal_path_has_history\(text\) from public,anon,authenticated,service_role;\s+grant execute on function eba_private\.client_portal_path_has_history\(text\) to authenticated;/);
  assert.match(sql, /not eba_private\.client_portal_path_has_history\(storage\.objects\.name\)/);
  assert.doesNotMatch(sql, /grant select\s*\([^)]*object_path[^)]*\) on public\.client_portal_shares to authenticated/i);
  assert.match(sql, /revoke all on table public\.%I from public,anon,authenticated/);
  assert.match(sql, /grant select \(id,email,created_at,expires_at,used_at,revoked_at\) on public\.client_portal_invites/);
  const postflight = await read('../supabase/checks/remaining_requirements_verification.sql');
  assert.match(postflight, /asset_storage_policies_bind_exact_uuid_paths/);
  assert.match(postflight, /client_portal_table_grants_scoped/);
  assert.match(postflight, /legacy_bucket_management_only/);
  assert.match(postflight, /legacy_delete_helper_admin_only_and_path_private/);
  assert.match(postflight, /legacy_delete_policy_uses_helper/);
  assert.match(postflight, /other_storage_delete_policy_preserved/);
  assert.match(postflight, /connect_can_write[\s\S]*?split_part[\s\S]*?not exists/);
  assert.match(sql, /and \(\(coalesce\(qual,''\)\|\|coalesce\(with_check,''\)\) ilike '%client-shared-files%'/);
  const route = await read('../src/app/dashboard/clients/assets/[id]/route.ts');
  assert.match(route, /storage\.from\("client-reference-assets"\)/);
  assert.match(route, /storage\.from\("client-reference-assets"\)\.download\(asset\.object_path\)/);
  assert.doesNotMatch(route, /createSignedUrl|createSignedUploadUrl/);
});

test('deactivation records actor and reason, disables membership and queued push', async () => {
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  const server = await read('../src/lib/staff-access/server.ts');
  assert.match(sql, /deactivated_by uuid/);
  assert.match(sql, /Cannot deactivate your own account/);
  assert.match(sql, /status='inactive',access_version=access_version\+1/);
  assert.match(sql, /status='skipped'.*status in \('pending','leased'\)/s);
  assert.match(sql, /unfinished_employee_tasks/);
  assert.match(sql, /deactivation_record_retained/);
  assert.match(server, /action === "delete_member" \|\| action === "deactivate" \? \{ confirm: body\.confirm \}/);
  assert.match(server, /action === "deactivate" && typeof body\.reason === "string" \? \{ reason: body\.reason\.trim\(\) \}/);
});

test('external Client Portal entrypoints are disabled while internal references remain available', async () => {
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  const proxy = await read('../src/proxy.ts');
  const access = await read('../src/app/client/access.ts');
  const signIn = await read('../src/app/client/sign-in/page.tsx');
  const actions = await read('../src/app/dashboard/clients/portal-actions.ts');
  const management = await read('../src/app/dashboard/clients/client-portal-management.tsx');
  const portalFile = await read('../src/app/client/portal/files/[id]/route.ts');
  const portalMessageAction = await read('../src/app/client-conversation/actions.ts');
  assert.match(proxy, /pathname\.startsWith\("\/client\/"\)/);
  assert.match(proxy, /status: 404/);
  assert.match(access, /return null/);
  assert.match(access, /notFound\(\)/);
  assert.match(signIn, /notFound\(\)/);
  assert.match(actions, /invite_revoked.*access_revoked.*share_revoked/);
  assert.match(management, /External Client Portal access is disabled/);
  assert.match(portalFile, /getPortalAccess/);
  assert.match(portalFile, /storage\.from\("client-shared-files"\)\.download/);
  assert.match(portalMessageAction, /requirePortalAccess/);
  assert.doesNotMatch(await read('../src/app/client/portal/page.tsx'), /createSignedUrl/);
  assert.match(sql, /as \$\$ select false \$\$;/);
  assert.match(sql, /as \$\$ select null::uuid \$\$;/);
  assert.match(sql, /returns text language sql security definer set search_path=''\s+as \$\$ select 'disabled'::text \$\$/);
  assert.match(sql, /if not eba_private\.client_directory_can_write\(\) then raise insufficient_privilege; end if;\s+if p_action is null or p_action not in \('invite_revoked','access_revoked','share_revoked'\)/);
  assert.match(sql, /create policy "Admins delete unshared legacy client files"/);
  assert.match(sql, /create policy "Management reads retained legacy client files"/);
  assert.match(sql, /create table public\.client_reference_grants/);
  assert.match(sql, /create table public\.client_reference_assets/);
  assert.match(sql, /create policy "Authorized client staff read reference assets"/);
});

test('security regression SQL covers client boundaries, portal lockout and tracking timestamps', async () => {
  const regression = await read('../supabase/tests/private_personal_calendar_entries_security.sql');
  assert.match(regression, /Cross-client asset metadata/);
  assert.match(regression, /unauthorized client object read/);
  assert.match(regression, /first_viewed_at is null/);
  assert.match(regression, /status='inactive'/);
  assert.match(regression, /actor_kind='service_role'/);
  assert.match(regression, /authenticated Admin client edit did not persist/);
  assert.match(regression, /authenticated Admin edit has incorrect audit attribution/);
  assert.match(regression, /legacy-client@example\.org/);
  assert.match(regression, /external client deleted a retained portal file/);
  assert.match(regression, /Admin deleted a historically shared portal file/);
  assert.match(regression, /Admin could not delete an unshared legacy staging file/);
  assert.match(regression, /object_path','SELECT'/);
  assert.match(regression, /portal-disabled/);
  assert.match(regression, /rollback/i);
  const staff = await read('../scripts/verify-staff-access.cjs');
  assert.match(staff, /cleanupDeactivatedStaff/);
  assert.match(staff, /Auth failure leaves membership inactive/);
});

test('approval diagnostic is read-only, content-free, and reports RLS, attachments, routing and triggers', async () => {
  const sql = await read('../supabase/checks/approval_submission_diagnostic.sql');
  assert.match(sql, /begin transaction read only/);
  assert.match(sql, /current_setting\('eba\.approval_request_id',true\)/);
  assert.match(sql, /as rls/);
  assert.match(sql, /as routing_constraints/);
  assert.match(sql, /as approval_triggers/);
  assert.match(sql, /as attachment_storage_policies/);
  assert.match(sql, /'attachment_count'/);
  assert.match(sql, /'uploaded_object_count'/);
  assert.match(sql, /rollback/);
  assert.doesNotMatch(sql, /jsonb_build_object\('status',r\.status,\s*'title'|r\.body|r\.decision_note|filename\s*,|object_path\s*,/i);
});

test('deactivation is rechecked during existing Connect and Games realtime streams', async () => {
  const connect = await read('../src/app/dashboard/connect/events/route.ts');
  const games = await read('../src/app/dashboard/games/events/route.ts');
  const gamesLounge = await read('../src/app/dashboard/games/lounge.tsx');
  const gamesRoom = await read('../src/app/dashboard/games/room.tsx');
  const shell = await read('../src/app/dashboard/notifications/controls.tsx');
  const auth = await read('../src/lib/staff-auth.ts');
  const sql = await read('../supabase/migrations/20261218001000_private_personal_calendar_entries.sql');
  assert.match(auth, /\.eq\("status", "active"\)/);
  assert.match(connect, /getActiveAccountRoleFresh\(client, user\)/);
  assert.match(connect, /access-revoked/);
  assert.match(games, /getActiveAccountRole/);
  assert.match(games, /access-revoked/);
  assert.match(gamesLounge, /access-revoked/);
  assert.match(gamesRoom, /access-revoked/);
  assert.match(shell, /access-revoked/);
  assert.match(sql, /status='inactive',access_version=access_version\+1/);
  assert.match(sql, /where recipient_id=v_target and status in \('pending','leased'\)/);
  assert.match(sql, /deactivation_record_retained/);
  for (const file of [
    '../src/app/dashboard/clients/assets/[id]/route.ts',
    '../src/app/dashboard/approvals/attachments/[id]/route.ts',
    '../src/app/dashboard/connect/attachments/[id]/route.ts',
    '../src/app/dashboard/connect/audio/[id]/route.ts',
    '../src/app/dashboard/projects/attachments/[id]/route.ts',
  ]) assert.match(await read(file), /require(?:Overview|Dashboard|Employee|Hod).*Access|requireOverviewAccess|requireDashboardAccess|requireEmployeeDashboardAccess/);
});

test('overview shell reuses page-scoped unread counts without cross-user caching', async () => {
  const shell = await read('../src/app/dashboard/dashboard-shell.tsx');
  const overview = await read('../src/app/dashboard/page.tsx');
  assert.match(shell, /unreadMessageCount\?: number \| null/);
  assert.match(shell, /typeof providedUnreadMessageCount !== "number"/);
  assert.match(overview, /unreadMessageCount=/);
});

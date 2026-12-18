import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration=await readFile("supabase/migrations/20261218001800_supabase_vercel_notification_dispatch.sql","utf8");
const preflight=await readFile("supabase/checks/vercel_notification_dispatch_preflight.sql","utf8");
const verification=await readFile("supabase/checks/vercel_notification_dispatch_verification.sql","utf8");
const route=await readFile("src/app/api/calendar/sync/route.ts","utf8");
const delivery=await readFile("src/lib/web-push/delivery.ts","utf8");
const workerTest=await readFile("scripts/verify-web-push.mjs","utf8");
const goodVibes=await readFile("supabase/migrations/20261218001600_good_vibes_automation.sql","utf8");
const goodVibesPermissions=await readFile("supabase/migrations/20261218001900_good_vibes_muting_permissions.sql","utf8");
const postgresTest=await readFile("supabase/tests/vercel_notification_dispatch_regression.sql","utf8");
const cronPreflight=await readFile("supabase/checks/vercel_notification_dispatch_cron_activation_preflight.sql","utf8");
const cronActivation=await readFile("supabase/migrations/20261218002000_vercel_notification_dispatch_cron_activation.sql","utf8");

test("new inbox and badge outbox rows wake the protected work-push-only endpoint after commit",()=>{
  assert.match(migration,/after insert on public\.web_push_outbox/);
  assert.match(migration,/new\.event_type not in \('notification','badge'\)/);
  assert.match(migration,/net\.http_post\([\s\S]*?X-EBA-Worker-Mode/);
  assert.match(migration,/X-EBA-Worker-Signature/);
  assert.doesNotMatch(migration,/jsonb_build_object\([^)]*'Authorization'/i);
  assert.match(migration,/v_origin\|\|'\/api\/calendar\/sync'/);
  assert.match(migration,/web_push_wake_vercel_after_outbox/);
  assert.match(migration,/interval '2 seconds'/);
  assert.doesNotMatch(migration,/jsonb_build_object\([^)]*(?:notification_id|recipient_id|title|body)/i);
  assert.match(route,/mode==="work-push-only"[\s\S]*?deliverWebPushBatch/);
  assert.match(route,/from "node:crypto"/);
  assert.doesNotMatch(route,/export const runtime\s*=\s*["']edge["']/);
  assert.match(route,/export const maxDuration = 120/);
});

test("conditional Cron recovery invokes Vercel only for due work and limits retry storms",()=>{
  assert.match(migration,/q\.status='pending' and q\.available_at<=now\(\)/);
  assert.match(migration,/q\.status='leased' and q\.locked_until<now\(\)/);
  assert.match(migration,/r\.status='scheduled' and r\.scheduled_for<=now\(\)/);
  assert.match(migration,/s\.next_delivery_at<=now\(\)/);
  assert.match(migration,/web_push_recipient_is_current/);
  assert.match(migration,/q\.event_type in \('notification','badge'\)/);
  assert.match(migration,/sub\.id=q\.subscription_id and sub\.user_id=q\.recipient_id/);
  assert.match(migration,/not exists\(select 1 from public\.good_vibes_preferences p where p\.user_id=q\.recipient_id and p\.muted\)/);
  assert.match(migration,/deliveries_today<cfg\.max_daily_notifications/);
  assert.match(migration,/interval '20 seconds'/);
  assert.match(migration,/interval '30 seconds'/);
  assert.match(migration,/interval '60 seconds'/);
  assert.match(migration,/cron\.schedule\('eba-hub-work-push-recovery','10 seconds'/);
  assert.match(migration,/cron\.schedule\('eba-hub-task-reminder-recovery','30 seconds'/);
  assert.match(migration,/cron\.schedule\('eba-hub-good-vibes-recovery','\* \* \* \* \*'/);
  assert.match(migration,/available_at<=now\(\)/);
  assert.match(migration,/revoke all on function eba_private\.recover_good_vibes\(\) from public,anon,authenticated,service_role/);
  assert.match(migration,/ambiguous generic Calendar sync Cron job/);
  assert.match(migration,/configured_origin='https:\/\/eba-hub\.vercel\.app'/);
  assert.doesNotMatch(migration,/cron\.unschedule|cron\.alter_job/);
});

test("Vercel calls read only validated Vault secrets and preserve shared pg_net grants",()=>{
  assert.match(migration,/vault\.decrypted_secrets/);
  assert.match(migration,/eba_hub_vercel_origin/);
  assert.match(migration,/eba_hub_calendar_sync_secret/);
  assert.match(migration,/length\(v_secret\)<32/);
  assert.match(migration,/v_origin is distinct from 'https:\/\/eba-hub\.vercel\.app'/i);
  assert.match(migration,/v_secret ~ '\[\[:space:\]\]'/);
  assert.doesNotMatch(migration,/revoke all on table net\./i);
  assert.doesNotMatch(migration,/grant\s+.+\s+on\s+table\s+net\./i);
  assert.match(verification,/dispatcher request queue contains a reusable Authorization header/i);
  assert.doesNotMatch(preflight,/select\s+[^;]*decrypted_secret\s+from/i);
  assert.doesNotMatch(preflight,/select\s+[^;]*j\.command\s+from/i);
  assert.match(preflight,/pg_net_outbound_integrations/);
  assert.match(preflight,/to_regprocedure\('public\.good_vibes_set_muted\(boolean\)'\) is null then 'FUNCTION_MISSING'/);
  assert.match(preflight,/scheduler_inventory_redacted/);
  assert.match(preflight,/query_to_xml/);
  assert.match(migration,/exception when others[\s\S]*?Wake-up errors are recovered by Cron/);
  assert.match(migration,/consume_vercel_notification_wakeup/);
  assert.match(migration,/on conflict\(nonce\) do nothing/);
  assert.match(route,/createHmac\("sha256",secret\)/);
  assert.match(route,/consume_vercel_notification_wakeup/);
  assert.match(route,/Math\.abs\(Math\.floor\(Date\.now\(\)\/1000\)-timestamp\)>120/);
  assert.match(route,/new URL\(request\.url\)\.origin!=="https:\/\/eba-hub\.vercel\.app"/);
  assert.match(preflight,/to_regnamespace\('cron'\) is null then false/);
});

test("Good Vibes remains separate and existing exact badge counts are preserved",()=>{
  const goodVibesBranch=route.slice(route.indexOf('if(mode==="good-vibes-only")'),route.indexOf('if(mode==="web-push-only")'));
  assert.match(goodVibesBranch,/deliverGoodVibesBatch/);
  assert.doesNotMatch(goodVibesBranch,/deliverWebPushBatch|runTaskDeadlineReminders|runCalendarCycle|runGoogleImport|runCallEnding/);
  assert.match(delivery,/good_vibes_schedule_due/);
  assert.match(delivery,/web_push_unread_notification_count/);
  assert.match(delivery,/unread_notifications/);
  assert.match(goodVibes,/gv-200/);
  assert.match(goodVibes,/daily_morning_cycle/);
  assert.match(goodVibes,/work_start/);
  assert.match(goodVibes,/good_vibes_preferences[\s\S]*?muted boolean not null default false/);
  assert.match(goodVibes,/daily_message_id/);
  assert.match(workerTest,/unreadNotifications/);
});

test("preflight/verification are safe, redacted, and measure provider-side delivery health",()=>{
  for(const f of [preflight,verification]) {
    assert.doesNotMatch(f,/select\s+[^;]*\bcommand\b\s*(?:,|from)/i);
    assert.match(f,/cron\.job/);
  }
  assert.match(preflight,/generic_sync_may_overlap/);
  assert.match(preflight,/migration_history_informational/);
  assert.match(preflight,/informational: schema_migrations is unavailable/);
  assert.match(preflight,/pg_cron_10s_30s_compatible/);
  assert.match(preflight,/service_role_select/);
  assert.match(verification,/p50_seconds/);
  assert.match(verification,/p95_seconds/);
  assert.match(verification,/ordinary_web_push_provider_accept/);
  assert.match(verification,/task_deadline_reminder/);
  assert.match(verification,/good_vibes_provider_accept/);
  assert.match(verification,/status_code,count\(\*\) as responses/);
  assert.match(verification,/queued_http_requests/);
  assert.match(verification,/owned_by_current_verifier/);
  assert.match(verification,/j\.username<>pg_get_userbyid\(p\.proowner\)/);
  assert.match(verification,/active_generic_calendar_sync_jobs_that_may_overlap/);
  assert.match(verification,/count\(\*\) from public\.good_vibes_messages\)<>200/);
  assert.match(verification,/count\(\*\) from public\.good_vibes_messages where daily_eligible\)<>50/);
});

test("Good Vibes install is validated from live schema/library; migration history is informational",()=>{
  assert.match(preflight,/supabase_migrations\.schema_migrations/);
  assert.match(preflight,/20261218001600/);
  assert.match(preflight,/has_table_privilege\(current_user,to_regclass\('supabase_migrations\.schema_migrations'\),'SELECT'\)/);
  assert.match(preflight,/TABLE_MISSING/);
  assert.match(preflight,/complete/);
  assert.doesNotMatch(preflight,/raise exception[^;]*migration history/i);
  assert.doesNotMatch(migration,/supabase_migrations\.schema_migrations/);
  assert.match(migration,/good_vibes_messages\)<>200/);
  assert.match(migration,/good_vibes_schedule_due\(integer\)/);
  assert.match(migration,/good_vibes_claim_push\(integer\)/);
  assert.match(migration,/pg_policies/);
  assert.match(migration,/pg_cron\/Postgres version does not support/);
  assert.match(migration,/enabled boolean not null default false/);
  assert.match(migration,/set_vercel_notification_dispatch_enabled\(boolean\)/);
  assert.match(migration,/good_vibes_set_muted\(boolean\)/);
  assert.match(migration,/count\(\*\) from public\.good_vibes_messages where daily_eligible\)<>50/);
  for(const signature of [
    "good_vibes_dashboard_entry()",
    "good_vibes_get_preference()",
    "good_vibes_get_settings()",
    "good_vibes_set_muted(boolean)",
    "good_vibes_set_settings(integer,integer,integer,integer,time,time)",
  ]) {
    assert.match(goodVibesPermissions,new RegExp(`revoke execute on function public\\.${signature.replace(/[()]/g,"\\$&")} from service_role`));
    assert.match(goodVibesPermissions,new RegExp(`grant execute on function public\\.${signature.replace(/[()]/g,"\\$&")} to authenticated`));
  }
  assert.doesNotMatch(goodVibesPermissions,/supabase_migrations\.schema_migrations/);
  assert.equal((migration.match(/end; \$\$;/g)||[]).length,8);
  assert.doesNotMatch(migration,/end \$\$;/);
  assert.equal((verification.match(/end; \$\$;/g)||[]).length,1);
  assert.doesNotMatch(verification,/end \$\$;/);
  assert.equal((postgresTest.match(/end; \$\$;/g)||[]).length,1);
  assert.doesNotMatch(postgresTest,/end \$\$;/);
  assert.equal((goodVibesPermissions.match(/end; \$\$;/g)||[]).length,1);
  assert.doesNotMatch(goodVibesPermissions,/end \$\$;/);
  assert.match(migration,/extensions\.hmac\(bytea,bytea,text\)/);
  assert.match(preflight,/pgcrypto_hmac/);
  for(const sql of [preflight,migration,verification]) {
    assert.match(sql,/https:\/\/eba-hub\.vercel\.app/);
  }
});

test("PostgreSQL regression runs read-only and rolls back without sending a live push",()=>{
  assert.match(postgresTest,/begin transaction read only;/i);
  assert.match(postgresTest,/rollback;/i);
  assert.match(postgresTest,/pg_get_functiondef/);
  assert.match(postgresTest,/consume_vercel_notification_wakeup/);
  assert.match(postgresTest,/wake predicate diverges/);
  assert.match(postgresTest,/activation is partial/);
  assert.match(postgresTest,/wake-up error could abort/);
  assert.doesNotMatch(postgresTest,/net\.http_post\s*\(/i);
});

test("empty search_path verification matches PostgreSQL proconfig and cron jobs follow activation state",()=>{
  assert.match(verification,/unnest\(coalesce\(v_proc\.proconfig,'\{\}'::text\[\]\)\)/);
  assert.match(verification,/split_part\(cfg\.setting,'=',1\)='search_path'/);
  assert.match(verification,/trim\(both '"' from substring\(cfg\.setting from position\('=' in cfg\.setting\)\+1\)\)=''/);
  assert.match(verification,/j\.active=s\.enabled/);
  assert.match(cronActivation,/create or replace function eba_private\.set_vercel_notification_dispatch_enabled\(p_enabled boolean\)/);
  assert.match(cronActivation,/perform cron\.alter_job\(v_job\.jobid,active:=p_enabled\)/);
  assert.match(cronActivation,/update eba_private\.vercel_worker_wakeup_state set enabled=false/);
  assert.match(cronActivation,/perform cron\.alter_job\(v_job\.jobid,active:=false\)/);
  assert.match(cronActivation,/cron\.alter_job\(bigint,text,text,text,text,boolean\)/);
  assert.match(cronPreflight,/activation_synchronized/);
  assert.match(cronPreflight,/matching_job_and_control_owner/);
  assert.match(postgresTest,/cron\.alter_job/);
  assert.match(postgresTest,/j\.active is distinct from s\.enabled/);
});

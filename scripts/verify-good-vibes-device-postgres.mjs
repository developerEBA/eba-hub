// Run only in an isolated in-process PostgreSQL engine. Never connects to hosted Supabase.
// Example: EBA_PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node scripts/verify-good-vibes-device-postgres.mjs
if(!process.env.EBA_PGLITE_MODULE){console.log('SKIP: set EBA_PGLITE_MODULE to an isolated PGlite installation for PostgreSQL integration verification');process.exit(0);}
const {PGlite}=await import(process.env.EBA_PGLITE_MODULE);
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const repo=new URL('../',import.meta.url).pathname.replace(/\/$/,'');
const old=await readFile(repo+'/supabase/migrations/20261218001600_good_vibes_automation.sql','utf8');
const separation=await readFile(repo+'/supabase/migrations/20261222000100_separate_message_of_the_day_library.sql','utf8');
const originalScheduler=separation.slice(separation.indexOf('create or replace function public.good_vibes_schedule_due'),separation.indexOf('-- Reconcile active accounts'));
const migration=await readFile(repo+'/supabase/migrations/20261228134258_good_vibes_all_device_delivery.sql','utf8');
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema eba_private;
create table auth.users(id uuid primary key);
create function auth.role() returns text language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'service_role')$$;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create table public.staff_memberships(user_id uuid primary key references auth.users(id),status text not null);
create function eba_private.connect_is_active(p uuid) returns boolean language sql stable as $$select exists(select 1 from public.staff_memberships m where user_id=p and status='active')$$;
create table public.web_push_subscriptions(id uuid primary key,user_id uuid references auth.users(id),endpoint text,p256dh text,auth_key text,updated_at timestamptz default now());
`);
await db.exec(old);
await db.exec(originalScheduler);
let q=async sql=>(await db.query(sql)).rows;
const a='00000000-0000-4000-8000-000000000001',muted='00000000-0000-4000-8000-000000000002',nosub='00000000-0000-4000-8000-000000000003',inactive='00000000-0000-4000-8000-000000000004';
const d1='00000000-0000-4000-9000-000000000001',d2='00000000-0000-4000-9000-000000000002',d3='00000000-0000-4000-9000-000000000003',d4='00000000-0000-4000-9000-000000000004';
await db.exec(`
insert into auth.users values('${a}'),('${muted}'),('${nosub}'),('${inactive}');
insert into public.staff_memberships values('${a}','active'),('${muted}','active'),('${nosub}','active'),('${inactive}','inactive');
insert into public.web_push_subscriptions values
('${d1}','${a}','https://example.test/phone','fixture1','fixture1',now()-interval '1 hour'),
('${d2}','${a}','https://example.test/browser','fixture2','fixture2',now()),
('${d3}','${muted}','https://example.test/muted','fixture3','fixture3',now()),
('${d4}','${inactive}','https://example.test/inactive','fixture4','fixture4',now());
update public.good_vibes_settings set work_start='00:00',work_end='23:59',max_daily_notifications=4;
insert into public.good_vibes_state(user_id,schedule_day,next_delivery_at) select id,(now() at time zone 'Africa/Lagos')::date,now()-interval '1 minute' from auth.users;
insert into public.good_vibes_preferences(user_id,muted) values('${a}',false),('${muted}',true),('${nosub}',false),('${inactive}',false);
`);
const dow=Number((await q("select extract(isodow from (now() at time zone 'Africa/Lagos')) as dow"))[0].dow);assert.ok(dow<=5,"Fixture must run on weekday (production scheduler deliberately avoids weekends).");
let rows=await q("select public.good_vibes_schedule_due(50) as made");
assert.equal(rows[0].made,1);
let oldRows=await q('select subscription_id,sequence,message_id,body from public.good_vibes_push_outbox');assert.equal(oldRows.length,1);assert.equal(oldRows[0].subscription_id,d2);
console.log('PASS: original scheduler reproducibly starves phone when browser registration is most recent');
await db.exec("update public.good_vibes_push_outbox set status='sent',sent_at=now()");
await db.exec(migration);
const retained=await q('select subscription_id,sequence,message_id,body from public.good_vibes_push_outbox');
assert.deepEqual(retained,oldRows);
await db.exec(`update public.good_vibes_state set next_delivery_at=now()-interval '1 minute' where user_id='${a}'`);
assert.equal((await q("select public.good_vibes_schedule_due(50) as made"))[0].made,1);
const newRows=await q("select recipient_id,subscription_id,sequence,message_id,body from public.good_vibes_push_outbox where sequence=2 order by subscription_id");
assert.equal(newRows.length,2);assert.equal(newRows[0].recipient_id,a);assert.equal(newRows[1].recipient_id,a);
assert.equal(newRows[0].subscription_id,d1);assert.equal(newRows[1].subscription_id,d2);
assert.equal(newRows[0].message_id,newRows[1].message_id);assert.equal(newRows[0].body,newRows[1].body);
assert.notEqual(newRows[0].message_id,oldRows[0].message_id);
console.log('PASS: one new scheduled quote fans out to both phone and browser, historical delivery unchanged; muted/inactive/unsubscribed excluded');
const state=(await q(`select sequence,deliveries_today,push_cursor from public.good_vibes_state where user_id='${a}'`))[0];assert.equal(Number(state.sequence),2);assert.equal(state.deliveries_today,2);assert.equal(state.push_cursor,2);
assert.equal((await q(`select count(*)::int as count from public.good_vibes_message_usage where user_id='${a}' and channel='push'`))[0].count,2);
assert.equal((await q('select public.good_vibes_schedule_due(50) as made'))[0].made,0);
assert.equal((await q('select count(*)::int as count from public.good_vibes_push_outbox'))[0].count,3);
console.log('PASS: same quote consumes one account quota/rotation increment, duplicate schedule does not resend');
const claimed=await q("select * from public.good_vibes_claim_push(20)");assert.equal(claimed.length,2);
const endpoints=claimed.map(x=>x.endpoint).sort();assert.deepEqual(endpoints,['https://example.test/browser','https://example.test/phone']);
assert.equal((await q("select * from public.good_vibes_claim_push(20)")).length,0);
for(const row of claimed)assert.equal((await q(`select public.good_vibes_finish_push(${row.outbox_id},'${row.claim_token}','sent',null) as ok`))[0].ok,true);
console.log('PASS: original claim/finalize function independently leases and confirms both authorized devices');
const grants=(await q("select has_function_privilege('authenticated','public.good_vibes_schedule_due(integer)','execute') as auth, has_function_privilege('anon','public.good_vibes_schedule_due(integer)','execute') as anon,has_function_privilege('service_role','public.good_vibes_schedule_due(integer)','execute') as service"))[0];
assert.deepEqual(grants,{auth:false,anon:false,service:true});
const privacy=(await q("select relrowsecurity,has_table_privilege('anon','public.good_vibes_push_outbox','select') as anon,has_table_privilege('authenticated','public.good_vibes_push_outbox','select') as auth from pg_class where oid='public.good_vibes_push_outbox'::regclass"))[0];assert.deepEqual(privacy,{relrowsecurity:true,anon:false,auth:false});
console.log('PASS: existing RLS, private rows, service-role-only scheduling unchanged');
await db.close();

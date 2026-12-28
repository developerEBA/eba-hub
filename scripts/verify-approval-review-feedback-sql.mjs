// Isolated PostgreSQL fixture. Set PGLITE_MODULE to the absolute import path
// of @electric-sql/pglite (v0.3.15 tested); this script never connects to Supabase.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migration = readFileSync(resolve(root, "supabase/migrations/20261228134303_approval_reviewer_feedback.sql"), "utf8");
const old = readFileSync(resolve(root, "supabase/migrations/20261218000400_hod_overview_scopes.sql"), "utf8");
const oldDecision = old.slice(old.indexOf("create or replace function eba_private.decide_approval("), old.indexOf("revoke all on function eba_private.decide_approval"));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [owner, admin, ceo, hod, outsider, anotherHod, banned] = [1,2,3,4,5,6,7].map(uuid);
const [request, routed, legacy, leave, empty, invalid, errorAfterDecision] = [11,12,13,14,15,16,17].map(uuid);
const submit = uuid(31), submit2 = uuid(32), attempt = uuid(41), fileId = uuid(51), fileId2 = uuid(52);
const fp = "a".repeat(64), fp2 = "b".repeat(64);
const literal = value => "'" + value.replaceAll("'", "''") + "'";
const file = (id = fileId, r = request, actor = admin) => ({ id, path: `${r}/${actor}/${attempt}/${id}`, name: "Review note.webm", mime: "audio/webm", bytes: 123, sha256: fp });
const settings = role => `set role authenticated; select set_config('test.uid', '${role}', false);`;
const call = (id, decision, note, submission, fingerprint, files) => `select public.decide_approval_with_feedback('${id}', '${decision}', ${note === null ? "null" : literal(note)}, '${submission}', '${fingerprint}', ${literal(JSON.stringify(files))}::jsonb) as result`;
const first = file(), second = file(fileId2, routed, hod);
const modulePath = process.env.PGLITE_MODULE;

test("review feedback migration: SQL syntax, grants, atomic decision and access", { skip: !modulePath && "Set PGLITE_MODULE for isolated PostgreSQL validation" }, async () => {
  const { PGlite } = await import(pathToFileURL(modulePath).href);
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage; create schema eba_private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email','qa@enibrand.com') $$;
      create table public.test_roles(id uuid primary key, role text not null, active boolean not null);
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,metadata jsonb);
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage,eba_private to authenticated,anon,service_role;
      grant select on storage.objects to authenticated;
      insert into storage.buckets values ('approval-request-files','approval-request-files',false,10485760,array['image/png','image/jpeg','image/webp','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
      create table public.approval_requests(id uuid primary key,requester_id uuid references auth.users(id),assigned_reviewer_id uuid references auth.users(id),status text default 'pending',request_type text,reviewer_id uuid references auth.users(id),reviewer_email text,decided_at timestamptz,decision_note text,attachment_names text[] default '{}',check(status<>'changes_requested' or nullif(btrim(decision_note),'') is not null));
      alter table public.approval_requests enable row level security;
      grant select on public.approval_requests to authenticated;
      create function eba_private.can_review_approvals() returns boolean language sql security definer stable set search_path='' as $$ select exists(select 1 from public.test_roles where id=auth.uid() and role in ('admin','ceo') and active) $$;
      create function eba_private.hod_can_review_approval(person uuid, request_id uuid) returns boolean language sql security definer stable set search_path='' as $$ select person=auth.uid() and exists(select 1 from public.approval_requests r join public.test_roles m on m.id=person where r.id=request_id and r.assigned_reviewer_id=person and m.role='hod' and m.active and r.request_type in ('leave','sick','absence')) $$;
      create function eba_private.test_own(person uuid) returns boolean language sql security definer stable set search_path='' as $$ select person=auth.uid() and exists(select 1 from public.test_roles where id=person and active) $$;
      create policy visible on public.approval_requests for select to authenticated using (eba_private.test_own(requester_id) or eba_private.can_review_approvals() or eba_private.hod_can_review_approval(auth.uid(),id));
      create table public.test_notifications(request_id uuid, reviewer_id uuid);
      create function eba_private.test_notify() returns trigger language plpgsql security definer set search_path='' as $$ begin if old.status='pending' and new.status<>'pending' then insert into public.test_notifications values(new.id,new.reviewer_id); end if; return new; end $$;
      create trigger test_notify after update on public.approval_requests for each row execute function eba_private.test_notify();
      insert into auth.users values ${[owner,admin,ceo,hod,outsider,anotherHod,banned].map(v=>`('${v}')`).join(",")};
      insert into public.test_roles values ('${owner}','staff',true),('${admin}','admin',true),('${ceo}','ceo',true),('${hod}','hod',true),('${outsider}','staff',true),('${anotherHod}','hod',true),('${banned}','admin',false);
      insert into public.approval_requests(id,requester_id,assigned_reviewer_id,request_type) values
      ('${request}','${owner}',null,'website'),('${routed}','${owner}','${hod}','sick'),('${legacy}','${owner}',null,'graphics'),('${leave}','${owner}','${hod}','leave'),('${empty}','${owner}',null,'website'),('${invalid}','${owner}',null,'website'),('${errorAfterDecision}','${owner}',null,'website');
      ${oldDecision}
      create function public.decide_approval(request_id uuid,decision text,note text) returns text language sql set search_path='' as $$ select eba_private.decide_approval(request_id,decision,note) $$;
      revoke all on function public.decide_approval(uuid,text,text) from public,anon;
      grant execute on function public.decide_approval(uuid,text,text) to authenticated;
    `);
    await db.exec(migration);
    const scalar = async sql => Object.values((await db.query(sql)).rows[0])[0];
    const setActor = async actor => { await db.exec("reset role"); await db.exec(settings(actor)); };
    const reset = async () => db.exec("reset role");
    const count = async (table, where = "true") => Number(await scalar(`select count(*) from ${table} where ${where}`));
    assert.equal(await scalar("select public from storage.buckets where id='approval-review-feedback'"), false);
    assert.equal(await scalar("select cardinality(allowed_mime_types) from storage.buckets where id='approval-request-files'"), 7);
    assert.equal(await scalar("select has_table_privilege('authenticated','public.approval_review_feedback','INSERT')"), false);
    assert.equal(await scalar("select has_function_privilege('anon','public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)','EXECUTE')"), false);
    for (const asset of [first,second]) {
      await db.exec(`insert into storage.objects(bucket_id,name,metadata) values('approval-review-feedback',${literal(asset.path)},${literal(JSON.stringify({mimetype:asset.mime,size:asset.bytes}))}::jsonb)`);
    }
    for (const actor of [owner,admin,ceo,hod,outsider,anotherHod,banned]) {
      await setActor(actor);
      assert.equal(await count("storage.objects"), 0, "no staged objects visible to " + actor);
    }
    await setActor(owner);
    await assert.rejects(db.query(call(request,"approved",null,submit,fp,[first])), /Review access denied/);
    await setActor(banned);
    await assert.rejects(db.query(call(request,"approved",null,submit,fp,[first])), /Review access denied/);
    await setActor(anotherHod);
    await assert.rejects(db.query(call(routed,"approved",null,submit,fp,[second])), /Review access denied/);
    await setActor(hod);
    await assert.rejects(db.query(call(request,"approved",null,submit,fp,[first])), /Review access denied/);
    await assert.rejects(db.query(call(routed,"changes_requested",null,submit,fp,[second])), /Invalid approval feedback/);
    assert.equal(await scalar(call(leave,"approved",null,submit,fp,[])), "unavailable");
    const explanation = "Please listen to the attached reviewer recording for the requested changes.";
    await assert.rejects(db.query(call(routed,"changes_requested",explanation,submit,fp,[])), /referenced reviewer recording is missing/);
    assert.equal(await scalar(call(routed,"changes_requested",explanation,submit,fp,[second])), "saved");
    assert.equal(await scalar(`select decision_note from public.approval_requests where id='${routed}'`), explanation);
    assert.equal(await scalar(call(routed,"changes_requested",explanation,submit,fp,[second])), "replayed");
    assert.equal(await scalar(call(routed,"changes_requested","Different feedback.",submit,fp2,[second])), "conflict");
    await setActor(admin);
    await assert.rejects(db.query(call(invalid,"approved",null,submit,fp,[first])), /Invalid feedback attachment/);
    await assert.rejects(db.query(call(invalid,"approved",null,submit,fp,[file(fileId,invalid,admin)])), /Feedback attachment is unavailable/);
    assert.equal(await scalar(call(request,"approved",null,submit,fp,[first])), "saved");
    assert.equal(await scalar(call(request,"approved",null,submit,fp,[first])), "replayed");
    assert.equal(await scalar(call(empty,"rejected","Optional feedback",submit2,fp,[])), "saved");
    await setActor(ceo);
    assert.equal(await scalar(call(request,"approved",null,submit2,fp,[first])), "decided");
    assert.equal(await scalar(`select public.decide_approval('${legacy}','approved',null)`), "saved");
    // Force feedback insert failure after the reused decision and prove rollback
    // of the decision status, its trigger notification, and metadata together.
    await reset();
    await db.exec(`alter table public.approval_review_feedback add constraint synthetic_failure check(request_id<>'${errorAfterDecision}'::uuid)`);
    await setActor(admin);
    await assert.rejects(db.query(call(errorAfterDecision,"approved",null,submit,fp,[])), /synthetic_failure/);
    await reset();
    assert.equal(await scalar(`select status from public.approval_requests where id='${errorAfterDecision}'`), "pending");
    assert.equal(await count("public.test_notifications",`request_id='${errorAfterDecision}'`), 0);
    assert.equal(await count("public.test_notifications"), 4, "one existing-trigger notification per decision");
    assert.equal(await count("public.approval_review_feedback"), 3);
    for (const actor of [owner,admin,ceo,hod,outsider,anotherHod,banned]) {
      await setActor(actor);
      const expected = [owner,admin,ceo].includes(actor) ? 2 : actor === hod ? 1 : 0;
      assert.equal(await count("storage.objects"), expected);
      const visible = [owner,admin,ceo].includes(actor) ? 3 : actor === hod ? 1 : 0;
      assert.equal(await count("public.approval_review_feedback"), visible);
    }
    await setActor(owner);
    await assert.rejects(db.query("delete from public.approval_review_feedback"), /permission denied/);
  } finally { await db.close(); }
});

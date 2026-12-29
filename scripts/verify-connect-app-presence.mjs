import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const migration=read("supabase/migrations/20261228190141_connect_app_presence.sql");
const client=read("src/app/dashboard/connect/app-presence.tsx");
const route=read("src/app/dashboard/connect/app-presence/route.ts");
test("online presence is authenticated, private, per-tab and bounded",()=>{
  assert.match(migration,/primary key\(user_id,session_id\)/);
  assert.match(migration,/connect_has_joined\(u\)/);
  assert.match(migration,/connect_has_joined\(p.user_id\)/);
  assert.match(migration,/expires_at>statement_timestamp\(\)/);
  assert.match(migration,/interval '45 seconds'/);
  assert.match(migration,/where user_id=u and session_id=p_session/);
  assert.match(migration,/limit 100 for update skip locked/);
  assert.match(migration,/enable row level security/);
  assert.match(migration,/revoke all on eba_private.connect_app_presence/);
  assert.match(migration,/returns uuid\[\]/);
  assert.match(migration,/create function public.connect_online_people\(\)[\s\S]*?security invoker/);
  assert.match(migration,/create function public.connect_update_app_presence[\s\S]*?security invoker/);
  assert.match(route,/requireOverviewAccess\(\)/);
  assert.match(route,/request.headers.get\("origin"\)/);
  assert.match(route,/private, no-store/);
  assert.match(route,/payload.expectedUserId !== user.id/);
  assert.match(client,/expectedUserId: userId/);
  assert.match(client,/if \(denied\|\|\(!active&&!everActive\)\) return/);
  assert.match(client,/response\.status === 403/);
  assert.match(client,/if \(!response\.ok \|\| response\.redirected\) throw Error/);
  assert.doesNotMatch(route,/service_role|serviceRole|\.from\(/);
});
test("one dashboard heartbeat and one visible Connect status loop update both direct avatars",()=>{
  assert.match(read("src/app/dashboard/layout.tsx"),/<AppPresenceHeartbeat userId=\{actor.user.id\}\/>/);
  assert.match(read("src/app/dashboard/layout.tsx"),/<Suspense fallback=\{null\}><DashboardPresence\/><\/Suspense>/);
  assert.doesNotMatch(read("src/app/dashboard/dashboard-shell.tsx"),/<AppPresenceHeartbeat/);
  assert.match(client,/crypto.randomUUID\(\)/);
  assert.match(client,/if \(!document.hidden\) controller.update\(true, true\)/);
  assert.match(client,/20000/);
  assert.match(client,/document.hidden \|\| pending/);
  assert.match(client,/timer = setTimeout\(check, 8000\)/);
  assert.match(client,/catch \{[\s\S]*?setOnline\(null\)/);
  assert.match(client,/!online \|\| !userId \? "unknown"/);
  assert.match(client,/window.addEventListener\("online", reopen\)/);
  assert.match(client,/retry = setTimeout\(\(\) => controller.update\(true, true\), 5000\)/);
  assert.match(route,/error.code === "42501" \? 403 : 503/);
  assert.match(client,/role="img" aria-label=\{label\}/);
  assert.match(read("src/app/dashboard/connect/connect-landing.tsx"),/<AppPresenceProvider>[\s\S]*?<PresenceAvatar userId=\{other\?\.user_id\}/);
  assert.match(read("src/app/dashboard/connect/conversation-live.tsx"),/<PresenceAvatar userId=\{profile\?\.user_id\}/);
  assert.match(read("src/app/dashboard/connect/chat-controls.tsx"),/showPresence \? <PresenceAvatar/);
  assert.doesNotMatch(client,/router.refresh|connect_conversation_presence|connect_set_active_chat/);
});

test("isolated PostgreSQL verifies membership, expiry, per-tab release and grants",{skip:!process.env.EBA_PGLITE_MODULE},async()=>{
  const {PGlite}=await import(process.env.EBA_PGLITE_MODULE);
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema eba_private;
      create table auth.users(id uuid primary key,active boolean not null,joined boolean not null);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function eba_private.connect_has_joined(person uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from auth.users where id=person and active and joined)$$;
      grant usage on schema auth,eba_private to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    await db.exec(migration);
    const person=n=>`00000000-0000-4000-8000-00000000000${n}`,session=n=>`00000000-0000-4000-9000-00000000000${n}`;
    const a=person(1),b=person(2),inactive=person(3),unjoined=person(4);
    await db.exec(`insert into auth.users values('${a}',true,true),('${b}',true,true),('${inactive}',false,true),('${unjoined}',true,false)`);
    const asUser=async id=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role authenticated");};
    const call=async(id,active)=>db.query("select public.connect_update_app_presence($1,$2)",[id,active]);
    const online=async()=>new Set((await db.query("select public.connect_online_people() as online")).rows[0].online);
    await asUser(a);await call(session(1),true);await call(session(2),true);
    await asUser(b);assert.deepEqual(await online(),new Set([a]));
    // Same session ID on a different account cannot delete either A lease.
    await call(session(1),false);assert.deepEqual(await online(),new Set([a]));
    await asUser(a);await call(session(1),false);
    await asUser(b);assert.deepEqual(await online(),new Set([a]));
    await asUser(a);await call(session(2),false);
    await asUser(b);assert.deepEqual(await online(),new Set());
    await asUser(a);await call(session(1),true);
    await db.exec("reset role");await db.exec(`update eba_private.connect_app_presence set expires_at=statement_timestamp()-interval '1 second' where user_id='${a}'`);
    await asUser(b);assert.deepEqual(await online(),new Set());await call(session(3),true);
    await db.exec("reset role");assert.equal((await db.query("select count(*)::int n from eba_private.connect_app_presence")).rows[0].n,1);
    await asUser(inactive);await assert.rejects(call(session(1),true),/Active Connect member required/);await assert.rejects(online(),/Active Connect member required/);
    await asUser(unjoined);await assert.rejects(call(session(1),true),/Active Connect member required/);await assert.rejects(online(),/Active Connect member required/);
    await db.exec("reset role");await db.exec(`update auth.users set active=false where id='${b}'`);
    await asUser(a);assert.deepEqual(await online(),new Set());
    await db.exec("reset role");
    assert.equal((await db.query("select has_function_privilege('anon','public.connect_online_people()','execute') as permitted")).rows[0].permitted,false);
    assert.equal((await db.query("select has_table_privilege('authenticated','eba_private.connect_app_presence','select') as permitted")).rows[0].permitted,false);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.connect_update_app_presence(uuid,boolean)','execute') as permitted")).rows[0].permitted,true);
    assert.equal((await db.query("select prosecdef from pg_proc where oid='public.connect_online_people()'::regprocedure")).rows[0].prosecdef,false);
    assert.equal((await db.query("select prosecdef from pg_proc where oid='eba_private.connect_online_people()'::regprocedure")).rows[0].prosecdef,true);
  }finally{await db.close();}
});

test("actual presence POST rejects replaced account cookies and foreign origin before RPC",async()=>{
  const {default:ts}=await import("typescript");
  const {runInNewContext}=await import("node:vm");
  const source=ts.transpileModule(route,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const current="00000000-0000-4000-8000-000000000001",previous="00000000-0000-4000-8000-000000000002",session="00000000-0000-4000-9000-000000000001";
  const calls=[],moduleRecord={exports:{}};
  runInNewContext(source,{module:moduleRecord,exports:moduleRecord.exports,Response,URL,require:name=>
    name==="../../access"?{requireOverviewAccess:async()=>({user:{id:current},client:{rpc:async(name,args)=>{calls.push([name,args]);return {error:null};}}})}:
    name==="../model"?{isConversationId:value=>typeof value==="string"&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)}:{}
  });
  const request=(expectedUserId,origin="https://hub.example")=>new Request("https://hub.example/dashboard/connect/app-presence",{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({session,active:true,expectedUserId})});
  assert.equal((await moduleRecord.exports.POST(request(previous))).status,403);
  assert.equal((await moduleRecord.exports.POST(request(current,"https://foreign.example"))).status,403);
  assert.equal(calls.length,0);
  assert.equal((await moduleRecord.exports.POST(request(current))).status,204);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],"connect_update_app_presence");
  assert.equal(calls[0][1].p_session,session);
  assert.equal(calls[0][1].p_active,true);
});

test("message info avoids chat list styles and renders readable compact receipt rows",()=>{
  const ui=read("src/app/dashboard/connect/message-receipt-info.tsx");
  const css=read("src/app/dashboard/dashboard.css");
  assert.match(ui,/aria-labelledby=\{id \+ "-title"\}/);
  assert.match(ui,/className="eba-receipt-recipient" role="listitem"/);
  assert.doesNotMatch(ui,/<ul|<li\b/);
  assert.match(ui,/Delivered[\s\S]*?Read[\s\S]*?Listened/);
  assert.match(css,/white-space:normal/);
  assert.match(css,/\.eba-receipt-info \.eba-receipt-recipient \{[^}]*?background:#203f34; color:#f5f7f5!important/);
  assert.match(css,/max-height:min\(75dvh,30rem\)/);
});
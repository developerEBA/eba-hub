import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import ts from "typescript";
const model=fs.readFileSync(new URL("../src/app/dashboard/assistant/tour/model.ts",import.meta.url),"utf8");
const js=ts.transpileModule(model,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {tourSteps,placeTour}=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
test("all four roles have ordered real dashboard targets and correct approval instructions",()=>{
  const roles=["Employee","HOD","Admin","CEO"];
  for(const role of roles){
    const steps=tourSteps(role);assert.deepEqual(steps.slice(0,4).map(s=>s.key),["focus","tasks","messages","approvals"]);
    assert.equal(new Set(steps.map(s=>s.target)).size,steps.length);
    assert.equal(steps.length,role==="Employee"?4:5);
    assert.ok(steps.every(s=>s.href.startsWith("/dashboard")));
  }
  assert.match(tourSteps("Employee")[3].description,/HOD, Admin or CEO/);
  assert.match(tourSteps("HOD")[3].description,/Admin or CEO/);
  assert.match(tourSteps("Admin")[3].description,/CEO/);
});
test("sidebar guide follows only real visible navigation links, preserves ordering and handles employee calendar eligibility",()=>{
  const navigation=fs.readFileSync(new URL("../src/app/dashboard/navigation.tsx",import.meta.url),"utf8");
  const nav=[...navigation.matchAll(/key: "([^"]+)", label: "([^"]+)", href: "([^"]+)"/g)].map(([,key,label,href])=>({key,label,href}));
  assert.equal(nav.length,10);
  for(const role of ["CEO","Admin","HOD","Employee"]){
    const links=role==="Employee"?nav.filter(item=>item.key!=="calendar"):nav;
    const steps=tourSteps(role,links),sidebar=steps.filter(step=>step.sidebar);
    assert.deepEqual(sidebar.map(step=>step.key),[...links.map(item=>`nav-${item.key}`),"nav-account"]);
    assert.ok(sidebar.every(step=>step.description.length&&step.target.startsWith("[data-tour-nav=")));
    assert.equal(sidebar.some(step=>step.key==="nav-calendar"),role!=="Employee");
  }
  assert.ok(tourSteps("Employee",nav).some(step=>step.key==="nav-calendar"));
  const frame=fs.readFileSync(new URL("../src/app/dashboard/dashboard-frame.tsx",import.meta.url),"utf8");
  assert.match(frame,/data-tour-nav=\{key\}/);
  assert.match(frame,/modalDrawer = drawerOpen && !guideSidebar/);
  assert.match(frame,/drawerOpen = drawerMode && \(sidebar.drawerOpen \|\| guideSidebar\)/);
  const overlay=fs.readFileSync(new URL("../src/app/dashboard/assistant/tour/tour.tsx",import.meta.url),"utf8");
  assert.match(overlay,/new CustomEvent\(guideSidebarEvent,\{detail:true\}\)/);
  assert.match(overlay,/return \(\)=>\{window.dispatchEvent\(new CustomEvent\(guideSidebarEvent,\{detail:false\}\)\)/);
  assert.match(overlay,/steps.findIndex\(item=>item.key===stepKey\)/);
});
test("compact tour placement fits phone and desktop and avoids covering a target",()=>{
  for(const viewport of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1366,height:768}]){
    const panel={width:Math.min(330,viewport.width-24),height:180};
    for(const target of [{x:12,y:90,width:viewport.width-24,height:160},{x:12,y:viewport.height-115,width:viewport.width-24,height:80}]){
      const p=placeTour(target,viewport,panel).panel;
      assert.ok(p.x>=0&&p.y>=0&&p.x+p.width<=viewport.width&&p.y+p.height<=viewport.height);
      assert.ok(p.y+p.height<=target.y||p.y>=target.y+target.height||p.x+p.width<=target.x||p.x>=target.x+target.width);
    }
  }
});
test("migration protects other accounts and makes onboarding auto-claim unique; skips and completed persist",async()=>{
  const db=await PGlite.create();
  try{
    await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,last_sign_in_at timestamptz);");
    const old="11111111-1111-4111-8111-111111111111",fresh="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
    await db.query("insert into auth.users values ($1,now()),($2,null),($3,null)",[old,fresh,other]);
    await db.exec(fs.readFileSync(new URL("../supabase/migrations/20261229071312_dashboard_onboarding_tours.sql",import.meta.url),"utf8"));
    assert.deepEqual((await db.query("select user_id,state from dashboard_onboarding_tours")).rows,[{user_id:old,state:"legacy"}]);
    await db.exec("set role authenticated");
    await assert.rejects(()=>db.query("select * from dashboard_onboarding_tours"),/permission denied/);
    await assert.rejects(()=>db.query("insert into dashboard_onboarding_tours(user_id,state) values($1,'started')",[fresh]),/permission denied/);
    await db.exec("reset role;set role anon");
    await assert.rejects(()=>db.query("select * from dashboard_onboarding_tours"),/permission denied/);
    await db.exec("reset role;set role service_role");
    await db.query("insert into dashboard_onboarding_tours(user_id,state) values($1,'started')",[fresh]);
    await assert.rejects(()=>db.query("insert into dashboard_onboarding_tours(user_id,state) values($1,'started')",[fresh]),/duplicate key/);
    await db.query("insert into dashboard_onboarding_tours(user_id,state,finished_at) values($1,'skipped',now()) on conflict(user_id) do update set state=excluded.state,finished_at=excluded.finished_at",[fresh]);
    assert.equal((await db.query("select state from dashboard_onboarding_tours where user_id=$1",[fresh])).rows[0].state,"skipped");
    await db.query("insert into dashboard_onboarding_tours(user_id,state,finished_at) values($1,'completed',now()) on conflict(user_id) do update set state=excluded.state,finished_at=excluded.finished_at",[fresh]);
    assert.equal((await db.query("select state from dashboard_onboarding_tours where user_id=$1",[fresh])).rows[0].state,"completed");
    assert.equal((await db.query("select state from dashboard_onboarding_tours where user_id=$1",[old])).rows[0].state,"legacy");
    assert.equal((await db.query("select state from dashboard_onboarding_tours where user_id=$1",[other])).rows.length,0);
  }finally{await db.close();}
});
test("tour endpoint derives identity from verified account, rejects other origins and persists only requested state",async()=>{
  const vm=await import("node:vm");
  const route=fs.readFileSync(new URL("../src/app/dashboard/assistant/tour/route.ts",import.meta.url),"utf8");
  const code=ts.transpileModule(route,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  let actor={user:{id:"verified-account"}},trusted=true,available=true,duplicate=false,fail=false;
  const writes=[];
  const table={insert:async value=>{writes.push(value);return {error:duplicate?{code:"23505"}:fail?{code:"503"}:null};}, upsert:async value=>{writes.push(value);return {error:fail?{code:"503"}:null};}};
  const context={exports:{},Response,Request,TextDecoder,Date,require:name=>name.includes("account-profile")?{accountActor:async()=>actor,accountHeaders:{"Cache-Control":"private, no-store"},profileAdmin:()=>available?{from:name=>{assert.equal(name,"dashboard_onboarding_tours");return table;}}:null}:{trustedOrigin:()=>trusted}};
  vm.runInNewContext(code,context);
  const post=(action,extra={})=>context.exports.POST(new Request("https://example.test/dashboard/assistant/tour",{method:"POST",body:JSON.stringify({action,...extra})}));
  trusted=false;assert.equal((await post("claim")).status,403);assert.equal(writes.length,0);
  trusted=true;actor=null;assert.equal((await post("claim")).status,401);assert.equal(writes.length,0);
  actor={user:{id:"verified-account"}};assert.equal((await post("invalid")).status,400);assert.equal(writes.length,0);
  assert.equal((await post("claim",{user_id:"x".repeat(900)})).status,400);assert.equal(writes.length,0);
  const response=await post("claim",{user_id:"other-account"});
  assert.deepEqual(await response.json(),{start:true});assert.equal(writes.at(-1).user_id,"verified-account");assert.equal(writes.at(-1).state,"started");
  duplicate=true;assert.deepEqual(await (await post("claim")).json(),{start:false});
  assert.deepEqual(await (await post("skipped",{user_id:"other-account"})).json(),{saved:true});assert.equal(writes.at(-1).user_id,"verified-account");assert.equal(writes.at(-1).state,"skipped");
  fail=true;assert.equal((await post("completed")).status,503);
  available=false;assert.equal((await post("claim")).status,503);
});

test("tour never leaves an invisible shield or locks the dashboard while finishing",()=>{
  const overlay=fs.readFileSync(new URL("../src/app/dashboard/assistant/tour/tour.tsx",import.meta.url),"utf8");
  const assistant=fs.readFileSync(new URL("../src/app/dashboard/assistant/assistant.tsx",import.meta.url),"utf8");
  assert.match(overlay,/if\(!target\|\|!real[\s\S]*?setLayout\(null\)/);
  assert.match(overlay,/\{ready&&<div className="eba-guide-tour__shield"/);
  assert.match(overlay,/if\(!ready\)return;[\s\S]*?dashboard\.inert=true/);
  assert.match(overlay,/return \(\)=>\{dashboard\.inert=before;\}/);
  assert.match(overlay,/right:12,bottom:12/);
  assert.match(assistant,/dismissTour\(\);void persistTour\(state\);/);
});

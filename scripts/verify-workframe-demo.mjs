import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {seedDemo, updateDemo, visibleApprovals, visibleMeetings, visibleTasks} from "../src/lib/workframe/model.ts";
import {PGlite} from "@electric-sql/pglite";
test("request routes are enforced, and a role can review only its own pending requests",()=>{
  const seed=seedDemo(); const action={type:"request",department:"Development",category:"Website approval",title:"Review sample",detail:"Fictional sample",to:"HOD"};
  const sent=updateDemo(seed,action,"new-request");
  assert.equal(sent.approvals[0].status,"Pending");assert.equal(seed.approvals.length,3);
  assert.throws(()=>updateDemo(sent,{type:"review",id:"new-request",status:"Approved",feedback:"Good"},"x"));
  const hod=updateDemo(sent,{type:"role",role:"HOD"},"x");
  assert(visibleApprovals(hod).some(a=>a.id==="new-request"));
  const approved=updateDemo(hod,{type:"review",id:"new-request",status:"Approved",feedback:"Approved"},"x");
  assert.equal(approved.approvals[0].status,"Approved");
  assert.throws(()=>updateDemo(approved,{type:"review",id:"new-request",status:"Declined",feedback:"No"},"x"));
  assert.throws(()=>updateDemo(hod,{...action,to:"Employee"},"bad"));
  assert.throws(()=>updateDemo(seed,{...action,department:"Marketing"},"bad"));
});
test("demo role checks gate task completion, meeting recipients and rooms",()=>{
  const seed=seedDemo();
  assert.throws(()=>updateDemo(seed,{type:"complete",id:"demo-t4"},"x"));
  assert(updateDemo(seed,{type:"complete",id:"demo-t1"},"x").tasks[0].done);
  assert.throws(()=>updateDemo(seed,{type:"meeting",title:"No",date:"2027-01-05",time:"10:00",participants:[]},"x"));
  const ceo=updateDemo(seed,{type:"role",role:"CEO"},"x");
  assert(visibleMeetings(ceo).every(m=>m.participants.includes("CEO")));
  assert.equal(visibleTasks(ceo).length,seed.tasks.length);
  assert.throws(()=>updateDemo(ceo,{type:"message",room:"Development",text:"No"},"x"));
  assert.throws(()=>updateDemo(seed,{type:"announcement",title:"No",body:"No"},"x"));
});
test("bounded text and reset are independent across synthetic visitors",()=>{
 const a=seedDemo(), b=seedDemo();
 assert.throws(()=>updateDemo(a,{type:"message",room:"General",text:"x".repeat(501)},"x"));
 const changed=updateDemo(a,{type:"message",room:"General",text:"Hello"},"only-a");
 assert.equal(b.messages.length,3);assert.equal(changed.messages.length,4);
 assert.equal(updateDemo(changed,{type:"reset"},"x").messages.length,3);
});
test("SQL denies anon/authenticated access and isolates session state; guarded CAS and expiry",async()=>{
  const db=new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role; create table public.real_staff_fixture(id int primary key); insert into public.real_staff_fixture values (42);");
    await db.exec(await readFile(new URL("../docs/workframe/demo-storage.sql",import.meta.url),"utf8"));
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(db.query("select * from public.workframe_demo_sessions"));
      await assert.rejects(db.query("select public.workframe_demo_start($1,$2)",["a".repeat(64),JSON.stringify(seedDemo())]));
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    const a="a".repeat(64),b="b".repeat(64);
    for(const key of [a,b])assert.equal((await db.query("select public.workframe_demo_start($1,$2) as success",[key,JSON.stringify(seedDemo())])).rows[0].success,true);
    const changed=updateDemo(seedDemo(),{type:"message",room:"General",text:"Visitor A only"},"a-test");
    const saved=await db.query("select public.workframe_demo_save($1,0,$2) as version",[a,JSON.stringify(changed)]);
    assert.equal(saved.rows[0].version,1);
    assert.equal((await db.query("select public.workframe_demo_save($1,0,$2) as version",[a,JSON.stringify(changed)])).rows[0].version,null);
    assert.equal((await db.query("select state from public.workframe_demo_sessions where token_hash=$1",[b])).rows[0].state.messages.length,3);
    await db.query("update public.workframe_demo_sessions set expires_at=now()-interval '1 hour' where token_hash=$1",[a]);
    assert.equal((await db.query("select public.workframe_demo_save($1,1,$2) as version",[a,JSON.stringify(changed)])).rows[0].version,null);
    await db.query("select public.workframe_demo_start($1,$2)",["c".repeat(64),JSON.stringify(seedDemo())]);
    assert.equal((await db.query("select count(*)::int as n from public.workframe_demo_sessions where token_hash=$1",[a])).rows[0].n,0);
    await db.exec("reset role");
    assert.equal((await db.query("select * from public.real_staff_fixture")).rows[0].id,42);
  } finally {await db.close();}
});
test("production demo routes never import staff authentication or actual company APIs",async()=>{
 const source=await readFile(new URL("../src/app/demo/api/route.ts",import.meta.url),"utf8");
 assert.match(source,/WORKFRAME_DEMO_ENABLED/);assert.match(source,/sameSite:"strict"/);assert.match(source,/httpOnly:true/);
 assert.doesNotMatch(source,/staffAdmin|staffActor|auth\.admin|\.storage\.|dashboard\/.*api|calendar\/sync/);
 assert.deepEqual(Array.from(source.matchAll(/\.from\("([^"]+)"\)/g),m=>m[1]),["workframe_demo_sessions"]);
 assert.deepEqual(Array.from(source.matchAll(/\.rpc\("([^"]+)",/g),m=>m[1]),["workframe_demo_start","workframe_demo_save"]);
});

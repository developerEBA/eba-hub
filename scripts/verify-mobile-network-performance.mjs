import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,statSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {runInNewContext} from "node:vm";
import {performance} from "node:perf_hooks";
import ts from "typescript";

const baseline="e2c574fdd58ba2b194e6610aa0d0f58dabf11ed0";
const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");
const source=(file,before)=>before?execFileSync("git",["show",baseline+":"+file],{cwd:root,encoding:"utf8"}):read(file);
const compile=(file,before,imports)=>{
  const harness={exports:{}};
  runInNewContext(ts.transpileModule(source(file,before),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{
    module:harness,exports:harness.exports,require:name=>{if(!Object.hasOwn(imports,name))throw Error("Unexpected dependency "+name);return imports[name];},
  });
  return harness.exports;
};

async function renderFixture(role,before,options={}){
  const calls={auth:0,role:0,assignment:0};
  const delay=async()=>{await new Promise(resolve=>setTimeout(resolve,options.rtt??20));};
  const user={id:"fixture",email:"fixture@enibrand.com",email_confirmed_at:options.verified===false?null:"verified"};
  const client={
    auth:{getUser:async()=>{calls.auth++;await delay();return {data:{user},error:null};}},
    from(table){
      const filters={};
      return {select(){return this;},eq(k,v){filters[k]=v;return this;},
        async maybeSingle(){assert.equal(table,"staff_memberships");calls.role++;await delay();return {data:options.inactive||filters.role&&filters.role!==role?null:{role,status:"active"},error:null};},
        async order(){assert.equal(table,"staff_department_assignments");calls.assignment++;await delay();return {data:options.noAssignments?[]:[{department:"development"}],error:null};},
      };
    }
  };
  // Emulates React's request-local argument memoization boundary, isolated
  // for every fixture render. Production React cache outside a render still
  // has no persistent cache; separate renders never share this Map.
  function cache(fn){
    const entries=[];
    return (...args)=>{
      const hit=entries.find(entry=>entry.args.length===args.length&&entry.args.every((value,index)=>value===args[index]));
      if(hit)return hit.result;
      const result=fn(...args);entries.push({args,result});return result;
    };
  }
  const staff=compile("src/lib/staff-auth.ts",before,{
    react:{cache},"next/headers":{cookies:async()=>({getAll:()=>[],set(){}})},"./supabase-client":{createSupabaseClient:()=>client,staffSessionCookie:"fixture"},
  });
  const access=compile("src/app/dashboard/access.ts",before,{
    "next/navigation":{redirect:()=>{throw Error("denied");}},"next/server":{connection:async()=>{}},"../../lib/staff-auth":staff,
  });
  const account=compile("src/lib/account-profile/server.ts",before,{
    "server-only":{},"../staff-auth":staff,"../staff-access/server":{},
  });
  const start=performance.now();
  const result=await access.requireOverviewAccess();
  const actor=await account.accountActor();
  return {calls,elapsed:Math.round(performance.now()-start),role:result.role,actorRole:actor?.role};
}
test("request-local identity avoids repeated auth and membership transport across real route + shell code",async()=>{
  for(const [role,beforeCount,afterCount] of [["ceo",4,2],["admin",4,2],["hod",6,3],["staff",6,2]]){
    let old;
    try{execFileSync("git",["cat-file","-e",baseline+"^{commit}"],{cwd:root,stdio:"ignore"});old=await renderFixture(role,true);}catch(error){
      if(old||!error.status)throw error;
      // A fresh shallow clone may not contain the historical baseline commit.
      console.log("Baseline revision absent from this checkout; asserting candidate counts only.");
    }
    const next=await renderFixture(role,false);
    const count=value=>Object.values(value.calls).reduce((sum,n)=>sum+n,0);
    if(old)assert.equal(count(old),beforeCount,role+" baseline requests");
    assert.equal(count(next),afterCount,role+" candidate requests");
    if(old){assert.equal(old.role,next.role);assert.equal(old.actorRole,next.actorRole);}
    console.log(role,JSON.stringify({baseline:old,candidate:next,fixtureRTT:20}));
  }
  await assert.rejects(renderFixture("hod",false,{noAssignments:true}),/denied/);
  await assert.rejects(renderFixture("hod",false,{verified:false}),/denied/);
  await assert.rejects(renderFixture("staff",false,{verified:false}),/denied/);
  await assert.rejects(renderFixture("admin",false,{inactive:true}),/denied/);
});
test("mobile data saver avoids speculative sidebar prefetch and noncritical robot has reduced image transfer",()=>{
  const link=read("src/app/dashboard/navigation-link.tsx");
  assert.match(link,/useState<true \| false>\(false\)/);
  assert.match(link,/saveData/);
  assert.doesNotMatch(link,/onTouchStart/);
  assert.match(read("src/app/dashboard/assistant/assistant.tsx"),/eba-assistant-robot-176.webp[\s\S]*?loading="eager"[\s\S]*?fetchPriority="low"/);
  const original=statSync(new URL("public/images/eba-assistant-robot.webp",root)).size;
  const resized=statSync(new URL("public/images/eba-assistant-robot-176.webp",root)).size;
  assert.ok(resized<original/2);
  console.log("assistant asset bytes",original,"->",resized);
});
test("Overview starts Employee calendar independently and shares one HOD focus request",()=>{
  const page=read("src/app/dashboard/page.tsx"),calendar=read("src/app/dashboard/calendar/server.ts");
  assert.match(page,/calendarAccess\.then\(async role =>/);
  assert.match(page,/loadOverviewMeetings\(client, userId, "HOD", sharedFocus\)/);
  assert.match(calendar,/sharedFocus \?\? loadTodayFocusMeetings/);
});

test("long-lived SSE membership checks bypass render memoization and detect revocation",async()=>{
  let active=true,checks=0;
  const client={from(){return {select(){return this;},eq(){return this;},async maybeSingle(){checks++;return {data:active?{role:"admin"}:null,error:null};}};}};
  const staff=compile("src/lib/staff-auth.ts",false,{
    react:{cache(fn){let previous;return (...args)=>previous??(previous=fn(...args));}},
    "next/headers":{cookies:async()=>({})},"./supabase-client":{},
  });
  const user={id:"fixture",email:"fixture@enibrand.com"};
  assert.equal(await staff.getActiveAccountRole(client,user),"Admin");
  active=false;
  assert.equal(await staff.getActiveAccountRole(client,user),"Admin","same render snapshot remains request-local");
  assert.equal(await staff.getActiveAccountRoleFresh(client,user),null,"stream heartbeat must see revocation");
  assert.equal(checks,2);
  for(const route of ["connect","games"]){
    const events=read("src/app/dashboard/"+route+"/events/route.ts");
    assert.match(events,/await getActiveAccountRoleFresh\(/);
    assert.doesNotMatch(events,/await getActiveAccountRole\(/);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { registerHooks } from "node:module";
import ts from "typescript";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.includes("/approvals/reviewer-feedback-validation.ts") && specifier.startsWith("./")) return nextResolve(specifier + ".ts", context);
  return nextResolve(specifier, context);
} });
const validation=await import("../src/app/dashboard/approvals/reviewer-feedback-validation.ts");
const contract=await import("../src/app/dashboard/approvals/reviewer-feedback-contract.ts");
const ranges=await import("../src/app/dashboard/approvals/reviewer-feedback-range.ts");
const { readBoundedFormData }=await import("../src/lib/upload-validation.mjs");
const id="12345678-1234-4123-8123-123456789012", actor="22345678-1234-4123-8123-123456789012", submission="32345678-1234-4123-8123-123456789012";
const uuid=value=>typeof value==="string"&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const compile=relative=>ts.transpileModule(readFileSync(new URL(relative,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const postCode=compile("../src/app/dashboard/approvals/feedback/api/route.ts");
const getCode=compile("../src/app/dashboard/approvals/feedback/[id]/route.ts");

function routeHarness({role="Admin",assigned=actor,status="pending",result="saved",uploadFailure=false,committed=false}={}) {
  const uploaded=[],removed=[],rpcCalls=[],refreshes=[];
  let prior=null;
  const chain=data=>({select(){return this},eq(){return this},async maybeSingle(){return {data,error:null}}});
  const routeClient={from(table){return chain(table==="approval_requests"?{id,status,assigned_reviewer_id:assigned,request_type:"sick",department:"development"}:prior)},async rpc(name,payload){
    if (name === "approval_can_decide") return {data: role !== "HOD" || assigned===actor,error:null};
    rpcCalls.push({name,payload});
    if(result==="transport_failure") {
      if(committed)prior={reviewer_id:actor,submission_id:submission,fingerprint:payload.p_fingerprint,files:payload.p_files};
      return {data:null,error:{code:"transport_failure"}};
    }
    if(result==="22023") return {data:null,error:{code:result}};
    return {data:result,error:null};
  }};
  const admin={from(){return chain(prior)},storage:{from(){return {async upload(path,file,options){uploaded.push({path,file,options});return {error:uploadFailure?{statusCode:"503"}:null}},async remove(paths){removed.push(...paths);return {error:null}}}}}};
  const runtimeModule={exports:{}};
  runInNewContext(postCode,{module:runtimeModule,exports:runtimeModule.exports,Request,Response,FormData,File,URL,console,process:{env:{NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid",SUPABASE_SERVICE_ROLE_KEY:"qa-only"}},require(name){
    if(name==="server-only")return{};
    if(name==="@supabase/supabase-js")return{createClient:()=>admin};
    if(name==="next/cache")return{revalidatePath:path=>refreshes.push(path)};
    if(name.endsWith("/access"))return{requireHodDashboardAccess:async()=>({client:routeClient,user:{id:actor},role,departments:["development"]})};
    if(name.endsWith("/review"))return{isRequestId:uuid};
    if(name.endsWith("/reviewer-feedback-contract"))return contract;
    if(name.endsWith("/reviewer-feedback-validation"))return validation;
    if(name.endsWith("/upload-validation.mjs"))return{readBoundedFormData};
    throw new Error("Unknown dependency "+name);
  }});
  async function submit({decision="approved",note="",files=[new File(["Evidence"],"evidence.txt",{type:"text/plain"})],origin="https://example.invalid"}={}) {
    const body=new FormData();
    body.set("id",id);body.set("submissionId",submission);body.set("decision",decision);body.set("note",note);
    for(const file of files)body.append("files",file);
    return runtimeModule.exports.POST(new Request("https://example.invalid/dashboard/approvals/feedback/api",{method:"POST",headers:{origin},body}));
  }
  return {submit,uploaded,removed,rpcCalls,refreshes};
}

test("reviewer HTTP route: a text-only decision and valid HOD attachment reach original guarded atomic RPC",async()=>{
  const old=routeHarness();
  assert.equal((await old.submit({files:[]})).status,200);
  assert.equal(old.uploaded.length,0);
  assert.deepEqual([...old.rpcCalls[0].payload.p_files],[]);
  const routed=routeHarness({role:"HOD"});
  assert.equal((await routed.submit({decision:"changes_requested",note:"Change the dates."})).status,200);
  assert.equal(routed.rpcCalls[0].name,"decide_approval_with_feedback");
  assert.equal(routed.uploaded[0].options.contentType,"text/plain");
  assert.equal(routed.rpcCalls[0].payload.p_files[0].path,routed.uploaded[0].path);
  assert.deepEqual(routed.refreshes,["/dashboard/approvals","/dashboard/requests"]);
});

test("reviewer HTTP route: denied HOD, wrong origin, required note and fake media are rejected before storage",async()=>{
  const denied=routeHarness({role:"HOD",assigned:"outsider"});
  assert.equal((await denied.submit()).status,404);
  const origin=routeHarness();
  assert.equal((await origin.submit({origin:"https://foreign.invalid"})).status,403);
  const invalid=routeHarness();
  assert.equal((await invalid.submit({decision:"changes_requested"})).status,400);
  assert.equal((await invalid.submit({files:[new File(["bad audio"],"fake.m4a",{type:"audio/mp4"})]})).status,415);
  for(const route of [denied,origin,invalid]) {assert.equal(route.uploaded.length,0);assert.equal(route.rpcCalls.length,0);}
});

test("reviewer HTTP route: voice-only change request keeps existing explanation constraint",async()=>{
  const wave=Buffer.alloc(46);
  wave.write("RIFF",0);wave.writeUInt32LE(38,4);wave.write("WAVE",8);wave.write("fmt ",12);wave.writeUInt32LE(16,16);
  wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);wave.writeUInt32LE(16000,28);
  wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write("data",36);wave.writeUInt32LE(2,40);
  const recording=new File([wave],"voice.wav",{type:"audio/wav"});
  const voice=routeHarness();
  const response=await voice.submit({decision:"changes_requested",files:[recording]});
  assert.equal(response.status,200);
  assert.equal(voice.rpcCalls[0].payload.p_note,contract.recordingExplanation);
  const retry=routeHarness();
  await retry.submit({decision:"changes_requested",files:[recording]});
  assert.equal(retry.rpcCalls[0].payload.p_fingerprint,voice.rpcCalls[0].payload.p_fingerprint);
  const text=routeHarness();
  await text.submit({decision:"changes_requested",note:"Change the dates.",files:[recording]});
  assert.equal(text.rpcCalls[0].payload.p_note,"Change the dates.");
  const missing=routeHarness();
  assert.equal((await missing.submit({decision:"changes_requested",files:[]})).status,400);
  assert.equal(missing.rpcCalls.length,0);
});

test("reviewer HTTP route: upload, losing review, confirmed SQL rollback and replay clean only staged paths",async()=>{
  for(const options of [{uploadFailure:true},{result:"decided"},{result:"22023"},{result:"replayed"}]){
    const route=routeHarness(options);
    const res=await route.submit();
    assert.equal(res.status,options.result==="replayed"?200:options.uploadFailure?503:409);
    assert.equal(route.uploaded.length,1);
    assert.deepEqual(route.removed,[route.uploaded[0].path]);
    assert.equal(route.rpcCalls.length,options.uploadFailure?0:1);
  }
});

test("reviewer HTTP route: network-ambiguous saves retain possible committed attachments",async()=>{
  const unknown=routeHarness({result:"transport_failure"});
  assert.equal((await unknown.submit()).status,503);
  assert.equal(unknown.removed.length,0);
  const committed=routeHarness({result:"transport_failure",committed:true});
  assert.equal((await committed.submit()).status,200);
  assert.equal(committed.removed.length,0);
});

test("viewer HTTP endpoint requires visible metadata and returns actual audio bytes with private range headers",async()=>{
  const file= new Blob(["0123456789"],{type:"audio/webm"});
  const asset={id:submission,path:"request/actor/attempt/asset",name:"Voice note.webm",bytes:file.size,mime:"audio/webm"};
  const runtimeModule={exports:{}};
  let visible=true,downloads=0;
  const client={from(){return {select(){return this},eq(){return this},async maybeSingle(){return {data:visible?{files:[asset]}:null,error:null}}}},storage:{from(){return {async download(){downloads++;return {data:file,error:null}}}}}};
  runInNewContext(getCode,{module:runtimeModule,exports:runtimeModule.exports,URL,Response,require(name){
    if(name.endsWith("/access"))return{requireOverviewAccess:async()=>({client})};
    if(name.endsWith("/review"))return{isRequestId:uuid};
    if(name.endsWith("/reviewer-feedback-contract"))return contract;
    if(name.endsWith("/reviewer-feedback-range"))return ranges;
    throw Error(name);
  }});
  const url=`https://example.invalid/dashboard/approvals/feedback/${id}?file=${submission}&play=1`;
  const params=Promise.resolve({id});
  let response=await runtimeModule.exports.GET(new Request(url,{headers:{range:"bytes=2-4"}}),{params});
  assert.equal(response.status,206);assert.equal(await response.text(),"234");assert.equal(response.headers.get("content-range"),"bytes 2-4/10");assert.equal(response.headers.get("cache-control"),"private, no-store");
  response=await runtimeModule.exports.GET(new Request(url,{headers:{range:"bytes=99-"}}),{params});assert.equal(response.status,416);
  response=await runtimeModule.exports.GET(new Request(url.replace("&play=1","")),{params});assert.equal(response.headers.get("content-disposition").startsWith("attachment"),true);
  visible=false;
  response=await runtimeModule.exports.GET(new Request(url),{params});assert.equal(response.status,404);assert.equal(downloads,3);
});

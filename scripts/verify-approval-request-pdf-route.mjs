import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as validator from "../src/app/dashboard/approvals/attachment-validation.ts";
import * as idempotency from "../src/app/dashboard/approvals/submission-idempotency.ts";
import * as persistence from "../src/app/dashboard/approvals/submission-persistence.ts";
import * as types from "../src/app/dashboard/approvals/department-approval-types.ts";
import { readBoundedFormData } from "../src/lib/upload-validation.mjs";

const id="12345678-1234-4123-8123-123456789012", actor="22345678-1234-4123-8123-123456789012", reviewer="32345678-1234-4123-8123-123456789012";
const origin="https://example.invalid";
const isRequestId=value=>typeof value==="string"&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const compile=path=>ts.transpileModule(readFileSync(new URL(path,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const employeeCode=compile("../src/app/dashboard/requests/api/route.ts");
const executiveCode=compile("../src/app/dashboard/approvals/api/route.ts");
const pdf=()=>new File(["%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"],"support.pdf",{type:"application/pdf"});

function harness(role,{eligible=true}={}) {
  const uploads=[],inserts=[],removed=[];
  let saved=null;
  const chain=data=>({select(){return this},eq(){return this},async maybeSingle(){return {data,error:null}}});
  const client={
    from(table){
      if(table==="staff_department_assignments") return {select(){return this},async eq(){return {data:[{department:"development"}],error:null}}};
      if(table==="connect_profiles") return chain({display_name:"Synthetic requester"});
      if(table==="approval_requests")return {...chain(saved),insert(row){inserts.push(row);saved={...row,routing_version:1};return {select(){return this},async single(){return {data:{id:row.id},error:null}}}}};
      throw Error("Unexpected table");
    },
    async rpc(name){assert.equal(name,"approval_reviewers");return {data:eligible?[{id:reviewer}]:[],error:null};},
  };
  const admin={storage:{from(bucket){assert.equal(bucket,"approval-request-files");return {
    async upload(path,file,options){uploads.push({path,file,options});return {error:null};},
    async remove(paths){removed.push(...paths);return {error:null};},
  }}}};
  const access=async()=>({client,user:{id:actor},role,departments:["development"]});
  const routeModule={exports:{}};
  runInNewContext(role==="Employee"?employeeCode:executiveCode,{module:routeModule,exports:routeModule.exports,Request,Response,FormData,File,URL,console,process:{env:{NEXT_PUBLIC_SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:"test-only"}},
    require(name){
      if(name==="server-only")return {};
      if(name==="@supabase/supabase-js")return {createClient:()=>admin};
      if(name.endsWith("/access"))return {requireEmployeeDashboardAccess:access,requireHodDashboardAccess:access};
      if(name.endsWith("/attachment-validation"))return validator;
      if(name.endsWith("/review"))return {isRequestId};
      if(name.endsWith("/submission-idempotency"))return idempotency;
      if(name.endsWith("/submission-persistence"))return persistence;
      if(name.endsWith("/department-approval-types"))return types;
      if(name.endsWith("/upload-validation.mjs"))return {readBoundedFormData};
      throw Error("Unexpected dependency "+name);
    }
  });
  async function submit({file=pdf(),link="",type="development_website",urlOrigin=origin}={}) {
    const body=new FormData();
    for(const [name,value] of Object.entries({requestId:id,title:"Synthetic PDF approval",message:"Synthetic detail",department:"development",requestType:type,assignedReviewerId:reviewer,externalUrl:link}))body.set(name,value);
    if(type==="leave"){body.set("startDate","2027-01-02");body.set("endDate","2027-01-03");}
    if(file)body.append("files",file);
    const url=origin+(role==="Employee"?"/dashboard/requests/api":"/dashboard/approvals/api");
    return routeModule.exports.POST(new Request(url,{method:"POST",headers:{origin:urlOrigin},body}));
  }
  return {submit,uploads,inserts,removed};
}

test("Employee, HOD and Admin actual submission routes upload PDF without requiring a link",async()=>{
  for(const role of ["Employee","HOD","Admin"]){
    const route=harness(role);
    const response=await route.submit();
    assert.equal(response.status,200,role+":"+await response.clone().text());
    assert.equal(route.uploads.length,1);
    assert.equal(route.uploads[0].file.type,"application/pdf");
    assert.equal(route.uploads[0].options.contentType,"application/pdf");
    assert.match(route.uploads[0].path,new RegExp("^"+id+"/[a-f0-9]{64}\\.pdf$"));
    assert.equal(route.inserts[0].external_url,null);
    assert.equal(route.inserts[0].attachment_names[0],route.uploads[0].path.split("/")[1]);
    assert.equal(route.inserts[0].assigned_reviewer_id,reviewer);
    const replay=await route.submit();
    assert.equal(replay.status,200);
    assert.equal((await replay.json()).replayed,true);
    assert.equal(route.uploads.length,1);
  }
});

test("PDF and optional link coexist; link-only remains allowed except leave",async()=>{
  for(const role of ["Employee","HOD","Admin"]){
    const route=harness(role);
    assert.equal((await route.submit({link:"https://example.invalid/evidence"})).status,200);
    assert.equal(route.inserts[0].external_url,"https://example.invalid/evidence");
    const linkOnly=harness(role);
    assert.equal((await linkOnly.submit({file:null,link:"https://example.invalid/evidence"})).status,200);
    assert.equal(linkOnly.uploads.length,0);
    const leave=harness(role);
    assert.equal((await leave.submit({file:null,type:"leave"})).status,400);
    assert.equal((await leave.submit({type:"leave"})).status,200);
  }
});

test("malformed PDF or unauthorized reviewer/origin is rejected before Storage",async()=>{
  for(const role of ["Employee","HOD","Admin"]){
    const fake=harness(role);
    assert.equal((await fake.submit({file:new File(["not PDF"],"fake.pdf",{type:"application/pdf"})})).status,415);
    const denied=harness(role,{eligible:false});
    assert.equal((await denied.submit()).status,403);
    const originDenied=harness(role);
    assert.equal((await originDenied.submit({urlOrigin:"https://foreign.invalid"})).status,403);
    for(const route of [fake,denied,originDenied]){
      assert.equal(route.uploads.length,0);assert.equal(route.inserts.length,0);
    }
  }
});

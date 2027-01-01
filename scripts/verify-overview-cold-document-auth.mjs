import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server.js";
import ts from "typescript";
import { webcrypto } from "node:crypto";
const require=createRequire(import.meta.url);
const read = (p) => readFileSync(new URL("../"+p,import.meta.url),"utf8");
const code=ts.transpileModule(read("src/proxy.ts"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const cookie="eba-staff-session";
const now=()=>Math.floor(Date.now()/1000);
const enc=(x)=>Buffer.from(JSON.stringify(x)).toString("base64url");
const user={id:"00000000-0000-4000-8000-000000000123",aud:"authenticated",role:"authenticated",email:"synthetic@enibrand.com",email_confirmed_at:new Date().toISOString(),created_at:new Date().toISOString(),app_metadata:{},user_metadata:{}};
const signing=await webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const jwk={...await webcrypto.subtle.exportKey("jwk",signing.publicKey),kid:"fixture-only",alg:"ES256",use:"sig"};
async function token(exp, forged=false){
  const content=enc({typ:"JWT",alg:"ES256",kid:"fixture-only"})+"."+enc({sub:user.id,exp,iat:now()-20,aud:"authenticated",role:"authenticated",iss:"https://fixture.example/auth/v1"});
  const signature=await webcrypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signing.privateKey,Buffer.from(content));
  return content+"."+(forged?Buffer.alloc(64).toString("base64url"):Buffer.from(signature).toString("base64url"));
}
async function makeSession(exp,{forged=false,refresh="fixture-refresh"}={}){
  return {access_token:await token(exp,forged),refresh_token:refresh,expires_at:exp,expires_in:exp-now(),token_type:"bearer",user};
}
function request(session,{path="/dashboard",mode="navigate",dest="document",method="GET",extra={}}={}){
  const headers=new Headers({"sec-fetch-mode":mode,"sec-fetch-dest":dest,...extra});
  if(session)headers.set("cookie",cookie+"=base64-"+enc(session));
  return new NextRequest("https://hub.example"+path,{method,headers});
}
function harness(){
  const calls=[];
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
  const fetch=async (url,init={})=>{
    const pathname=new URL(typeof url==="string"?url:url.url).pathname;
    calls.push(pathname);
    if(pathname.endsWith("/.well-known/jwks.json")){await new Promise(r=>setTimeout(r,120));return json({keys:[jwk]});}
    if(pathname.endsWith("/token"))return json(await makeSession(now()+3600));
    if(pathname.endsWith("/user")){
      const auth=new Headers(init.headers).get("authorization")??"";
      if(auth.endsWith("."+Buffer.alloc(64).toString("base64url")))return json({message:"invalid JWT",code:"bad_jwt"},401);
      return json(user);
    }
    throw Error("Unexpected fetch "+pathname);
  };
  const factory=(cookies)=>createServerClient("https://fixture.example","fixture-public-key",{cookieOptions:{name:cookie,httpOnly:true,secure:true},cookies,global:{fetch}});
  const exports={};
  new Function("require","exports",code)((name)=>name==="next/server"?{NextResponse}:name==="./lib/supabase-client"?{createSupabaseClient:factory,staffSessionCookie:cookie}:require(name),exports);
  const page = (req)=>factory({getAll:()=>req.cookies.getAll(),setAll(){}});
  return {calls,proxy:exports.proxy,page};
}

test("cold document performs no duplicate JWKS fetch, and still has server getUser validation",async()=>{
  const h=harness(),req=request(await makeSession(now()+3600));
  const response=await h.proxy(req);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.match(response.headers.get("server-timing"),/^eba-session;dur=\d+$/);
  assert.deepEqual(h.calls,[]);
  const confirmed=await h.page(req).auth.getUser();
  assert.equal(confirmed.data.user.id,user.id);
  assert.deepEqual(h.calls,["/auth/v1/user"]);
});
test("expired cookie refreshes and the browser receives updated session before page validation",async()=>{
  const h=harness(),req=request(await makeSession(now()-10));
  const response=await h.proxy(req);
  assert.ok(h.calls.includes("/auth/v1/token"),"SDK still refreshes expired token");
  assert.ok(response.headers.get("set-cookie")?.includes(cookie));
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.equal((await h.page(req).auth.getUser()).data.user.id,user.id);
  assert.equal(h.calls.filter(x=>x.endsWith("/token")).length,1);
});
test("forged-cookie result is not trusted, signed-out path gives no user",async()=>{
  const h=harness(),forged=request(await makeSession(now()+3600,{forged:true}));
  await h.proxy(forged);
  assert.equal((await h.page(forged).auth.getUser()).data.user,null);
  const missing=request(null);await h.proxy(missing);
  assert.equal((await h.page(missing).auth.getUser()).data.user,null);
  // The actual protected server entrypoint must gate *all* private Overview work.
  const src=read("src/app/dashboard/page.tsx");
  assert.match(src,/async function ProtectedOverview\(\)\s*\{[\s\S]*?await requireOverviewAccess\(\);[\s\S]*?client\.rpc/);
  assert.match(read("src/app/dashboard/access.ts"),/async function requireOverviewAccess\(\)[\s\S]*?getVerifiedStaffSession\(\)[\s\S]*?redirect\("\/sign-in"\)[\s\S]*?getStaffRole/);
  assert.match(read("src/lib/staff-auth.ts"),/auth\.getUser\(\)/);
  assert.match(read("src/lib/staff-auth.ts"),/\.eq\("status", "active"\)/);
});
test("API, RSC, action and subroutes still use claims verification rather than the cold-document path",async()=>{
  const h=harness();
  const valid=await makeSession(now()+3600);
  for(const opts of [{path:"/dashboard/settings"},{path:"/dashboard/clients"},{path:"/dashboard/notifications/api",mode:"cors",dest:"empty"},{extra:{rsc:"1"}},{method:"POST"},{path:"/dashboard?x=1"},{mode:"cors"},{extra:{"next-action":"fixture"}}]){
    const response=await h.proxy(request(valid,opts));
    assert.equal(response.headers.get("server-timing"),null);
    assert.equal(response.headers.get("cache-control"),"private, no-store");
  }
  assert.ok(h.calls.includes("/auth/v1/.well-known/jwks.json"),"normal routes retain getClaims signature verification");
  const locked=await h.proxy(request(valid,{path:"/client/portal"}));
  assert.equal(locked.status,404);
});

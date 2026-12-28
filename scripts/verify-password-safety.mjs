import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import ts from "typescript";
const read=(p)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
function load(path,imports,extras={}){
 const exports={};
 runInNewContext(ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {exports,require:name=>{if(!Object.hasOwn(imports,name))throw Error("unexpected "+name);return imports[name]},Request,Response,URL,TextDecoder,AbortSignal,...extras});
 return exports;
}
const {screenNewPassword}=load("src/lib/password-safety.ts",{"server-only":{},"node:crypto":{createHash}});
const synthetic="Synthetic-password-Long-42";
const hash=createHash("sha1").update(synthetic).digest("hex").toUpperCase();
test("only five SHA-1 prefix characters are sent with padding, and padded zero matches are not compromised",async()=>{
 let calls=0;
 const fetcher=async(url,init)=>{calls++;assert.equal(url,"https://api.pwnedpasswords.com/range/"+hash.slice(0,5));assert.ok(!url.includes(synthetic)&&!url.includes(hash));assert.equal(init.headers["Add-Padding"],"true");assert.equal(init.credentials,"omit");assert.equal(init.cache,"no-store");assert.equal(init.redirect,"error");return new Response(hash.slice(5)+":0\n"+"F".repeat(35)+":12\r\n",{status:200})};
 assert.equal(await screenNewPassword(synthetic,fetcher),"not-found");assert.equal(calls,1);
 assert.equal(await screenNewPassword(synthetic,async()=>new Response(hash.slice(5)+":9\r\n")),"compromised");
});
test("network, malformed or oversized lookup is never falsely accepted as not-found",async()=>{
 for(const fetcher of [async()=>{throw Error("offline")},async()=>new Response("",{status:200}),async()=>new Response("malformed"),async()=>new Response("x".repeat(300000)),async()=>new Response("",{status:503})])assert.equal(await screenNewPassword(synthetic,fetcher),"unavailable");
});
test("account password update preserves authorization, re-verifies current password first, blocks breached passwords",async()=>{
 let currentValid=true,safety="compromised",updated=0,screened=0;
 const client={auth:{signInWithPassword:async()=>({error:currentValid?null:{},data:{user:{id:"fixture"}}}),updateUser:async()=>{updated++;return {error:null}}}};
 const route=load("src/app/account/profile/password/route.ts",{
 "../../../../lib/account-profile/server":{accountActor:async()=>({client,user:{id:"fixture",email:"fixture@enibrand.com"}}),accountHeaders:{}},
 "../../../../lib/staff-access/server":{trustedOrigin:()=>true},
 "../../../../lib/password-safety":{screenNewPassword:async()=>{screened++;return safety},compromisedPasswordMessage:"known breach",passwordCheckUnavailableMessage:"retry"}
 });
 const post=()=>route.POST(new Request("https://hub.test/account/profile/password",{method:"POST",body:JSON.stringify({currentPassword:"fixture",newPassword:synthetic,confirmPassword:synthetic})}));
 currentValid=false;assert.equal((await post()).status,400);assert.equal(screened,0);
 currentValid=true;assert.equal((await post()).status,400);assert.equal(updated,0);
 safety="unavailable";assert.equal((await post()).status,503);assert.equal(updated,0);
 safety="not-found";assert.equal((await post()).status,200);assert.equal(updated,1);
});
test("new invitation password is checked before consuming OTP; existing account acceptance is unchanged",()=>{
 const src=read("src/app/staff/invitation/api/route.ts");
 assert.ok(src.indexOf("await screenNewPassword(data.password)")<src.indexOf("await client.auth.verifyOtp"));
 assert.match(src,/if\(info.new_account\)\{\s*const safety=await screenNewPassword/);
 assert.doesNotMatch(read("src/app/sign-in/actions.ts"),/screenNewPassword/);
});

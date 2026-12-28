import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createECDH } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
const require=createRequire(import.meta.url);
function load(path,imports={},extra={}){
 const fixtureModule={exports:{}};
 const source=readFileSync(new URL("../"+path,import.meta.url),"utf8");
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:fixtureModule,exports:fixtureModule.exports,require:name=>Object.hasOwn(imports,name)?imports[name]:require(name),Buffer,URL,TextDecoder,Request,Response,Date,Error,console,process,...extra});
 return fixtureModule.exports;
}
const validator=load("src/lib/web-push/endpoint.ts");
const ec=createECDH("prime256v1");ec.generateKeys();
const keys={p256dh:ec.getPublicKey().toString("base64url"),auth:Buffer.alloc(16,8).toString("base64url")};
const good=["https://fcm.googleapis.com/fcm/send/test","https://updates.push.services.mozilla.com/wpush/v2/test","https://device.notify.windows.com/example","https://web.push.apple.com/test","https://test.push.apple.com/path"];
const bad=["https://evil.example/x","https://127.0.0.1/x","https://fcm.googleapis.com.evil.example/x","https://evilpush.apple.com/x","https://fcm.googleapis.com:444/x","https://fcm.googleapis.com/x#frag","https://name@fcm.googleapis.com/x","http://fcm.googleapis.com/x"," https://fcm.googleapis.com/x","not-url"];
test("Android, Firefox, Windows and Apple push endpoints pass; deceptive or nonstandard destinations fail",()=>{
 for(const url of good)assert.equal(validator.trustedPushEndpoint(url).href,url);
 for(const url of bad)assert.throws(()=>validator.trustedPushEndpoint(url),/web_push_endpoint_invalid/);
});
test("Only canonical Web Push key pairs with a valid P-256 public point pass",()=>{
 assert.equal(validator.validatedPushKeys(keys.p256dh,keys.auth).publicKey.length,65);
 const invalidPoint=Buffer.alloc(65);invalidPoint[0]=4;
 assert.throws(()=>validator.validatedPushKeys(invalidPoint.toString("base64url"),keys.auth),/web_push_subscription_invalid/);
 assert.throws(()=>validator.validatedPushKeys(keys.p256dh,keys.auth+"="),/web_push_subscription_invalid/);
 assert.throws(()=>validator.validatedPushKeys(keys.p256dh,Buffer.alloc(15).toString("base64url")),/web_push_subscription_invalid/);
});
test("Subscription body streaming rejects excessive declared or undeclared size before JSON parse",async()=>{
 const req=(body,headers={})=>new Request("https://hub.example/api",{method:"POST",body,headers});
 assert.deepEqual(JSON.parse(JSON.stringify(await validator.readPushSubscriptionJson(req('{"ok":true}')))),{ok:true});
 await assert.rejects(validator.readPushSubscriptionJson(req("{}",{"content-length":"9000"})),/web_push_body_too_large/);
 await assert.rejects(validator.readPushSubscriptionJson(req("x".repeat(8193))),/web_push_body_too_large/);
 await assert.rejects(validator.readPushSubscriptionJson(req("bad")));
});
test("Subscription route rejects wrong provider, malformed point and stale account without persistence; accepts valid new account binding",async()=>{
 const user="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",written=[];
 const pub=keys.p256dh,secret=Buffer.alloc(32,7).toString("base64url");
 const route=load("src/app/api/web-push/subscriptions/route.ts",{
  "next/server":{NextResponse:{json:(body,opts={})=>Response.json(body,opts)}},
  "../../../../lib/staff-auth":{createStaffClient:async()=>({auth:{getUser:async()=>({data:{user:{id:user,email_confirmed_at:"yes"}}})}}),getActiveAccountRole:async()=>"Admin"},
  "../../../../lib/staff-access/server":{staffHeaders:{"Cache-Control":"private, no-store"},staffAdmin:()=>({from:()=>({upsert:async row=>{written.push(row);return {error:null}}})})},
  "../../../../lib/web-push/endpoint":validator
 },{process:{env:{NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY:pub,WEB_PUSH_VAPID_PUBLIC_KEY:pub,WEB_PUSH_VAPID_PRIVATE_KEY:secret,WEB_PUSH_VAPID_SUBJECT:"mailto:push@example.test"}}});
 const payload={expectedUserId:user,endpoint:good[0],keys};
 const call=(body,origin="https://hub.example")=>route.POST(new Request("https://hub.example/api/web-push/subscriptions",{method:"POST",body:JSON.stringify(body),headers:{origin}}));
 assert.equal((await call(payload,"https://evil.example")).status,403);
 assert.equal((await call({...payload,expectedUserId:other})).status,409);
 assert.equal((await call({...payload,expectedUserId:undefined})).status,409);
 assert.equal((await call({...payload,endpoint:bad[0]})).status,400);
 const invalidPoint=Buffer.alloc(65);invalidPoint[0]=4;
 assert.equal((await call({...payload,keys:{...keys,p256dh:invalidPoint.toString("base64url")}})).status,400);
 assert.equal((await call({...payload,extra:"x".repeat(9000)})).status,413);
 assert.equal(written.length,0);
 assert.equal((await call(payload)).status,200);
 assert.equal(written.length,1);assert.equal(written[0].user_id,user);assert.equal(written[0].endpoint,good[0]);
});

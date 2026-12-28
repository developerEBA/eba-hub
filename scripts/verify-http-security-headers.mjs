import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { runInNewContext } from "node:vm";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("global baseline blocks framing, MIME sniffing and referrer leaking without breaking audio/meetings",()=>{
 const exports={};runInNewContext(ts.transpileModule(read("src/lib/http-security-headers.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
 const header=Object.fromEntries(exports.appSecurityHeaders.map(x=>[x.key.toLowerCase(),x.value]));
 assert.equal(header["x-frame-options"],"DENY");
 assert.equal(header["x-content-type-options"],"nosniff");
 assert.equal(header["referrer-policy"],"no-referrer");
 assert.match(header["content-security-policy"],/frame-ancestors 'none'/);
 assert.match(header["content-security-policy"],/base-uri 'self'/);
 assert.match(header["content-security-policy"],/object-src 'none'/);
 assert.match(header["permissions-policy"],/microphone=\(self\)/);
 assert.match(header["permissions-policy"],/camera=\(self\)/);
 const config=read("next.config.ts");assert.match(config,/source: "\/:path\*", headers: appSecurityHeaders/);
 // File responses keep their intentionally stricter policy; app policy
 // must not rewrite protected response caching.
 for(const route of ["src/app/dashboard/approvals/attachments/[id]/route.ts","src/app/dashboard/approvals/feedback/[id]/route.ts","src/app/account/profile/photo/[userId]/route.ts"]){
  assert.match(read(route),/default-src 'none'; sandbox/);
 }
});

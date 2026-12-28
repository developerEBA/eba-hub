import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { audioPlayedFraction,receiptState,allListened } from "../src/app/dashboard/connect/message-receipts.ts";

test("played audio uses actual TimeRanges, not skipped position or seeking",()=>{
 const ranges=(pairs,duration)=>({duration,played:{length:pairs.length,start:i=>pairs[i][0],end:i=>pairs[i][1]}});
 assert.equal(audioPlayedFraction(ranges([[0,1]],10)),.1);
 assert.equal(audioPlayedFraction(ranges([[0,2],[9,10]],10)),.3);
 assert.equal(audioPlayedFraction(ranges([[0,9.5]],10)),.95);
 assert.equal(audioPlayedFraction(ranges([[0,5]],Infinity)),0);
});
test("group info never claims all read if an original recipient is unavailable; listened separate",()=>{
 const row=(props={})=>({available:true,recipient_id:"a",message_id:1,delivered_at:null,read_at:null,listened_at:null,...props});
 assert.equal(receiptState([row({delivered_at:"now",read_at:"now"}),row({available:false})]),"sent");
 assert.equal(receiptState([row({delivered_at:"now",read_at:"now"}),row({delivered_at:"now"})]),"delivered");
 assert.equal(allListened([row({listened_at:"now"}),row({read_at:"now"})]),false);
});
test("receipt POST rejects oversized JSON, foreign origins, wrong account and invalid ids; accepted exact client IDs only",async()=>{
 const file=readFileSync(new URL("../src/app/dashboard/connect/receipts/route.ts",import.meta.url),"utf8");
 const compiled=ts.transpileModule(file,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const harness={exports:{}},calls=[];
 runInNewContext(compiled,{module:harness,exports:harness.exports,Request,Response,URL,Uint8Array,TextDecoder,require(name){assert.equal(name,"../../access");return{requireOverviewAccess:async()=>({user:{id:"receiver"},client:{rpc:async(name,payload)=>{calls.push({name,payload});return {error:null}}}})}}});
 const post=(data,origin="https://example.invalid")=>harness.exports.POST(new Request("https://example.invalid/dashboard/connect/receipts",{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(data)}));
 assert.equal((await post({kind:"read",messageIds:[1],expectedUserId:"other"})).status,403);
 assert.equal((await post({kind:"delivered",messageIds:[1]},"https://foreign.invalid")).status,403);
 assert.equal((await post({kind:"read",messageIds:[-1]})).status,400);
 assert.equal((await post({kind:"read",messageIds:[1],padding:"x".repeat(6000)})).status,413);
 assert.equal(calls.length,0);
 assert.equal((await post({kind:"delivered",messageIds:[1,1,2],expectedUserId:"receiver"})).status,200);
 assert.equal(calls[0].name,"connect_ack_message_receipts");
 assert.deepEqual([...calls[0].payload.p_message_ids],[1,2]);
});

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { seedDemo, updateDemo, type DemoState } from "@/lib/workframe/model";

const name = "workframe-demo-session";
const headers = {"Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer"};
const json = (data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const enabled=()=>process.env.WORKFRAME_DEMO_ENABLED==="true";
function database(){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY??process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)throw Error("Demo database unavailable.");
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
function hash(token:string){return createHash("sha256").update(token).digest("hex");}
function session(req:NextRequest){const value=req.cookies.get(name)?.value;return value&&/^[0-9a-f]{64}$/.test(value)?hash(value):null;}
function originAllowed(req:NextRequest){
  const origin=process.env.WORKFRAME_DEMO_ORIGIN;
  return !!origin && req.headers.get("origin")===origin;
}
async function body(req:NextRequest){
  const reader=req.body?.getReader();if(!reader)throw Error("Invalid request.");
  let size=0;const decoder=new TextDecoder();let result="";
  try {while(true){const read=await reader.read();if(read.done)break;size+=read.value.byteLength;if(size>4096){await reader.cancel();throw Error("Request too large.");}result+=decoder.decode(read.value,{stream:true});}result+=decoder.decode();return JSON.parse(result);}
  finally{reader.releaseLock();}
}
async function read(db:ReturnType<typeof database>,tokenHash:string){
  const {data,error}=await db.from("workframe_demo_sessions").select("state, version, expires_at").eq("token_hash",tokenHash).gt("expires_at",new Date().toISOString()).maybeSingle();
  if(error)throw Error("Demo temporarily unavailable.");
  return data as {state:DemoState;version:number;expires_at:string}|null;
}
export async function GET(req:NextRequest){
  if(!enabled())return json({error:"Demo unavailable."},404);
  const key=session(req);if(!key)return json({error:"Start a demo session."},401);
  try {const row=await read(database(),key);return row?json(row):json({error:"Session expired. Start a new demo."},401);}
  catch{return json({error:"Demo temporarily unavailable."},503);}
}
export async function POST(req:NextRequest){
  if(!enabled())return json({error:"Demo unavailable."},404);
  if(!originAllowed(req))return json({error:"Invalid request origin."},403);
  if(!req.headers.get("content-type")?.startsWith("application/json"))return json({error:"JSON required."},415);
  let input:Record<string,unknown>;
  try{input=await body(req);if(!input||typeof input!=="object"||Array.isArray(input))throw Error();}
  catch{return json({error:"Invalid request."},400);}
  try{
    const db=database(); const key=session(req);
    const row=key?await read(db,key):null;
    if(input.type==="start"){
      if(row)return json(row);
      const token=randomBytes(32).toString("hex"),state=seedDemo();
      const {data,error}=await db.rpc("workframe_demo_start",{p_hash:hash(token),p_state:state});
      if(error)return json({error:"Demo temporarily unavailable."},503);
      if(data!==true)return json({error:"Demo is busy. Please try later."},429);
      const response=json({state,version:0});
      response.cookies.set(name,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/demo",maxAge:7200});
      return response;
    }
    if(!key||!row)return json({error:"Demo session expired. Please start again."},401);
    if(input.version!==row.version)return json({error:"Demo changed in another tab; refresh the page."},409);
    if(row.version>=180)return json({error:"Demo session limit reached."},429);
    let state:DemoState;
    try{state=updateDemo(row.state,input.action,randomUUID());}
    catch(e){return json({error:e instanceof Error?e.message:"Invalid action."},400);}
    const {data,error}=await db.rpc("workframe_demo_save",{p_hash:key,p_version:row.version,p_state:state});
    if(error)return json({error:"Demo temporarily unavailable."},503);
    if(typeof data!=="number")return json({error:"Please wait briefly, then retry."},409);
    return json({state,version:data,expires_at:row.expires_at});
  }catch{return json({error:"Demo temporarily unavailable."},503);}
}

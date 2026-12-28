import { NextResponse } from "next/server";
import { createStaffClient, getActiveAccountRole, getEmployeeDashboardAccess, getHodDashboardAccess } from "../../../../lib/staff-auth";
import { readPushSubscriptionJson, trustedPushEndpoint, validatedPushKeys } from "../../../../lib/web-push/endpoint";
import { staffAdmin, staffHeaders } from "../../../../lib/staff-access/server";

async function actor(){
  const client=await createStaffClient();if(!client)return null;
  const {data,error}=await client.auth.getUser();if(error||!data.user||!data.user.email_confirmed_at)return null;
  const role=await getActiveAccountRole(client,data.user);if(!role)return null;
  if(role==="Employee"&&!await getEmployeeDashboardAccess(client,data.user))return null;
  if(role==="HOD"&&!await getHodDashboardAccess(client,data.user))return null;
  return {id:data.user.id};
}
function sameOrigin(request:Request){const origin=request.headers.get("origin");try{return Boolean(origin&&new URL(origin).origin===new URL(request.url).origin);}catch{return false;}}
function pushSenderConfigured(){
  const browserKey=process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY??"",serverKey=process.env.WEB_PUSH_VAPID_PUBLIC_KEY??"",privateKey=process.env.WEB_PUSH_VAPID_PRIVATE_KEY??"",subject=process.env.WEB_PUSH_VAPID_SUBJECT??"";
  return browserKey.length>0&&browserKey===serverKey&&Buffer.from(serverKey,"base64url").length===65
    &&Buffer.from(privateKey,"base64url").length===32&&(/^(mailto:|https:\/\/)/.test(subject));
}
export async function POST(request:Request){
  if(!sameOrigin(request))return NextResponse.json({error:"Request origin denied."},{status:403,headers:staffHeaders});
  const user=await actor();if(!user)return NextResponse.json({error:"An active verified Hub account is required."},{status:401,headers:staffHeaders});
  let body:unknown;try{body=await readPushSubscriptionJson(request);}catch(error){return NextResponse.json({error:"Invalid subscription."},{status:error instanceof Error&&error.message==="web_push_body_too_large"?413:400,headers:staffHeaders});}
  const s=body&&typeof body==="object"?(body as {endpoint?:unknown;expectedUserId?:unknown;keys?:{p256dh?:unknown;auth?:unknown}}):null;
  if(typeof s?.endpoint!=="string"||s.endpoint.length>2048||typeof s.keys?.p256dh!=="string"||typeof s.keys.auth!=="string")return NextResponse.json({error:"Invalid subscription."},{status:400,headers:staffHeaders});
  if(s.expectedUserId!==user.id)return NextResponse.json({error:"Refresh EBA Hub before enabling alerts for this account."},{status:409,headers:staffHeaders});
  try{validatedPushKeys(s.keys.p256dh,s.keys.auth);}catch{return NextResponse.json({error:"Invalid subscription keys."},{status:400,headers:staffHeaders});}
  try{trustedPushEndpoint(s.endpoint);}catch{return NextResponse.json({error:"This browser push provider is unsupported."},{status:400,headers:staffHeaders});}
  if(!pushSenderConfigured()){console.warn("[web-push] subscription setup pending: sender configuration incomplete");return NextResponse.json({error:"Desktop notifications are not ready."},{status:503,headers:staffHeaders});}
  const db=staffAdmin();if(!db){console.error("[web-push] subscription setup pending: service database client unavailable");return NextResponse.json({error:"Desktop notifications are not ready."},{status:503,headers:staffHeaders});}
  const {error}=await db.from("web_push_subscriptions").upsert({user_id:user.id,endpoint:s.endpoint,p256dh:s.keys.p256dh,auth_key:s.keys.auth,updated_at:new Date().toISOString()},{onConflict:"endpoint"});
  if(error){console.error("[web-push] subscription setup pending: database registration failed");return NextResponse.json({error:"Desktop notifications are not ready."},{status:503,headers:staffHeaders});}
  return NextResponse.json({ok:true},{headers:staffHeaders});
}
export async function DELETE(request:Request){
  if(!sameOrigin(request))return NextResponse.json({error:"Request origin denied."},{status:403,headers:staffHeaders});
  const user=await actor();if(!user)return NextResponse.json({error:"An active verified Hub account is required."},{status:401,headers:staffHeaders});
  let endpoint="",ownerId="";try{const body=await readPushSubscriptionJson(request) as {endpoint?:unknown;ownerId?:unknown};endpoint=typeof body.endpoint==="string"?body.endpoint:"";ownerId=typeof body.ownerId==="string"?body.ownerId:"";}catch{}
  if(!endpoint||endpoint.length>2048||!/^[0-9a-f-]{36}$/i.test(ownerId))return NextResponse.json({error:"Invalid subscription."},{status:400,headers:staffHeaders});
  const db=staffAdmin();if(!db)return NextResponse.json({error:"Desktop notifications are unavailable."},{status:503,headers:staffHeaders});
  // Endpoint possession plus an authenticated Hub session permits removal of this device endpoint,
  // including cleanup when the same browser has just switched accounts.
  const {error}=await db.from("web_push_subscriptions").delete().eq("endpoint",endpoint).eq("user_id",ownerId);
  if(error)return NextResponse.json({error:"Subscription could not be removed."},{status:503,headers:staffHeaders});
  return NextResponse.json({ok:true},{headers:staffHeaders});
}

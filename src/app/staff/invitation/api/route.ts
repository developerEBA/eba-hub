import {createSessionClient,clearStaffSession} from "../../../../lib/staff-auth";
import {hashInvite,staffAdmin,staffHeaders,staffRPC,trustedOrigin} from "../../../../lib/staff-access/server";
import {screenNewPassword,compromisedPasswordMessage,passwordCheckUnavailableMessage} from "../../../../lib/password-safety";
const inviteCookie="eba-staff-invitation";
export async function POST(request:Request){
 if(!trustedOrigin(request))return Response.json({error:"Request origin denied."},{status:403,headers:staffHeaders});
 const client=await createSessionClient(inviteCookie);if(!client)return Response.json({error:"Acceptance unavailable."},{status:503,headers:staffHeaders});
 try{
  const raw=await request.text();if(raw.length>5000)throw Error("Invalid invitation");
  const data=JSON.parse(raw);
  if(!data||! /^[a-f0-9]{64}$/.test(data.invite??"")||typeof data.token_hash!=="string"||data.token_hash.length>2048||!["invite","magiclink"].includes(data.type))throw Error("Invalid invitation");
  const hash=hashInvite(data.invite),db=staffAdmin();
  if(!db)return Response.json({error:"Invitation service is unavailable. Try again or ask an Admin for help."},{status:503,headers:staffHeaders});
  const invitation=await db.from("staff_access_invites").select("status,expires_at").eq("token_hash",hash).maybeSingle();
  if(invitation.error)throw Error("Invitation status unavailable");
  if(!invitation.data)return Response.json({error:"This invitation link is invalid. Sign in if you already have access, or ask an Admin for a new invitation."},{status:404,headers:staffHeaders});
  if(invitation.data.status==="revoked")return Response.json({error:"This invitation was revoked. Sign in if you already have access, or ask an Admin for a new invitation."},{status:410,headers:staffHeaders});
  if(invitation.data.status==="accepted")return Response.json({error:"This invitation was already used. Sign in to your account."},{status:409,headers:staffHeaders});
  if(invitation.data.status!=="pending")return Response.json({error:"This invitation is no longer available. Sign in if you already have access, or ask an Admin for a new invitation."},{status:410,headers:staffHeaders});
  if(new Date(invitation.data.expires_at).getTime()<=Date.now())return Response.json({error:"This invitation has expired. Sign in if you already have access, or ask an Admin for a new invitation."},{status:410,headers:staffHeaders});
  const info=await staffRPC("inspect",null,{token_hash:hash});
  if(info.new_account&&(typeof data.password!=="string"||data.password.length<12||data.password.length>128||data.password!==data.passwordConfirmation))return Response.json({error:"Choose and confirm a password of 12–128 characters."},{status:400,headers:staffHeaders});
  // Reject a known breached new password before consuming the invitation OTP.
  if(info.new_account){
   const safety=await screenNewPassword(data.password);
   if(safety==="compromised")return Response.json({error:compromisedPasswordMessage},{status:400,headers:staffHeaders});
   if(safety==="unavailable")return Response.json({error:passwordCheckUnavailableMessage},{status:503,headers:staffHeaders});
  }
  const verified=await client.auth.verifyOtp({token_hash:data.token_hash,type:data.type});
  if(verified.error||!verified.data.user?.email_confirmed_at)throw Error("Ownership verification failed");

  const {data:identity,error}=await client.auth.getUser();
  if(error||!identity.user||identity.user.id!==verified.data.user.id)throw Error("Identity unavailable");
  await staffRPC("verify_identity",identity.user.id,{token_hash:hash});
  if(info.new_account){const changed=await client.auth.updateUser({password:data.password});if(changed.error)throw Error("Password could not be set")}
  const result=await staffRPC("accept",identity.user.id,{token_hash:hash});
  return Response.json({ok:result.ok,message:"Invitation accepted. Sign in to manage your profile. Dashboard access follows the active role and department assignment."},{headers:staffHeaders});
 }catch{return Response.json({error:"Invitation cannot be accepted. It may be expired, revoked, already used, or linked to a different verified identity. Ask an Admin for a new invitation."},{status:409,headers:staffHeaders})}
 finally{await clearStaffSession(client,inviteCookie)}
}

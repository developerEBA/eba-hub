import { calendarAuth, calendarHeaders } from "../../server";
import { lagosToISO, uuidPattern } from "../../model";

type EntryInput={requestId:string;title:string;start:string;end:string};
function validate(value:unknown):EntryInput {
  if(!value||typeof value!=="object")throw new Error("Enter a title and Lagos start and end times.");
  const row=value as Record<string,unknown>,title=typeof row.title==="string"?row.title.trim():"";
  if(typeof row.requestId!=="string"||!uuidPattern.test(row.requestId)||!title||title.length>160)throw new Error("Enter a title and valid entry ID.");
  const start=lagosToISO(row.start),end=lagosToISO(row.end);
  if(new Date(end)<=new Date(start)||new Date(end).valueOf()-new Date(start).valueOf()>86400000)throw new Error("Choose an end after the start, within 24 hours.");
  return {requestId:row.requestId,title,start,end};
}
async function eligible(){const auth=await calendarAuth();return auth&&["HOD","Employee"].includes(auth.role)?auth:null}
export async function GET(){const auth=await eligible();if(!auth)return Response.json({error:"Private entries are available to active verified HOD and Employee accounts."},{status:403,headers:calendarHeaders});
 const result=await auth.client.from("personal_calendar_entries").select("id,request_id,title,starts_at,ends_at,timezone").eq("owner_id",auth.user.id).order("starts_at").limit(250);
 return result.error?Response.json({error:["42P01","PGRST205"].includes(result.error.code??"")?"Private Calendar setup is pending. The new private-entry migration must be installed before this feature is available.":"Private Calendar entries could not be loaded."},{status:503,headers:calendarHeaders}):Response.json({entries:result.data??[]},{headers:calendarHeaders});}
export async function POST(request:Request){if(request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"Request origin rejected."},{status:403,headers:calendarHeaders});
 const auth=await eligible();if(!auth)return Response.json({error:"Private entries are available to active verified HOD and Employee accounts."},{status:403,headers:calendarHeaders});
 try{const body=await request.json() as Record<string,unknown>;
  if(body.action==="create"){
   if(!Array.isArray(body.entries)||body.entries.length<1||body.entries.length>20)throw new Error("Save between one and twenty entries at a time.");
   const rows=(body.entries as unknown[]).map(validate);const saved:string[]=[];
   for(const row of rows){const prior=await auth.client.from("personal_calendar_entries").select("id,title,starts_at,ends_at").eq("owner_id",auth.user.id).eq("request_id",row.requestId).maybeSingle();
    if(prior.error)throw new Error("Entry retry could not be checked.");
    if(prior.data){if(prior.data.title!==row.title||prior.data.starts_at!==row.start||prior.data.ends_at!==row.end)throw new Error("An entry ID already belongs to different details. Refresh and retry.");saved.push(prior.data.id);continue}
    const inserted=await auth.client.from("personal_calendar_entries").insert({owner_id:auth.user.id,request_id:row.requestId,title:row.title,starts_at:row.start,ends_at:row.end}).select("id").single();
    if(inserted.error){const retry=await auth.client.from("personal_calendar_entries").select("id,title,starts_at,ends_at").eq("owner_id",auth.user.id).eq("request_id",row.requestId).maybeSingle();
     if(retry.data&&retry.data.title===row.title&&retry.data.starts_at===row.start&&retry.data.ends_at===row.end){saved.push(retry.data.id);continue}
     console.error("[personal-calendar] insert failed",{actor:auth.user.id,requestId:row.requestId,code:inserted.error.code??"db_error"});if(["42P01","PGRST205"].includes(inserted.error.code??""))return Response.json({error:"Private Calendar setup is pending. The new private-entry migration must be installed before this feature is available."},{status:503,headers:calendarHeaders});throw new Error("Some entries could not be saved. Your existing entries are retained; retry the same form.");}
    saved.push(inserted.data.id);
   }
   return Response.json({ok:true,ids:saved},{headers:calendarHeaders});
  }
  if(body.action==="update"){
   if(typeof body.id!=="string"||!uuidPattern.test(body.id))throw new Error("Entry unavailable.");const row=validate(body);
   const updated=await auth.client.from("personal_calendar_entries").update({title:row.title,starts_at:row.start,ends_at:row.end,updated_at:new Date().toISOString()}).eq("id",body.id).eq("owner_id",auth.user.id).select("id").maybeSingle();
   if(updated.error||!updated.data)return Response.json({error:"This private entry is unavailable."},{status:404,headers:calendarHeaders});
   return Response.json({ok:true,id:updated.data.id},{headers:calendarHeaders});
  }
  if(body.action==="delete"){
   if(typeof body.id!=="string"||!uuidPattern.test(body.id))throw new Error("Entry unavailable.");const removed=await auth.client.from("personal_calendar_entries").delete().eq("id",body.id).eq("owner_id",auth.user.id).select("id").maybeSingle();
   if(removed.error||!removed.data)return Response.json({error:"This private entry is unavailable."},{status:404,headers:calendarHeaders});return Response.json({ok:true},{headers:calendarHeaders});
  }
  throw new Error("Choose a supported private Calendar action.");
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Private Calendar entry could not be saved."},{status:400,headers:calendarHeaders});}}

import { accountActor, accountHeaders, profileAdmin } from "../../../../lib/account-profile/server";
import { trustedOrigin } from "../../../../lib/staff-access/server";

export async function POST(request: Request) {
  if (!trustedOrigin(request)) return Response.json({error:"Request origin denied."},{status:403,headers:accountHeaders});
  const actor=await accountActor();
  if(!actor) return Response.json({error:"Active staff access required."},{status:401,headers:accountHeaders});
  const length=Number(request.headers.get("content-length")??0);
  if(length>256) return Response.json({error:"Invalid tour action."},{status:400,headers:accountHeaders});
  let action:unknown;
  try {
    if(!request.body)throw Error();
    const reader=request.body.getReader(), decoder=new TextDecoder();
    let raw="", bytes=0;
    try{
      for(;;){
        const {value,done}=await reader.read();if(done)break;
        bytes+=value.byteLength;
        if(bytes>256){await reader.cancel();throw Error();}
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();
    }finally{reader.releaseLock();}
    action=JSON.parse(raw)?.action;
  } catch { return Response.json({error:"Invalid tour action."},{status:400,headers:accountHeaders}); }
  if(action!=="claim"&&action!=="completed"&&action!=="skipped") return Response.json({error:"Invalid tour action."},{status:400,headers:accountHeaders});
  const db=profileAdmin();
  if(!db) return Response.json({error:"Tour settings unavailable."},{status:503,headers:accountHeaders});
  // The identity comes only from the verified session. A unique key claims
  // automatic onboarding exactly once, including concurrent devices.
  const table=db.from("dashboard_onboarding_tours");
  if(action==="claim"){
    const {error}=await table.insert({user_id:actor.user.id,state:"started"});
    if(error?.code==="23505") return Response.json({start:false},{headers:accountHeaders});
    if(!error) return Response.json({start:true},{headers:accountHeaders});
  } else {
    const {error}=await table.upsert({user_id:actor.user.id,state:action,finished_at:new Date().toISOString()},{onConflict:"user_id"});
    if(!error) return Response.json({saved:true},{headers:accountHeaders});
  }
  return Response.json({error:"Tour settings could not be saved. Please retry."},{status:503,headers:accountHeaders});
}

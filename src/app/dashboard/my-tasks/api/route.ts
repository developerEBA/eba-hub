import { requireEmployeeDashboardAccess } from "../../access";
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){
  if(request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"Request origin rejected."},{status:403,headers});
  try{const {client}=await requireEmployeeDashboardAccess();const body=await request.json();if(typeof body.itemId!=="string"||! /^[0-9a-f-]{36}$/i.test(body.itemId)||! ["not_started","in_progress","blocked","completed"].includes(body.status))return Response.json({error:"Choose a valid task status."},{status:400,headers});
    const {data,error}=await client.rpc("employee_department_plan_item_status",{p_item:body.itemId,p_status:body.status});if(error)return Response.json({error:/assigned|employee|task|status/i.test(error.message)?error.message:"Task update could not be saved. Retry shortly."},{status:403,headers});return Response.json(data,{headers});
  }catch{return Response.json({error:"Task update could not be saved. Retry shortly."},{status:503,headers});}
}

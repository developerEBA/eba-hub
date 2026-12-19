import {requireOverviewAccess} from "../../access";
import {isConversationId} from "../model";
export async function GET(request:Request){const {client}=await requireOverviewAccess();const room=new URL(request.url).searchParams.get("chat");const headers={"Cache-Control":"private, no-store"};if(!isConversationId(room))return new Response(null,{status:400,headers});const {data,error}=await client.rpc("connect_conversation_presence",{room});if(error)return new Response(null,{status:403,headers});return Response.json({active:(data??[]).map((r:{user_id:string})=>r.user_id)},{headers});}

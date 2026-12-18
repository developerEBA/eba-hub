import {isAttachmentName,isRequestId} from "../../../approvals/review";
import {requireEmployeeDashboardAccess} from "../../../access";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const {client}=await requireEmployeeDashboardAccess(),{id}=await params,url=new URL(request.url),name=url.searchParams.get("name")??"",headers={"Cache-Control":"private, no-store"},missing=()=>new Response(null,{status:404,headers});
 if(!isRequestId(id)||!isAttachmentName(name))return missing();
 const {data,error}=await client.from("approval_requests").select("attachment_names").eq("id",id).maybeSingle();if(error||!data?.attachment_names.includes(name))return missing();
 const {data:file,error:fileError}=await client.storage.from("approval-request-files").download(id+"/"+name);if(fileError||!file)return missing();
 const inline=url.searchParams.has("preview")&&["image/png","image/jpeg","image/webp","image/gif"].includes(file.type);
 return new Response(file,{headers:{...headers,"Content-Type":inline?file.type:"application/octet-stream","Content-Disposition":(inline?"inline":"attachment")+"; filename*=UTF-8''"+encodeURIComponent(name),"X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; sandbox"}});
}

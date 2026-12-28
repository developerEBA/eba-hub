import { createHash } from "node:crypto";
export type ApprovalSubmission = { title:string;request_type:string;department:string;message:string;external_url:string|null;start_date:string|null;end_date:string|null;attachment_names:string[]|null;assigned_reviewer_id?:string|null;routing_version?:number };
export async function fingerprintApprovalAttachments(files:{name:string;arrayBuffer():Promise<ArrayBuffer>}[]) {
 return Promise.all(files.map(async file=>{const extension=(file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0]??"").toLowerCase();const bytes=Buffer.from(await file.arrayBuffer());return `${createHash("sha256").update(bytes).digest("hex")}${extension}`}));
}
export function sameApprovalSubmission(saved:ApprovalSubmission,submitted:Omit<ApprovalSubmission,"attachment_names"> & {attachmentNames:string[]}) {
 const savedNames=[...(saved.attachment_names??[])].sort(),submittedNames=[...submitted.attachmentNames].sort();
 return (saved.routing_version??0)===(submitted.routing_version??0)&&(saved.assigned_reviewer_id??null)===(submitted.assigned_reviewer_id??null)&&saved.title===submitted.title&&saved.request_type===submitted.request_type&&saved.department===submitted.department
  &&saved.message===submitted.message&&saved.external_url===submitted.external_url&&saved.start_date===submitted.start_date
  &&saved.end_date===submitted.end_date&&savedNames.length===submittedNames.length&&savedNames.every((name,index)=>name===submittedNames[index]);
}

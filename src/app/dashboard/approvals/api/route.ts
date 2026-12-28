import "server-only";
import { createClient } from "@supabase/supabase-js";
import { validateApprovalAttachments } from "../attachment-validation";
import { requireHodDashboardAccess } from "../../access";
import { isRequestId } from "../review";
import { fingerprintApprovalAttachments, sameApprovalSubmission } from "../submission-idempotency";
import { persistApprovalSubmission, validApprovalDateRange } from "../submission-persistence";
import { readBoundedFormData } from "../../../../lib/upload-validation.mjs";

import { isDepartmentApprovalType } from "../department-approval-types";
const maxRequestBytes = 30 * 1024 * 1024 + 128 * 1024;

function privateAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Request unavailable." }, { status: 403, headers });
    const { client, user, role, departments } = await requireHodDashboardAccess();
    const parsed = await readBoundedFormData(request, maxRequestBytes);
    if (!parsed.ok) return Response.json({ error: parsed.reason === "too_large" ? "Attachments exceed the request upload limit." : "Choose valid request details and attachments." }, { status: parsed.reason === "too_large" ? 413 : 400, headers });
    const form = parsed.form;
    const requestId = String(form.get("requestId") ?? "");
    const title = typeof form.get("title") === "string" ? String(form.get("title")).trim() : "";
    const message = typeof form.get("message") === "string" ? String(form.get("message")).trim() : "";
    const type = String(form.get("requestType") ?? "");
    const department = String(form.get("department") ?? "");
    const external = String(form.get("externalUrl") ?? "").trim() || null;
    const start = String(form.get("startDate") ?? "") || null;
    const end = String(form.get("endDate") ?? "") || null;
    const assignedReviewer = String(form.get("assignedReviewerId") ?? "").trim();
    if (role !== "Admin" && role !== "HOD") return Response.json({ error: "Submission is not available for your role." }, { status: 403, headers });
    const files = form.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
    if (!isRequestId(requestId) || !assignedReviewer || !isRequestId(assignedReviewer) || !isDepartmentApprovalType(department, type) || (role === "HOD" && !departments.includes(department)) || title.length < 1 || title.length > 160 || message.length < 1 || message.length > 5000 || files.length > 5) {
      return Response.json({ error: "Check the request type, department, title, message and attachments." }, { status: 400, headers });
    }
    if (["leave", "sick", "absence"].includes(type) && !validApprovalDateRange(start, end)) return Response.json({ error: "Enter a valid start and end date." }, { status: 400, headers });
    if (files.reduce((sum, file) => sum + file.size, 0) > 30 * 1024 * 1024) return Response.json({ error: "Attach up to five files within the upload limit." }, { status: 400, headers });
    if (type === "leave" && files.length === 0) return Response.json({ error: "Attach the required leave document." }, { status: 400, headers });
    if (external) {
      try { const url = new URL(external); if (url.protocol !== "https:" || url.username || url.password) return Response.json({ error: "Use a valid HTTPS supporting link." }, { status: 400, headers }); }
      catch { return Response.json({ error: "Use a valid HTTPS supporting link." }, { status: 400, headers }); }
    }
    const validatedFiles = await validateApprovalAttachments(files);
    if (!validatedFiles) {
      return Response.json({ error: "An attachment has an unsupported or invalid format, or is larger than 10 MB." }, { status: 415, headers });
    }

    const expectedNames = await fingerprintApprovalAttachments(validatedFiles);
    const profile = await client.from("connect_profiles").select("display_name").eq("user_id", user.id).maybeSingle();
    if (profile.error || !profile.data?.display_name) return Response.json({ error: "Your verified Hub profile is not ready. Sign out and back in, then retry." }, { status: 503, headers });
    const admin = privateAdmin();
    if (!admin) return Response.json({ error: "Request submission is temporarily unavailable." }, { status: 503, headers });

    const prior = await client.from("approval_requests").select("id,title,request_type,department,message,external_url,start_date,end_date,attachment_names,assigned_reviewer_id,routing_version")
      .eq("id", requestId).eq("requester_id", user.id).maybeSingle();
    if (prior.error) return Response.json({ error: "Your request history could not be checked. Retry shortly." }, { status: 503, headers });
    const submission = { title, request_type: type, department, message, external_url: external, start_date: start, end_date: end, attachmentNames: expectedNames, assigned_reviewer_id: assignedReviewer, routing_version: 1 };
    if (prior.data) {
      return sameApprovalSubmission(prior.data, submission)
        ? Response.json({ ok: true, id: requestId, replayed: true }, { headers })
        : Response.json({ error: "This retry ID already belongs to a different request. Refresh the form before submitting a new request." }, { status: 409, headers });
    }

    const eligible = await client.rpc("approval_reviewers", { p_department: department });
    if (eligible.error) return Response.json({ error: "Eligible approvers could not be checked. Retry shortly." }, { status: 503, headers });
    if (!Array.isArray(eligible.data) || !eligible.data.some((person: { id: string }) => person.id === assignedReviewer)) return Response.json({ error: "Choose an eligible approver for this department." }, { status: 403, headers });
    const result = await persistApprovalSubmission({
      requestId, requesterId: user.id, files: validatedFiles, names: expectedNames, submission,
      row: { id: requestId, title, request_type: type, department, requester_id: user.id, requester_name: profile.data.display_name,
        message, external_url: external, start_date: start, end_date: end, attachment_names: expectedNames, assigned_reviewer_id: assignedReviewer },
      persistence: {
        upload: async (path, file) => { const { error } = await admin.storage.from("approval-request-files").upload(path, file, { contentType: file.type, upsert: false }); return { error: error ? { code: error.statusCode ?? "storage_error" } : null }; },
        remove: async paths => { const { error } = await admin.storage.from("approval-request-files").remove(paths); return { error: error ? { code: error.statusCode ?? "storage_error" } : null }; },
        insert: async row => { const { data, error } = await client.from("approval_requests").insert(row).select("id").single(); return { data, error: error ? { code: error.code ?? "db_error" } : null }; },
        find: async (id, requesterId) => { const { data, error } = await client.from("approval_requests").select("id,title,request_type,department,message,external_url,start_date,end_date,attachment_names,assigned_reviewer_id,routing_version").eq("id", id).eq("requester_id", requesterId).maybeSingle(); return { data, error: error ? { code: error.code ?? "db_error" } : null }; },
      },
    });
    if (result.ok === true) return Response.json({ ok: true, id: result.id, ...(result.replayed ? { replayed: true } : {}) }, { headers });
    console.error("[approval-submit] stage failed", { actor: user.id, requestId, stage: result.stage, code: result.code ?? "unknown", cleanupCode: result.cleanupCode });
    return Response.json({ error: result.stage === "replay_check" ? "The save result could not be confirmed. Retry with this form still open." : "Your request could not be saved. Your details and selected files are still in this form; retry safely." }, { status: 503, headers });
  } catch {
    return Response.json({ error: "Your request could not be submitted. Refresh your HOD access and retry." }, { status: 401, headers });
  }
}

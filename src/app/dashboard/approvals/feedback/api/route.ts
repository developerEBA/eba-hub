import "server-only";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { requireHodDashboardAccess } from "../../../access";
import { isRequestId } from "../../review";
import { feedbackBucket, feedbackMaxBytes, feedbackMaxFiles, isFeedbackAudio, isFeedbackVideo, recordingExplanation, type FeedbackAsset } from "../../reviewer-feedback-contract";
import { feedbackFingerprint, stageFeedbackAssets, validatedFeedbackFiles } from "../../reviewer-feedback-validation";
import { readBoundedFormData } from "../../../../../lib/upload-validation.mjs";

const headers = { "Cache-Control": "private, no-store" };
const reply = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const success = () => {
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/requests");
  return Response.json({ ok: true }, { headers });
};
const serviceClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
};

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply("Request unavailable.", 403);
  try {
    const { client, user, role, departments } = await requireHodDashboardAccess();
    const parsed = await readBoundedFormData(request, feedbackMaxBytes + 100_000);
    if (!parsed.ok) return reply(parsed.reason === "too_large" ? "Feedback exceeds the 3.5 MB total upload limit." : "Check the feedback and try again.", parsed.reason === "too_large" ? 413 : 400);
    const form = parsed.form;
    const id = form.get("id"), submission = form.get("submissionId"), decision = form.get("decision"), rawNote = form.get("note");
    const note = typeof rawNote === "string" ? rawNote.trim() : "";
    const entries = form.getAll("files");
    if (typeof id !== "string" || !isRequestId(id) || typeof submission !== "string" || !isRequestId(submission)
      || (decision !== "approved" && decision !== "rejected" && decision !== "changes_requested")
      || note.length > 2000
      || entries.length > feedbackMaxFiles || entries.some(item => !(item instanceof File))) {
      return reply("Check the decision and attachments.", 400);
    }
    const target = await client.from("approval_requests").select("id,status,assigned_reviewer_id,request_type,department").eq("id", id).maybeSingle();
    if (target.error) return reply("The request could not be checked. Try again.", 503);
    if (!target.data || (role === "HOD" && (target.data.assigned_reviewer_id !== user.id
      || !departments.includes(target.data.department) || !["leave", "sick", "absence"].includes(target.data.request_type)))) {
      return reply("This request is unavailable for your review.", 404);
    }
    const files = await validatedFeedbackFiles(entries as File[]);
    if (!files) return reply("Choose up to five supported files or recordings, within 3.5 MB total.", 415);
    const hasRecording = files.some(({ file }) => isFeedbackAudio(file.type) || isFeedbackVideo(file.type));
    if (decision === "changes_requested" && !note && !hasRecording) return reply("Explain the changes in writing or attach a voice or video recording.", 400);
    // The existing decision RPC/constraint requires a nonempty explanation.
    // Only a content-validated recording can supply this truthful reference.
    const normalizedNote = decision === "approved" ? "" : note || (decision === "changes_requested" && hasRecording ? recordingExplanation : "");
    const fingerprint = feedbackFingerprint(decision, normalizedNote, files);
    if (target.data.status !== "pending") {
      const prior = await client.from("approval_review_feedback").select("reviewer_id,submission_id,fingerprint").eq("request_id", id).maybeSingle();
      if (prior.error) return reply("The previous decision could not be confirmed. Refresh and try again.", 503);
      if (prior.data?.reviewer_id === user.id && prior.data.submission_id === submission && prior.data.fingerprint === fingerprint) return success();
      return reply("This request has already been decided. Refresh to see its status.", 409);
    }

    const admin = serviceClient();
    if (!admin) return reply("Review submission is temporarily unavailable.", 503);
    const bucket = admin.storage.from(feedbackBucket);
    const staged = stageFeedbackAssets(id, user.id, files);
    const attempted: string[] = [];
    const cleanup = async () => {
      if (!attempted.length) return;
      try {
        const { error } = await bucket.remove(attempted);
        if (error) console.error("[approval-feedback] staged cleanup failed", { requestId: id, code: error.statusCode });
      } catch { console.error("[approval-feedback] staged cleanup unavailable", { requestId: id }); }
    };
    for (const item of staged) {
      attempted.push(item.metadata.path);
      try {
        const { error } = await bucket.upload(item.metadata.path, item.file, { contentType: item.metadata.mime, upsert: false });
        if (error) throw error;
      } catch {
        // Only this invocation's random, uncommitted paths are removed.
        await cleanup();
        return reply("A feedback upload failed. Your draft is unchanged; try again.", 503);
      }
    }
    const call = async () => {
      try {
        return await client.rpc("decide_approval_with_feedback", {
          p_request: id, p_decision: decision, p_note: normalizedNote || null, p_submission: submission,
          p_fingerprint: fingerprint, p_files: staged.map(item => item.metadata),
        });
      } catch { return { data: null, error: { code: "transport_failure" } }; }
    };
    const saved = await call();
    if (!saved.error && saved.data === "saved") return success();
    if (!saved.error && saved.data === "replayed") { await cleanup(); return success(); }
    if (!saved.error && ["conflict", "decided", "unavailable"].includes(saved.data)) {
      await cleanup();
      return reply(saved.data === "unavailable" ? "The request or required supporting document is unavailable." : "This request has already been decided. Refresh to see its status.", 409);
    }
    // Database errors with known SQLSTATEs are confirmed rollbacks. Never
    // delete on a network timeout unless a committed record proves what won.
    if (saved.error && /^(22|23|42)[0-9A-Z]{3}$/.test(saved.error.code ?? "")) {
      await cleanup();
      return reply("The decision or feedback could not be saved. Check your access and try again.", 409);
    }
    const persisted = await admin.from("approval_review_feedback").select("reviewer_id,submission_id,fingerprint,files").eq("request_id", id).maybeSingle();
    if (!persisted.error && persisted.data) {
      const chosen = new Set((persisted.data.files as FeedbackAsset[]).map(file => file.path));
      if (!attempted.some(path => chosen.has(path))) await cleanup();
      if (persisted.data.reviewer_id === user.id && persisted.data.submission_id === submission && persisted.data.fingerprint === fingerprint) return success();
      return reply("This request has already been decided. Refresh to see its status.", 409);
    }
    console.error("[approval-feedback] decision result unconfirmed; staged objects retained", { requestId: id });
    return reply("The save result could not be confirmed. Keep this form open and retry safely.", 503);
  } catch {
    return reply("The decision could not be saved. Refresh your review access and try again.", 503);
  }
}

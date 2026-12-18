"use server";

import { revalidatePath } from "next/cache";
import { requireOverviewAccess } from "../access";

const path = "/dashboard/insights";
const date = /^\d{4}-\d{2}-\d{2}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const text = (form: FormData, key: string) => typeof form.get(key) === "string" ? String(form.get(key)).trim() : "";

export async function nominateDepartment(_state: string | null, form: FormData) {
  const { client } = await requireOverviewAccess();
  const quarter = text(form, "quarter_start"), department = text(form, "department"), evidence = text(form, "evidence_url");
  let safeEvidence = false;
  try { const url = new URL(evidence); safeEvidence = url.protocol === "https:" && !url.username && !url.password; } catch { safeEvidence = false; }
  if (!date.test(quarter) || !department || !safeEvidence || evidence.length > 2048) return "Complete the department and secure evidence link.";
  const { error } = await client.rpc("best_department_nominate", {
    p_quarter_start: quarter, p_department: department, p_deliverables: text(form, "deliverables"),
    p_task_completion: text(form, "task_completion"), p_deadlines: text(form, "deadlines"),
    p_quality: text(form, "quality"), p_quarterly_report: text(form, "quarterly_report"), p_evidence_url: evidence,
  });
  if (error) return "Nomination was not saved. Check the open quarter and your department access.";
  revalidatePath(path); revalidatePath("/dashboard");
  return "Department nomination saved.";
}

export async function reviewDepartment(_state: string | null, form: FormData) {
  const { client, role } = await requireOverviewAccess();
  if (role !== "CEO" && role !== "Admin") return "Management review access required.";
  const nomination = text(form, "nomination_id");
  if (!uuid.test(nomination)) return "Choose a valid nomination.";
  const score = (key: string) => Number(text(form, key));
  const scores = ["deliverables_score", "task_completion_score", "deadlines_score", "quality_score", "quarterly_report_score"].map(score);
  if (scores.some((value) => !Number.isInteger(value) || value < 1 || value > 5) || !text(form, "evidence_notes")) return "Score each criterion from 1 to 5 and record evidence notes.";
  const { data, error } = await client.rpc("best_department_review", {
    p_nomination_id: nomination, p_deliverables_score: scores[0], p_task_completion_score: scores[1],
    p_deadlines_score: scores[2], p_quality_score: scores[3], p_quarterly_report_score: scores[4],
    p_evidence_notes: text(form, "evidence_notes"),
  });
  if (error || data !== true) return "Review could not be saved. Check whether the quarter is closed or a result has been published.";
  revalidatePath(path);
  return "Independent evaluation saved.";
}

export async function selectDepartment(_state: string | null, form: FormData) {
  const { client, role } = await requireOverviewAccess();
  if (role !== "CEO" && role !== "Admin") return "Management selection access required.";
  const quarter = text(form, "quarter_start"), choice = text(form, "department");
  if (!date.test(quarter) || choice.length > 80) return "Choose a valid quarterly selection.";
  const { data, error } = await client.rpc("best_department_select", {
    p_quarter_start: quarter, p_department: choice || null, p_rationale: text(form, "rationale"),
  });
  if (error || data !== true) return "Selection was not saved. Complete both independent evaluations first.";
  revalidatePath(path);
  return "Independent selection saved.";
}

export async function publishDepartment(_state: string | null, form: FormData) {
  const { client, role } = await requireOverviewAccess();
  if (role !== "CEO" && role !== "Admin") return "Only CEO/Admin can approve the final result.";
  const quarter = text(form, "quarter_start"), choice = text(form, "department");
  if (!date.test(quarter) || choice.length > 80 || form.get("confirmed") !== "yes") return "Confirm the agreed result before publishing.";
  const { data, error } = await client.rpc("best_department_publish", {
    p_quarter_start: quarter, p_department: choice || null,
    p_public_reason: text(form, "public_reason"), p_confirm: true,
  });
  if (error || data !== true) return "The reviewers have not agreed on this result, or it was already published.";
  revalidatePath(path); revalidatePath("/dashboard");
  return "Quarterly result published.";
}

type ApprovalSubmission = { title: string; request_type: string; department: string; message: string; external_url: string | null; start_date: string | null; end_date: string | null; attachment_names: string[] | null; assigned_reviewer_id?: string | null; routing_version?: number };

function sameApprovalSubmission(saved: ApprovalSubmission, submitted: Omit<ApprovalSubmission, "attachment_names"> & { attachmentNames: string[] }) {
  const savedNames = [...(saved.attachment_names ?? [])].sort();
  const submittedNames = [...submitted.attachmentNames].sort();
  return (saved.routing_version ?? 0) === (submitted.routing_version ?? 0)
    && (saved.assigned_reviewer_id ?? null) === (submitted.assigned_reviewer_id ?? null)
    && saved.title === submitted.title && saved.request_type === submitted.request_type && saved.department === submitted.department
    && saved.message === submitted.message && saved.external_url === submitted.external_url && saved.start_date === submitted.start_date
    && saved.end_date === submitted.end_date && savedNames.length === submittedNames.length
    && savedNames.every((name, index) => name === submittedNames[index]);
}

export function validApprovalDateRange(start: string | null, end: string | null) {
  const valid = (value: string | null) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  return valid(start) && valid(end) && end! >= start!;
}

export type ApprovalInsertFields = {
  id: string;
  title: string;
  request_type: string;
  department: string;
  requester_id: string;
  requester_name: string;
  message: string;
  external_url: string | null;
  start_date: string | null;
  end_date: string | null;
  attachment_names: string[];
  assigned_reviewer_id?: string | null;
};

// status intentionally comes from the database default. Authenticated submitters
// have no INSERT column grant for status; the RLS policies still require pending.
export function approvalInsertPayload(fields: ApprovalInsertFields) {
  return { ...fields };
}

type SafeError = { code?: string } | null;
type Saved = ApprovalSubmission & { id: string };
type Persistence = {
  upload(path: string, file: File): Promise<{ error: SafeError }>;
  remove(paths: string[]): Promise<{ error: SafeError }>;
  insert(row: ApprovalInsertFields): Promise<{ data: { id: string } | null; error: SafeError }>;
  find(id: string, requesterId: string): Promise<{ data: Saved | null; error: SafeError }>;
};

export type PersistResult =
  | { ok: true; id: string; replayed: boolean }
  | { ok: false; stage: "upload" | "insert" | "replay_check"; code?: string; cleanupCode?: string };

export async function persistApprovalSubmission({
  requestId,
  requesterId,
  files,
  names,
  row,
  submission,
  persistence,
}: {
  requestId: string;
  requesterId: string;
  files: File[];
  names: string[];
  row: ApprovalInsertFields;
  submission: Omit<ApprovalSubmission, "attachment_names"> & { attachmentNames: string[] };
  persistence: Persistence;
}): Promise<PersistResult> {
  const uploaded: string[] = [];
  const seen = new Set<string>();
  const cleanup = async (saved?: Saved | null) => {
    const linked = new Set((saved?.attachment_names ?? []).map(name => `${requestId}/${name}`));
    const unused = uploaded.filter(path => !linked.has(path));
    if (!unused.length) return { error: null };
    try { return await persistence.remove(unused); }
    catch { return { error: { code: "cleanup_transport_error" } }; }
  };

  for (const [index, file] of files.entries()) {
    const name = names[index];
    if (!name) {
      const removed = await cleanup();
      return { ok: false, stage: "upload", code: "attachment_fingerprint", cleanupCode: removed.error?.code };
    }
    const path = `${requestId}/${name}`;
    if (seen.has(path)) continue;
    seen.add(path);
    let result: { error: SafeError };
    try { result = await persistence.upload(path, file); }
    catch { result = { error: { code: "upload_transport_error" } }; }
    if (result.error) {
      // Another invocation may have saved this same request while our upload
      // was in flight. Never remove an attachment referenced by the winner.
      let prior: { data: Saved | null; error: SafeError };
      try { prior = await persistence.find(requestId, requesterId); }
      catch { return { ok: false, stage: "replay_check", code: "replay_transport_error" }; }
      if (prior.error) return { ok: false, stage: "replay_check", code: prior.error.code };
      if (prior.data && sameApprovalSubmission(prior.data, submission)) {
        return { ok: true, id: prior.data.id, replayed: true };
      }
      if (!prior.data && (result.error.code === "upload_transport_error" || !result.error.code)) {
        return { ok: false, stage: "replay_check", code: result.error.code };
      }
      const removed = await cleanup(prior.data);
      return { ok: false, stage: "upload", code: result.error.code, cleanupCode: removed.error?.code };
    }
    uploaded.push(path);
  }

  let inserted: { data: { id: string } | null; error: SafeError };
  try { inserted = await persistence.insert(approvalInsertPayload(row)); }
  catch { inserted = { data: null, error: { code: "insert_transport_error" } }; }
  if (!inserted.error && inserted.data?.id === requestId) return { ok: true, id: requestId, replayed: false };

  // A network/commit ambiguity must not delete files that a committed row may
  // already reference. A same-payload row means this was a safe idempotent retry.
  let replay: { data: Saved | null; error: SafeError };
  try { replay = await persistence.find(requestId, requesterId); }
  catch { return { ok: false, stage: "replay_check", code: "replay_transport_error" }; }
  if (replay.error) return { ok: false, stage: "replay_check", code: replay.error.code };
  if (replay.data && sameApprovalSubmission(replay.data, submission)) {
    return { ok: true, id: replay.data.id, replayed: true };
  }
  if (!replay.data && (!inserted.error?.code || !/^(22|23|42)[0-9A-Z]{3}$/.test(inserted.error.code))) {
    return { ok: false, stage: "replay_check", code: inserted.error?.code };
  }
  const removed = await cleanup(replay.data);
  return { ok: false, stage: "insert", code: inserted.error?.code, cleanupCode: removed.error?.code };
}

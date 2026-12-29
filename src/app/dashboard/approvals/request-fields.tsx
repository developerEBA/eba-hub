"use client";

import { useEffect, useRef, useState } from "react";
import { CompactChoice } from "./compact-choice";
import { departmentApprovalOptions, generalApprovalTypes } from "./department-approval-types";

export type ApprovalDepartment = { id: string; label: string };
type Reviewer = { id: string; name: string; role: "HOD" | "Admin" | "CEO" };
type ReviewerState = "idle" | "loading" | "ready" | "failed";

export function ApprovalRequestFields({ departments, sender, busy }: {
  departments: ApprovalDepartment[];
  sender: "employee" | "hod" | "admin";
  busy: boolean;
}) {
  const [department, setDepartment] = useState("");
  const [type, setType] = useState("");
  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [reviewer, setReviewer] = useState("");
  const [reviewerState, setReviewerState] = useState<ReviewerState>("idle");
  const controller = useRef<AbortController | null>(null);
  const attempt = useRef(0);
  useEffect(() => () => { controller.current?.abort(); }, []);

  async function loadReviewers(nextDepartment: string) {
    controller.current?.abort();
    const seq = ++attempt.current;
    setReviewers([]);
    setReviewer("");
    if (!nextDepartment) { setReviewerState("idle"); return; }
    const signal = new AbortController();
    controller.current = signal;
    setReviewerState("loading");
    try {
      const response = await fetch(`/dashboard/requests/reviewers?department=${encodeURIComponent(nextDepartment)}`, { cache: "no-store", credentials: "same-origin", signal: signal.signal });
      if (!response.ok) throw Error("Could not load eligible approvers");
      const result = await response.json() as { reviewers: Reviewer[] };
      if (!Array.isArray(result.reviewers)) throw Error("Invalid reviewer list");
      if (seq !== attempt.current || signal.signal.aborted) return;
      const roles = sender === "admin" ? ["CEO"] : sender === "hod" ? ["Admin", "CEO"] : ["HOD", "Admin", "CEO"];
      const eligible = result.reviewers.filter(item => typeof item.id === "string" && typeof item.name === "string" && roles.includes(item.role));
      setReviewers(eligible);
      setReviewerState("ready");
      // Make a sole eligible CEO convenient for Admin, but keep the field
      // visible and explicit. All other senders choose their recipient.
      if (sender === "admin" && eligible.length === 1) setReviewer(eligible[0].id);
    } catch {
      if (seq === attempt.current && !signal.signal.aborted) setReviewerState("failed");
    }
  }
  function changeDepartment(next: string) {
    setDepartment(next);
    setType("");
    void loadReviewers(next);
  }
  const types = departmentApprovalOptions(department);
  const isDateRequest = Object.hasOwn(generalApprovalTypes, type);
  const approverRoles = sender === "admin" ? ["CEO"] : sender === "hod" ? ["Admin", "CEO"] : ["HOD", "Admin", "CEO"];

  return <fieldset disabled={busy} className="eba-approval-request-fields">
    <legend className="sr-only">Approval request details</legend>
    <div className="eba-approval-request-fields__choices">
      <CompactChoice name="department" label="Department" value={department} placeholder="Select department"
        groups={[{ options: departments.map(item => ({ value: item.id, label: item.label })) }]} onChange={changeDepartment} disabled={busy} />
      <CompactChoice name="requestType" label="Approval type" value={type} placeholder={department ? "Select approval type" : "Choose department first"}
        groups={[
          { label: departments.find(item => item.id === department)?.label ?? "Department", options: types.map(([value, label]) => ({ value, label })) },
          { label: "General staff requests", options: department ? Object.entries(generalApprovalTypes).map(([value, label]) => ({ value, label })) : [] },
        ]} onChange={setType} disabled={busy || !department} />
      <CompactChoice name="assignedReviewerId" label="Send to" value={reviewer}
        placeholder={reviewerState === "loading" ? "Loading approvers…" : !department ? "Choose department first" : "Choose approver"}
        groups={approverRoles.map(role => ({ label: role, options: reviewers.filter(item => item.role === role).map(person => ({ value: person.id, label: person.name, detail: person.role })) }))}
        onChange={setReviewer} disabled={busy || reviewerState !== "ready"} />
    </div>
    {reviewerState === "failed" && <div role="alert">Approvers could not be loaded. <button type="button" onClick={() => void loadReviewers(department)}>Retry</button></div>}
    {reviewerState === "ready" && reviewers.length === 0 && <p role="status">No eligible approver is available for this department. Contact Administration.</p>}
    <label>{type === "other" ? "What do you need approval for?" : "Title"}
      <input name="title" maxLength={160} required placeholder={type === "other" ? "Type what you need approved" : "Short request title"} />
    </label>
    <label>Details<textarea name="message" maxLength={5000} rows={3} required placeholder="Explain what you need approval for." /></label>
    {isDateRequest && <div className="eba-hod-request__dates">
      <label>Start date<input name="startDate" type="date" required /></label>
      <label>End date<input name="endDate" type="date" required /></label>
    </div>}
    <label className="eba-approval-request-fields__files">
      <span>Attach PDF or files <span className="eba-approval-request-fields__file-status">· {type === "leave" ? "Required" : "Optional"}</span></span>
      <input type="file" name="files" multiple required={type === "leave"}
        accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,image/png,image/jpeg,image/webp" />
      <small>PDF, Word, images or text · Up to 5 files. Only you and authorized reviewers can access attachments.</small>
    </label>
    <details className="eba-approval-request-fields__extras" onInvalid={event => { event.currentTarget.open = true; }}>
      <summary>Add supporting link (optional)</summary>
      <div>
        <label>Supporting HTTPS link<input name="externalUrl" type="url" inputMode="url" placeholder="https://…" /></label>
      </div>
    </details>
  </fieldset>;
}

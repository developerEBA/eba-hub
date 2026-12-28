"use client";

import { useEffect, useRef, useState } from "react";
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
    <label>Department
      <select name="department" required value={department} onChange={event => changeDepartment(event.target.value)}>
        <option value="" disabled>Select a department</option>
        {departments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <label>Approval type
      <select name="requestType" value={type} required onChange={event => setType(event.target.value)}>
        <option value="" disabled>{department ? "Select approval type" : "Choose a department first"}</option>
        {types.length > 0 && <optgroup label={departments.find(item => item.id === department)?.label ?? "Department"}>
          {types.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </optgroup>}
        {department && <optgroup label="General staff requests">
          {Object.entries(generalApprovalTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </optgroup>}
      </select>
    </label>
    <label>Send to
      <select name="assignedReviewerId" value={reviewer} required onChange={event => setReviewer(event.target.value)}>
        <option value="" disabled>{reviewerState === "loading" ? "Loading approvers…" : !department ? "Choose a department first" : "Choose who should approve"}</option>
        {approverRoles.map(role => {
          const people = reviewers.filter(item => item.role === role);
          return people.length > 0 ? <optgroup key={role} label={role}>
            {people.map(person => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}
          </optgroup> : null;
        })}
      </select>
    </label>
    {reviewerState === "failed" && <div role="alert">Approvers could not be loaded. <button type="button" onClick={() => void loadReviewers(department)}>Retry</button></div>}
    {reviewerState === "ready" && reviewers.length === 0 && <p role="status">No eligible approver is available for this department. Contact Administration.</p>}
    <label>{type === "other" ? "What do you need approval for?" : "Title"}
      <input name="title" maxLength={160} required placeholder={type === "other" ? "Type what you need approved" : "Short request title"} />
    </label>
    <label>Details<textarea name="message" maxLength={5000} rows={5} required placeholder="Explain what you need approval for." /></label>
    <label>Supporting HTTPS link (optional)<input name="externalUrl" type="url" inputMode="url" placeholder="https://…" /></label>
    {isDateRequest && <div className="eba-hod-request__dates">
      <label>Start date<input name="startDate" type="date" required /></label>
      <label>End date<input name="endDate" type="date" required /></label>
    </div>}
    {type === "leave" && <p>Leave requests require a supporting document. Only you and authorized reviewers can access it.</p>}
    <label>Supporting files {type === "leave" && <span> · Required</span>}
      <input type="file" name="files" multiple required={type === "leave"} accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
    </label>
  </fieldset>;
}

"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { nominateDepartment, publishDepartment, reviewDepartment, selectDepartment } from "./best-department-actions";

type Result = { quarter_start: string; department: string | null; outcome: string; result_label: string; public_reason: string; published_at: string };
type Nomination = { id: string; quarter_start: string; department: string; nominated_by: string; deliverables: string; task_completion: string; deadlines: string; quality: string; quarterly_report: string; evidence_url: string; submitted_at: string };
type Review = { nomination_id: string; reviewer_id: string; reviewer_role: "ceo" | "admin"; deliverables_score: number; task_completion_score: number; deadlines_score: number; quality_score: number; quarterly_report_score: number; evidence_notes: string; reviewed_at: string };
type Selection = { quarter_start: string; reviewer_id: string; reviewer_role: "ceo" | "admin"; department: string | null; rationale: string; selected_at: string };
type VoteStatus = { ceo_eligible: number; admin_eligible: number; ceo_submitted: number; admin_submitted: number; ceo_department: string | null; admin_department: string | null; ceo_has_majority: boolean; admin_has_majority: boolean; agreed: boolean };
export type DepartmentAwardData = { quarter: string; quarters: string[]; departments: { id: string; label: string }[]; results: Result[]; nominations: Nomination[]; reviews: Review[]; selections: Selection[]; statuses: Record<string, VoteStatus | null>; resultsUnavailable: boolean; error: boolean };
type Role = "CEO" | "Admin" | "HOD" | "Employee";

const criteria = [
  ["Documented deliverables", "25%"], ["Task completion", "25%"], ["Deadline performance", "20%"], ["Quality of work", "20%"], ["Quarterly performance report", "10%"],
] as const;
const quarterLabel = (value: string) => `Q${Math.floor((Number(value.slice(5, 7)) - 1) / 3) + 1} ${value.slice(0, 4)}`;

function NominationForm({ quarter, departments }: { quarter: string; departments: DepartmentAwardData["departments"] }) {
  const [message, action, pending] = useActionState(nominateDepartment, null);
  return <details className="best-department__form">
    <summary>Nominate a department</summary>
    {!departments.length ? <p>Your current department assignment is unavailable.</p> : <form action={action}>
      <input type="hidden" name="quarter_start" value={quarter} />
      <label>Department<select name="department" required defaultValue=""><option value="" disabled>Choose a department</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <label>Documented deliverables<textarea name="deliverables" maxLength={2000} required /></label>
      <label>Task completion<textarea name="task_completion" maxLength={2000} required /></label>
      <label>Deadlines met or missed<textarea name="deadlines" maxLength={2000} required /></label>
      <label>Quality of work<textarea name="quality" maxLength={2000} required /></label>
      <label>Quarterly performance report<textarea name="quarterly_report" maxLength={2000} required /></label>
      <label>Supporting evidence link<input name="evidence_url" type="url" inputMode="url" placeholder="https://…" required /></label>
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Submit nomination"}</button>
      {message && <p role={message.includes("saved") ? "status" : "alert"}>{message}</p>}
    </form>}
  </details>;
}

function ReviewForm({ nomination, own }: { nomination: Nomination; own?: Review }) {
  const [message, action, pending] = useActionState(reviewDepartment, null);
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);
  const scores = [
    ["deliverables_score", "Deliverables"], ["task_completion_score", "Task completion"],
    ["deadlines_score", "Deadlines"], ["quality_score", "Quality"], ["quarterly_report_score", "Performance report"],
  ];
  return <>
    <button type="button" onClick={() => setOpen(true)}>{own ? "Update evaluation" : "Review and score"}</button>
    {open && <dialog className="recognition-review-dialog" ref={dialogRef} aria-labelledby={`department-review-${nomination.id}`} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <header><div><p className="recognition-kicker">Private management review</p><h2 id={`department-review-${nomination.id}`}>{own ? "Update evaluation" : "Review department evidence"}</h2></div><button type="button" aria-label="Close review" onClick={(event) => event.currentTarget.closest("dialog")?.close()}>×</button></header>
      <form action={action}>
        <input type="hidden" name="nomination_id" value={nomination.id} />
        {scores.map(([key, label]) => <label key={key}>{label} · 1–5<select name={key} required defaultValue={String(own?.[key as keyof Review] ?? "")}><option value="" disabled>Score</option>{[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score}</option>)}</select></label>)}
        <label>Evidence review notes<textarea name="evidence_notes" maxLength={2000} required defaultValue={own?.evidence_notes ?? ""} /></label>
        <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save evaluation"}</button>
        {message && <p role={message.includes("saved") ? "status" : "alert"}>{message}</p>}
      </form>
    </dialog>}
  </>;
}

function SelectionForm({ quarter, nominations, own }: { quarter: string; nominations: Nomination[]; own?: Selection }) {
  const [message, action, pending] = useActionState(selectDepartment, null);
  const departments = [...new Set(nominations.map((item) => item.department))];
  return <form className="best-department__selection" action={action}>
    <input type="hidden" name="quarter_start" value={quarter} />
    <label>Your independent department selection<select name="department" defaultValue={own?.department ?? ""}>
      <option value="">No award</option>{departments.map((department) => <option key={department} value={department}>{department}</option>)}
    </select></label>
    <label>Selection rationale<textarea name="rationale" maxLength={2000} required defaultValue={own?.rationale ?? ""} /></label>
    <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save independent selection"}</button>
    {message && <p role={message.includes("saved") ? "status" : "alert"}>{message}</p>}
  </form>;
}

function PublishForm({ quarter, department, label }: { quarter: string; department: string | null; label: string }) {
  const [message, action, pending] = useActionState(publishDepartment, null);
  return <form className="best-department__publish" action={action}>
    <input type="hidden" name="quarter_start" value={quarter} />
    <input type="hidden" name="department" value={department ?? ""} />
    <p>CEO and Admin reviewer majorities agree: <strong>{label}</strong></p>
    <label>Published result note<textarea name="public_reason" maxLength={500} required /></label>
    <label><input type="checkbox" name="confirmed" value="yes" required /> Approve and publish this quarterly result</label>
    <button type="submit" disabled={pending}>{pending ? "Publishing…" : "Publish result"}</button>
    {message && <p role={message.includes("published") ? "status" : "alert"}>{message}</p>}
  </form>;
}

export function BestDepartmentWorkflow({ role, userId, data }: { role: Role; userId: string; data: DepartmentAwardData }) {
  const management = role === "CEO" || role === "Admin";
  const [quarter, setQuarter] = useState(data.quarter);
  const currentQuarter = quarter === data.quarter;
  const closed = quarter < data.quarter;
  const nominations = data.nominations.filter((item) => item.quarter_start === quarter);
  const reviews = data.reviews.filter((item) => nominations.some((nomination) => nomination.id === item.nomination_id));
  const selections = data.selections.filter((item) => item.quarter_start === quarter);
  const ownSelection = selections.find((item) => item.reviewer_id === userId);
  const published = data.results.find((item) => item.quarter_start === quarter);
  const status = data.statuses[quarter];
  const agreedLabel = status?.ceo_department ?? "No award";
  return <section className="best-department" aria-labelledby="best-department-title">
    <header><div><p className="recognition-kicker">QUARTERLY AWARD</p><h2 id="best-department-title">Best Department</h2><p>{quarterLabel(data.quarter)} · Africa/Lagos</p></div></header>
    <details className="best-department__criteria"><summary>Draft scoring proposal · pending EBA approval</summary>
      <p>These weights are a proposal only. They are not active policy and do not calculate or select a winner.</p>
      <ul>{criteria.map(([label, weight]) => <li key={label}>{label} · {weight}</li>)}</ul>
    </details>
    {data.error && <p role="status">Some recognition data is unavailable. Refresh to retry.</p>}
    {!management && currentQuarter && <NominationForm quarter={data.quarter} departments={data.departments} />}
    <div className="best-department__period-filter" aria-label="Quarterly award period">
      <button type="button" className="recognition-period-arrow" aria-label="Previous quarter" disabled={data.quarters.indexOf(quarter) >= data.quarters.length - 1} onClick={() => setQuarter(data.quarters[Math.min(data.quarters.length - 1,data.quarters.indexOf(quarter)+1)])}>‹</button>
      <label className="best-department__period-select"><span className="sr-only">Choose quarter</span><select aria-label="Choose quarter" value={quarter} onChange={(event) => setQuarter(event.target.value)}>{data.quarters.map((value) => <option key={value} value={value}>{quarterLabel(value)}</option>)}</select></label>
      <button type="button" className="recognition-period-arrow" aria-label="Next quarter" disabled={data.quarters.indexOf(quarter) <= 0} onClick={() => setQuarter(data.quarters[Math.max(0,data.quarters.indexOf(quarter)-1)])}>›</button>
      {!currentQuarter && <button type="button" className="recognition-current-period" onClick={() => setQuarter(data.quarter)}>Current quarter</button>}
    </div>
    <section className="best-department__spotlight" aria-label={`Published Best Department result for ${quarterLabel(quarter)}`}>
      <p className="recognition-kicker">Quarterly award · {quarterLabel(quarter)}</p>
      {data.resultsUnavailable ? <><h3>Published result unavailable</h3><p>Quarterly award details could not be loaded.</p></>
        : published ? <><h3>{published.outcome === "no_award" ? "No award published" : published.result_label}</h3><p>{published.public_reason}</p></>
        : <><h3>No department winner published yet</h3><p>The quarterly winner will appear after the result is approved and published.</p></>}
    </section>
    {management && closed && !published && <>
      <h3>Evidence review · {quarterLabel(quarter)}</h3>
      {!nominations.length ? <p>No department nominations were submitted for this quarter.</p> : <ul className="best-department__nominations">{nominations.map((nomination) => {
        const nominationReviews = reviews.filter((item) => item.nomination_id === nomination.id);
        const own = nominationReviews.find((item) => item.reviewer_id === userId);
        const reviewedRoles = new Set(nominationReviews.map((item) => item.reviewer_role));
        return <li key={nomination.id}>
          <h4>{nomination.department}</h4>
          <dl><div><dt>Documented deliverables</dt><dd>{nomination.deliverables}</dd></div><div><dt>Task completion</dt><dd>{nomination.task_completion}</dd></div>
            <div><dt>Deadlines</dt><dd>{nomination.deadlines}</dd></div><div><dt>Quality</dt><dd>{nomination.quality}</dd></div>
            <div><dt>Quarterly report</dt><dd>{nomination.quarterly_report}</dd></div></dl>
          <a href={nomination.evidence_url} target="_blank" rel="noopener noreferrer">Open supporting evidence</a>
          <p>{reviewedRoles.has("ceo") ? "CEO" : "No CEO"} and {reviewedRoles.has("admin") ? "Admin" : "no Admin"} evidence reviews recorded.</p>
          <ReviewForm nomination={nomination} own={own} />
        </li>;
      })}</ul>}
      {nominations.every((item) => { const roles = new Set(reviews.filter((review) => review.nomination_id === item.id).map((review) => review.reviewer_role)); return roles.has("ceo") && roles.has("admin"); }) && <>
        <h3>Independent result selection</h3>
        <p>All eligible active CEOs and Admins may vote. A strict majority in each role must select the same department; ties do not publish a result.</p>
        {status && <p>CEO selections: {status.ceo_submitted} of {status.ceo_eligible}. Admin selections: {status.admin_submitted} of {status.admin_eligible}.</p>}
        {status?.ceo_has_majority && status.admin_has_majority && !status.agreed && <p role="status">The CEO and Admin majorities selected different outcomes. No result can be published until they agree.</p>}
        {status && (!status.ceo_has_majority || !status.admin_has_majority) && <p role="status">Each role needs a strict majority before a result can be published.</p>}
        <SelectionForm quarter={quarter} nominations={nominations} own={ownSelection} />
        {status?.agreed && <PublishForm quarter={quarter} department={status.ceo_department} label={agreedLabel} />}
      </>}
    </>}
    {!management && <p>Employees and HODs can nominate an assigned department. Evidence and unpublished evaluations are restricted to CEO/Admin.</p>}
    <section className="best-department__results" aria-label="Published quarterly results">
      <h3>Published results and previous winners</h3>
      {!data.results.length ? <p>No quarterly result published yet.</p> : <ul>{data.results.map((result) => <li key={result.quarter_start}>
        <strong>{quarterLabel(result.quarter_start)} · {result.result_label}</strong><p>{result.public_reason}</p>
      </li>)}</ul>}
    </section>
    <p className="best-department__period-label">Viewing {quarterLabel(quarter)}</p>
  </section>;
}

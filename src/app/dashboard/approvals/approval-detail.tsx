import Image from "next/image";
import Link from "next/link";
import { approvalStatuses, approvalTypes, isAttachmentName, validatedExternalUrl } from "./review";
import { ReviewActions } from "./review-actions";
import { isFeedbackAudio, isFeedbackVideo, type FeedbackAsset } from "./reviewer-feedback-contract";
import styles from "./reviewer-feedback.module.css";

type RequestType = keyof typeof approvalTypes;
export type RequestSummary = {
  id: string;
  title: string;
  request_type: RequestType;
  department: string;
  requester_name: string;
  requester_id?: string;
  assigned_reviewer_id?: string | null;
  assigned_reviewer_name?: string | null;
  assigned_reviewer_role?: string | null;
  routing_version?: number;
  submitted_at: string;
  status: string;
};
export type RequestDetail = RequestSummary & {
  message: string;
  external_url: string | null;
  start_date: string | null;
  end_date: string | null;
  attachment_names: string[];
  department_plans: {
    title: string;
    department: string;
    period_kind: string;
    period_start: string;
  } | null;
  reviewer_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  approval_review_feedback?: { files: FeedbackAsset[] } | null;
};

export function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  }).format(new Date(value));
}

function fileUrl(id: string, name: string, preview = false, attachmentBase = "/dashboard/approvals/attachments") {
  return attachmentBase + "/" + id + "?name=" + encodeURIComponent(name) + (preview ? "&preview=1" : "");
}

export function ApprovalDetail({ request, canDecide = true, attachmentBase = "/dashboard/approvals/attachments" }: { request: RequestDetail; canDecide?: boolean; attachmentBase?: string }) {
  const externalUrl = validatedExternalUrl(request.external_url);
  const files = request.attachment_names.filter(isAttachmentName);
  const preview = (request.request_type === "graphics" || request.request_type.startsWith("graphics_"))
    ? files.find((name) => /\.(png|jpe?g|webp|gif)$/i.test(name)) : undefined;
  const status = approvalStatuses[request.status] ?? request.status.replaceAll("_", " ");
  const statusKind = request.status === "approved" ? "approved"
    : request.status === "rejected" ? "declined"
      : request.status === "changes_requested" ? "changes-requested" : "pending";

  const feedback = request.approval_review_feedback?.files ?? [];
  const feedbackUrl = (asset: FeedbackAsset, play = false) => "/dashboard/approvals/feedback/" + request.id + "?file=" + encodeURIComponent(asset.id) + (play ? "&play=1" : "");

  return (
    <>
      <header className="eba-approvals__detail-masthead">
        <div className="eba-approvals__detail-heading">
          <div className="eba-approvals__detail-title">
            <p className="eba-approvals__eyebrow">{approvalTypes[request.request_type] ?? "Request"}</p>
            <h2>{request.title}</h2>
            <p className="eba-approvals__detail-department">{request.department}</p>
          </div>
          <section className="eba-approvals__status-panel" data-status-kind={statusKind} role="status" aria-label={`Approval status: ${status}`}>
            <span className="eba-approvals__status-icon" aria-hidden="true">
              {statusKind === "approved" ? <svg viewBox="0 0 24 24" fill="none"><path d="m5 12 4.5 4.5L19 7"/></svg>
                : statusKind === "declined" ? <svg viewBox="0 0 24 24" fill="none"><path d="m7 7 10 10M17 7 7 17"/></svg>
                  : statusKind === "changes-requested" ? <svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6a7.5 7.5 0 1 1 17-3.5Z"/><path d="M8 11h8"/></svg>
                    : <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>}
            </span>
            <span className="eba-approvals__status-copy"><span>Status</span><strong>{status}</strong></span>
            {request.decision_note && <p className="eba-approvals__decision-note">{request.decision_note}</p>}
          </section>
        </div>
        <dl className="eba-approvals__metadata-grid">
          <div><dt>Submitted by</dt><dd>{request.requester_name}</dd></div>
          <div><dt>Submitted</dt><dd><time dateTime={request.submitted_at}>{formatTimestamp(request.submitted_at)} WAT</time></dd></div>
          {request.assigned_reviewer_name && <div><dt>Sent to</dt><dd>{request.assigned_reviewer_name}{request.assigned_reviewer_role ? " · " + (({ ceo: "CEO", admin: "Admin", hod: "HOD" } as Record<string,string>)[request.assigned_reviewer_role] ?? request.assigned_reviewer_role) : ""}</dd></div>}
          {request.start_date && request.end_date && <div><dt>Dates</dt><dd><time dateTime={request.start_date}>{request.start_date}</time><span aria-hidden="true"> – </span><time dateTime={request.end_date}>{request.end_date}</time></dd></div>}
          {request.decided_at && <div><dt>Reviewed</dt><dd>{request.reviewer_email ? `${request.reviewer_email} · ` : ""}<time dateTime={request.decided_at}>{formatTimestamp(request.decided_at)} WAT</time></dd></div>}
        </dl>
      </header>
      {request.message.trim() && <section className="eba-approvals__message">
        <h3>{request.request_type === "marketing" || request.request_type === "marketing_campaign" ? "Campaign brief" : request.request_type === "sick" || request.request_type === "absence" ? "Employee message" : "Submission notes"}</h3>
        <p>{request.message}</p>
      </section>}
      {externalUrl && (
        <a className="eba-approvals__external" href={externalUrl} target="_blank" rel="noopener noreferrer">
          {request.request_type === "website" ? "Open website ↗" : "Open supporting link ↗"}
        </a>
      )}
      {request.request_type === "website" && !externalUrl && <p className="eba-approvals__validation" role="status">No valid HTTPS website link was supplied.</p>}
      {request.department_plans && <p className="eba-approvals__related">Department plan: <Link href={{ pathname: "/dashboard/projects", query: {
        department: request.department_plans.department, period: request.department_plans.period_kind, date: request.department_plans.period_start,
      } }}>{request.department_plans.title}</Link></p>}
      {preview && (
        <Image className="eba-approvals__preview" src={fileUrl(request.id, preview, true, attachmentBase)}
          alt="Submitted design preview" width={900} height={360} unoptimized />
      )}
      {files.length > 0 && (
        <ul className="eba-approvals__files" aria-label="Private attachments">
          {files.map((name) => (
            <li key={name}><span>{name}</span><a href={fileUrl(request.id, name, false, attachmentBase)}>Download</a></li>
          ))}
        </ul>
      )}
      {feedback.length > 0 && (
        <section className={styles.saved} aria-label="Reviewer feedback">
          <h3>Reviewer feedback</h3>
          <ul className={styles.assets}>
            {feedback.map(asset => (
              <li key={asset.id}>
                <span>{asset.name}</span>
                {isFeedbackVideo(asset.mime) && <video className={styles.audio} src={feedbackUrl(asset, true)} controls preload="metadata" aria-label={`Play ${asset.name}`} />}
                {isFeedbackAudio(asset.mime) && <audio className={styles.audio} src={feedbackUrl(asset, true)} controls preload="metadata" aria-label={`Play ${asset.name}`} />}
                <a href={feedbackUrl(asset)} aria-label={`Download ${asset.name}`}>Download</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {canDecide && request.status === "pending" && <ReviewActions key={request.id} id={request.id} canDecide />}
    </>
  );
}

import { Suspense } from "react";
import Link from "next/link";
import DashboardLoading from "../loading";
import { requireEmployeeDashboardAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import { approvalStatuses, approvalTypes, isRequestId } from "../approvals/review";
import { ApprovalDetail, formatTimestamp, type RequestDetail, type RequestSummary } from "../approvals/approval-detail";
import { RequestSubmitDialog } from "../approvals/request-submit-dialog";
import { departmentNames } from "../connect/model";

const route = "/dashboard/requests";
const listSize = 25;
const statuses = [["all", "All", null], ["pending", "Pending", "pending"], ["approved", "Approved", "approved"], ["rejected", "Rejected", "rejected"], ["changes_requested", "Changes requested", "changes_requested"]] as const;
type Tab = (typeof statuses)[number][0];
type Query = Record<string, string | string[] | undefined>;
const value = (v: string | string[] | undefined) => typeof v === "string" ? v : "";
const cleanSearch = (v: string) => v.trim().slice(0, 100).replace(/[\\%_]/g, "");
function tabsHref(tab: Tab, q: string, type: string) { return { pathname: route, query: { tab, ...(q ? { q } : {}), ...(type ? { type } : {}) } }; }

export default function EmployeeRequests({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<DashboardLoading />}><Content searchParams={searchParams} /></Suspense>;
}

async function Content({ searchParams }: { searchParams: Promise<Query> }) {
  const { client, user, role } = await requireEmployeeDashboardAccess();
  const params = await searchParams;
  const tab = statuses.some(([key]) => key === value(params.tab)) ? value(params.tab) as Tab : "all";
  const type = Object.hasOwn(approvalTypes, value(params.type)) ? value(params.type) : "";
  const q = cleanSearch(value(params.q));
  const selected = isRequestId(value(params.request)) ? value(params.request) : null;
  const page = /^[1-9][0-9]{0,5}$/.test(value(params.page)) ? Number(value(params.page)) : 1;
  const offset = (page - 1) * listSize;
  let list = client.from("approval_requests").select("id,title,request_type,department,requester_id,requester_name,submitted_at,status,assigned_reviewer_id,assigned_reviewer_role,assigned_reviewer_name,routing_version", { count: "exact" })
    .eq("requester_id", user.id).order("submitted_at", { ascending: false }).order("id").range(offset, offset + listSize - 1);
  if (tab !== "all") list = list.eq("status", tab);
  if (type) list = list.eq("request_type", type);
  if (q) list = list.ilike("title", `%${q}%`);
  const counts = statuses.map(async ([key, , status]) => {
    let query = client.from("approval_requests").select("id", { count: "exact", head: true }).eq("requester_id", user.id);
    if (status) query = query.eq("status", status);
    const result = await query;
    return [key, result.error ? null : result.count ?? 0] as const;
  });
  const selectedQuery = selected ? client.from("approval_requests").select("id,title,request_type,department,requester_id,requester_name,submitted_at,status,assigned_reviewer_id,assigned_reviewer_role,assigned_reviewer_name,routing_version,message,external_url,start_date,end_date,attachment_names,reviewer_email,decided_at,decision_note,approval_review_feedback(files),department_plans(title,department,period_kind,period_start)")
    .eq("id", selected).eq("requester_id", user.id).maybeSingle<RequestDetail>() : null;
  const assignmentsQuery = client.from("staff_department_assignments").select("department").eq("user_id", user.id).order("department");
  const [result, countRows, detail, assignments] = await Promise.all([list.overrideTypes<RequestSummary[], { merge: false }>(), Promise.all(counts), selectedQuery, assignmentsQuery]);
  const totals = Object.fromEntries(countRows) as Record<Tab, number | null>;
  const departments = (assignments.data ?? []).map((r) => r.department).filter((id): id is string => Object.hasOwn(departmentNames, id)).map((id) => ({ id, label: departmentNames[id] }));
  const href = (id: string) => ({ pathname: route, query: { tab, ...(q ? { q } : {}), ...(type ? { type } : {}), page, request: id } });
  const pageHref = (n: number) => ({ pathname: route, query: { tab, ...(q ? { q } : {}), ...(type ? { type } : {}), page: n } });
  return <DashboardShell role={role} section="approvals">
    <section className="eba-approvals" aria-labelledby="approvals-title">
      <header className="eba-approvals__heading"><div><p className="eba-approvals__eyebrow">Your submissions</p><h1 id="approvals-title">Approvals</h1></div>
        <RequestSubmitDialog label="New request" mode="employee" departments={departments} />
      </header>
      <nav aria-label="Request status" className="eba-approvals__tabs">{statuses.map(([key, label]) => <Link key={key} href={tabsHref(key, q, type)} aria-current={tab === key ? "page" : undefined}>{label}<span className="eba-approvals__tab-count">{totals[key] ?? "—"}</span></Link>)}</nav>
      <form action={route} className="eba-approvals__filter"><input type="hidden" name="tab" value={tab} /><label htmlFor="approval-search-employee">Search title</label><input id="approval-search-employee" name="q" type="search" maxLength={100} defaultValue={q} placeholder="Find a request" />
        <label className="sr-only" htmlFor="approval-type-employee">Request type</label><select id="approval-type-employee" name="type" defaultValue={type}><option value="">All request types</option>{Object.entries(approvalTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="submit">Apply filters</button>
      </form>
      <section className="eba-approvals__list" aria-label="Your requests">{result.error ? <p role="alert">Requests could not be loaded. Refresh to retry.</p> : !result.data?.length ? <p role="status">{totals.all === 0 ? "You have not submitted a request yet." : totals.all === null ? "Request totals are unavailable." : "No requests match these filters."}</p> : <ul>{result.data.map((item) => <li key={item.id}><Link href={href(item.id)} aria-current={item.id === selected ? "page" : undefined} prefetch={false}>
        <span className="eba-approvals__row-title"><strong>{item.title}</strong><span className="eba-approvals__badge" data-status={item.status}>{approvalStatuses[item.status] ?? item.status.replaceAll("_", " ")}</span></span>
        <span>{approvalTypes[item.request_type] ?? "Request"} · {departmentNames[item.department] ?? item.department}</span><span>{formatTimestamp(item.submitted_at)}</span>{item.assigned_reviewer_name && <span>Sent to {item.assigned_reviewer_name}</span>}
      </Link></li>)}</ul>}</section>
      {(page > 1 || (result.count ?? 0) > offset + listSize) && <nav className="eba-approvals__pages" aria-label="Request pages">{page > 1 && <Link href={pageHref(page - 1)}>Previous</Link>}{(result.count ?? 0) > offset + listSize && <Link href={pageHref(page + 1)}>Next</Link>}</nav>}
      {selected && <section className="eba-approvals__detail" aria-label="Your request details" id="request-details">
        {detail?.error ? <p role="alert">Request details could not be loaded. Refresh to retry.</p> : detail?.data ? <><ApprovalDetail request={detail.data} canDecide={false} attachmentBase="/dashboard/requests/attachments" />{detail.data.status === "changes_requested" && <p>Corrections and resubmission are not available in the current approval workflow. Contact an authorized reviewer for next steps.</p>}</> : <p role="status">This request is unavailable or outside your account scope.</p>}</section>}
    </section>
  </DashboardShell>;
}

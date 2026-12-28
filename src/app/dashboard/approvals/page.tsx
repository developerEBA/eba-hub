import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import DashboardLoading from "../loading";
import { DashboardShell } from "../dashboard-shell";
import { approvalStatuses, approvalTypes, isRequestId, requireApprovalsAccess } from "./review";
import { ApprovalDetail, formatTimestamp, type RequestDetail, type RequestSummary } from "./approval-detail";
import { requireHodDashboardAccess, requireOverviewAccess } from "../access";
import { RequestSubmitDialog } from "./request-submit-dialog";
import { departmentNames } from "../connect/model";
import { ApprovalMobileFilters } from "./mobile-filters";
import { approvalDepartments } from "./department-approval-types";

const route = "/dashboard/approvals";
const listSize = 25;
const summaryFields = "id,title,request_type,department,requester_id,requester_name,submitted_at,status,assigned_reviewer_id,assigned_reviewer_role,assigned_reviewer_name,routing_version" as const;
type WorkspaceView = "all" | "own" | "review";
const statusTabs = [
  ["all", "All", null],
  ["pending", "Pending", "pending"],
  ["approved", "Approved", "approved"],
  ["rejected", "Rejected", "rejected"],
  ["changes_requested", "Changes requested", "changes_requested"],
] as const;
type Tab = (typeof statusTabs)[number][0];
type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
function getTab(value: string): Tab { return statusTabs.some(([key]) => key === value) ? value as Tab : "all"; }
function safeSearch(value: string) { return value.trim().slice(0, 100).replace(/[\\%_]/g, ""); }
function baseQuery(tab: Tab, search: string, type: string, view: WorkspaceView = "all") {
  return { tab, ...(search ? { q: search } : {}), ...(type ? { type } : {}), ...(view !== "all" ? { view } : {}) };
}
function statusHref(tab: Tab, search: string, type: string, view: WorkspaceView = "all") {
  return { pathname: route, query: baseQuery(tab, search, type, view) };
}
function RequestTabs({ counts, tab, search, type, view = "all" }: { counts: Record<Tab, number | null>; tab: Tab; search: string; type: string; view?: WorkspaceView }) {
  return <nav aria-label="Request status" className="eba-approvals__tabs">
    {statusTabs.map(([key, label]) => <Link key={key} href={statusHref(key, search, type, view)} aria-current={tab === key ? "page" : undefined}>
      {label}<span className="eba-approvals__tab-count">{counts[key] ?? "—"}</span>
    </Link>)}
  </nav>;
}
function RequestList({ rows, selected, href, role, error, empty, showRequester = false }: {
  rows: RequestSummary[]; selected: string | null; href: (id: string) => { pathname: string; query: Record<string, string | number> };
  role: string; error: boolean; empty: string; showRequester?: boolean;
}) {
  return <section className="eba-approvals__list" aria-label="Requests">
    {error ? <p role="alert">Requests could not be loaded. Refresh to retry.</p> : !rows.length ? <p role="status">{empty}</p> :
      <ul>{rows.map((item) => <li key={item.id}><Link href={href(item.id)} aria-current={item.id === selected ? "page" : undefined} prefetch={false}>
        <span className="eba-approvals__row-title"><strong>{item.title}</strong><span className="eba-approvals__badge" data-status={item.status}>{approvalStatuses[item.status] ?? item.status.replaceAll("_", " ")}</span></span>
        <span>{approvalTypes[item.request_type] ?? "Request"} · {departmentNames[item.department] ?? item.department}</span>
        <span>{role === "CEO" || role === "Admin" || showRequester ? `${item.requester_name} · ` : ""}{formatTimestamp(item.submitted_at)}</span>
        {item.assigned_reviewer_name && <span>Sent to {item.assigned_reviewer_name}</span>}
      </Link></li>)}</ul>}
  </section>;
}
function DetailPanel({ selected, error, request, canDecide, employee = false, backHref }: {
  selected: string | null; error: boolean; request: RequestDetail | null; canDecide: boolean; employee?: boolean; backHref?: { pathname: string; query: Record<string, string | number> };
}) {
  const href = backHref ?? (employee ? "/dashboard/requests" : route);
  return <section className="eba-approvals__detail" aria-label="Request details" id="request-details">
    {selected ? <>
      <Link className="eba-approvals__back" href={href}>← Back to requests</Link>
      {error ? <p role="alert">Request details could not be loaded. Refresh to retry.</p> : request ? <>
        <ApprovalDetail request={request} canDecide={canDecide} attachmentBase={employee ? "/dashboard/requests/attachments" : undefined} />
        {employee && request.status === "changes_requested" && <p>Corrections and resubmission are not available in the current approval workflow. Contact an authorized reviewer for next steps.</p>}
      </> : <p role="status">This request is unavailable or outside your authorized scope.</p>}
    </> : <div className="eba-approvals__placeholder"><h2>Request details</h2><p>Select a request to review its submission and saved decisions.</p></div>}
  </section>;
}

export default function Approvals({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<DashboardLoading />}><ProtectedApprovals searchParams={searchParams} /></Suspense>;
}

async function ProtectedApprovals({ searchParams }: { searchParams: Promise<Query> }) {
  const access = await requireOverviewAccess();
  if (access.role === "Employee") {
    const params = await searchParams;
    const request = isRequestId(one(params.request)) ? `?request=${encodeURIComponent(one(params.request))}` : "";
    redirect("/dashboard/requests" + request);
  }
  const workspace = await requireHodDashboardAccess();
  const params = await searchParams;
  const tab = getTab(one(params.tab));
  const type = Object.hasOwn(approvalTypes, one(params.type)) ? one(params.type) : "";
  const search = safeSearch(one(params.q));
  const selected = isRequestId(one(params.request)) ? one(params.request) : null;
  const page = /^[1-9][0-9]{0,5}$/.test(one(params.page)) ? Number(one(params.page)) : 1;
  const offset = (page - 1) * listSize;

  if (workspace.role === "HOD") {
    const requestedView = one(params.view);
    let review = requestedView === "review";
    // Push and older deep links can omit a workspace. Resolve only the
    // already-authorized selected record so assigned HODs reach their queue.
    if (!requestedView && selected) {
      const { data } = await workspace.client.from("approval_requests").select("requester_id,assigned_reviewer_id").eq("id", selected).maybeSingle();
      review = data?.assigned_reviewer_id === workspace.user.id && data.requester_id !== workspace.user.id;
    }
    const view: WorkspaceView = review ? "review" : "own";
    let ownQuery = workspace.client.from("approval_requests").select(summaryFields, { count: "exact" })
      .eq(review ? "assigned_reviewer_id" : "requester_id", workspace.user.id)
      .order("submitted_at", { ascending: false }).order("id").range(offset, offset + listSize - 1);
    if (tab !== "all") ownQuery = ownQuery.eq("status", tab);
    if (type) ownQuery = ownQuery.eq("request_type", type);
    if (search) ownQuery = ownQuery.ilike("title", `%${search}%`);
    const countQueries = statusTabs.map(async ([key, , status]) => {
      let query = workspace.client.from("approval_requests").select("id", { count: "exact", head: true })
        .eq(review ? "assigned_reviewer_id" : "requester_id", workspace.user.id);
      if (status) query = query.eq("status", status);
      const result = await query;
      return [key, result.error ? null : result.count ?? 0] as const;
    });
    const selectedQuery = selected ? workspace.client.from("approval_requests").select(summaryFields + ",message,external_url,start_date,end_date,attachment_names,reviewer_email,decided_at,decision_note,approval_review_feedback(files),department_plans(title,department,period_kind,period_start)")
      .eq("id", selected).eq(review ? "assigned_reviewer_id" : "requester_id", workspace.user.id) : null;
    const detailQuery = selectedQuery?.maybeSingle<RequestDetail>() ?? null;
    const [own, countRows, detail] = await Promise.all([
      ownQuery.overrideTypes<RequestSummary[], { merge: false }>(), Promise.all(countQueries), detailQuery,
    ]);
    const counts = Object.fromEntries(countRows) as Record<Tab, number | null>;
    const href = (id: string) => ({ pathname: route, query: { ...baseQuery(tab, search, type, view), page, request: id } });
    const pageHref = (n: number) => ({ pathname: route, query: { ...baseQuery(tab, search, type, view), page: n } });
    return <DashboardShell role="HOD" section="approvals"><section className="eba-approvals" aria-labelledby="approvals-title">
      <header className="eba-approvals__heading"><div><p className="eba-approvals__eyebrow">Requests and reviews</p><h1 id="approvals-title">Approvals</h1></div>
        <RequestSubmitDialog label="New request" mode="hod" departments={workspace.departments.map((id) => ({ id, label: departmentNames[id] ?? id }))} />
      </header>
      <nav className="eba-approvals__tabs" aria-label="Approval workspace"><Link href={{ pathname: route, query: { view: "own" } }} aria-current={!review ? "page" : undefined}>My requests</Link><Link href={{ pathname: route, query: { view: "review" } }} aria-current={review ? "page" : undefined}>Assigned to me</Link></nav>
      <header className="eba-approvals__queue-heading"><h2>{review ? "Assigned to me" : "My requests"}</h2></header>
      <RequestTabs counts={counts} tab={tab} search={search} type={type} view={view} />
      <ApprovalMobileFilters search={search} type={type} tab={tab} view={view} types={approvalTypes}/>
      <form action={route} className="eba-approvals__filter"><input type="hidden" name="tab" value={tab} /><input type="hidden" name="view" value={view} />
        <label className="sr-only" htmlFor="approval-search-hod">Search requests</label><input id="approval-search-hod" name="q" type="search" maxLength={100} defaultValue={search} placeholder="Find a request" />
        <label className="sr-only" htmlFor="approval-type-hod">Request type</label><select id="approval-type-hod" name="type" defaultValue={type}><option value="">All request types</option>{Object.entries(approvalTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="submit">Apply filters</button>
      </form>
      <RequestList rows={own.data ?? []} selected={selected} href={href} role="HOD" showRequester={review} error={Boolean(own.error)} empty={review ? "No requests have been assigned to you." : "No requests match these filters."} />
      {(page > 1 || (own.count ?? 0) > offset + listSize) && <nav className="eba-approvals__pages" aria-label="Request pages">{page > 1 && <Link href={pageHref(page - 1)}>Previous</Link>}{(own.count ?? 0) > offset + listSize && <Link href={pageHref(page + 1)}>Next</Link>}</nav>}
      {selected && <DetailPanel selected={selected} error={Boolean(detail?.error)} request={detail?.data ?? null} canDecide={review && detail?.data?.requester_id !== workspace.user.id && (detail?.data?.routing_version !== 1 || (detail?.data?.assigned_reviewer_id === workspace.user.id && detail?.data?.assigned_reviewer_role === "hod"))} backHref={pageHref(page)} />}
    </section></DashboardShell>;
  }
  const { client, role, user } = await requireApprovalsAccess();
  const requestedView = one(params.view);
  const view: WorkspaceView = requestedView === "review" ? "review" : requestedView === "own" && role === "Admin" ? "own" : "all";
  // Executives keep oversight of existing requests, but new routed requests
  // are actionable only by the selected reviewer (enforced again in SQL).

  let list = client.from("approval_requests").select(summaryFields, { count: "exact" })
    .order("submitted_at", { ascending: false }).order("id").range(offset, offset + listSize - 1);
  if (view === "own") list = list.eq("requester_id", user.id);
  else if (view === "review") list = list.or(`routing_version.eq.0,assigned_reviewer_id.eq.${user.id}`).neq("requester_id", user.id);
  if (tab !== "all") list = list.eq("status", tab);
  if (type) list = list.eq("request_type", type);
  if (search) list = list.ilike("title", `%${search}%`);
  const countQueries = statusTabs.map(async ([key, , status]) => {
    let query = client.from("approval_requests").select("id", { count: "exact", head: true });
    if (view === "own") query = query.eq("requester_id", user.id);
    else if (view === "review") query = query.or(`routing_version.eq.0,assigned_reviewer_id.eq.${user.id}`).neq("requester_id", user.id);
    if (status) query = query.eq("status", status);
    const result = await query;
    return [key, result.error ? null : result.count ?? 0] as const;
  });
  let detailQuery = selected ? client.from("approval_requests").select(summaryFields + ",message,external_url,start_date,end_date,attachment_names,reviewer_email,decided_at,decision_note,approval_review_feedback(files),department_plans(title,department,period_kind,period_start)")
        .eq("id", selected).eq("department_plans.status", "submitted") : null;
  if (detailQuery && view === "own") detailQuery = detailQuery.eq("requester_id", user.id);
  if (detailQuery && view === "review") detailQuery = detailQuery.or(`routing_version.eq.0,assigned_reviewer_id.eq.${user.id}`).neq("requester_id", user.id);
  const [result, countRows, detail] = await Promise.all([list.overrideTypes<RequestSummary[], { merge: false }>(), Promise.all(countQueries), detailQuery?.maybeSingle<RequestDetail>() ?? null]);
  const counts = Object.fromEntries(countRows) as Record<Tab, number | null>;
  const href = (id: string) => ({ pathname: route, query: { ...baseQuery(tab, search, type, view), page, request: id } });
  const pageHref = (n: number) => ({ pathname: route, query: { ...baseQuery(tab, search, type, view), page: n } });
  return <DashboardShell role={role} section="approvals"><section className="eba-approvals" aria-labelledby="approvals-title">
    <header className="eba-approvals__heading"><div><h1 id="approvals-title">Approvals</h1></div>
      {role === "Admin" && <RequestSubmitDialog label="New request" mode="admin" departments={approvalDepartments.map(id => ({ id, label: departmentNames[id] ?? id }))} />}
    </header>
    <nav className="eba-approvals__tabs" aria-label="Approval workspace">
      <Link href={route} aria-current={view === "all" ? "page" : undefined}>All requests</Link>
      <Link href={{ pathname: route, query: { view: "review" } }} aria-current={view === "review" ? "page" : undefined}>Assigned to me</Link>
      {role === "Admin" && <Link href={{ pathname: route, query: { view: "own" } }} aria-current={view === "own" ? "page" : undefined}>My requests</Link>}
    </nav>
    <RequestTabs counts={counts} tab={tab} search={search} type={type} view={view} />
    <ApprovalMobileFilters search={search} type={type} tab={tab} view={view} types={approvalTypes}/>
    <form action={route} className="eba-approvals__filter"><input type="hidden" name="tab" value={tab} />{view !== "all" && <input type="hidden" name="view" value={view} />}<label className="sr-only" htmlFor="approval-search">Search requests</label><input id="approval-search" name="q" type="search" maxLength={100} defaultValue={search} placeholder="Find a request" />
      <label className="sr-only" htmlFor="approval-type">Request type</label><select id="approval-type" name="type" defaultValue={type}><option value="">All request types</option>{Object.entries(approvalTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="submit">Apply filters</button>
    </form>
    <RequestList rows={result.data ?? []} selected={selected} href={href} role={role} error={Boolean(result.error)} empty="No requests match these filters." />
    {(page > 1 || (result.count ?? 0) > offset + listSize) && <nav className="eba-approvals__pages" aria-label="Request pages">{page > 1 && <Link href={pageHref(page - 1)}>Previous</Link>}{(result.count ?? 0) > offset + listSize && <Link href={pageHref(page + 1)}>Next</Link>}</nav>}
    {selected && <DetailPanel selected={selected} error={Boolean(detail?.error)} request={detail?.data ?? null} canDecide={Boolean(detail?.data && detail.data.requester_id !== user.id && (detail.data.routing_version !== 1 || (detail.data.assigned_reviewer_id === user.id && detail.data.assigned_reviewer_role === role.toLowerCase())))} backHref={pageHref(page)} />}
  </section></DashboardShell>;
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireOverviewAccess } from "../../../access";
import { DashboardShell } from "../../../dashboard-shell";
import { isClientId } from "../../../clients/directory";
import { departmentNames } from "../../../connect/model";

type Search = { revision?: string; q?: string; status?: string; page?: string };
type Row = {
  recipient_id: string;
  recipient_name: string;
  departments: string[];
  intended_at: string | null;
  first_viewed_at: string | null;
  acknowledged_at: string | null;
  recipient_status: string;
  total_count: number;
};
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const statusLabels: Record<string, string> = {
  not_viewed: "Not viewed",
  awaiting_acknowledgement: "Awaiting acknowledgement",
  acknowledged: "Acknowledged",
  history_incomplete: "Historical record · audience unknown",
};

export default async function AnnouncementRecipientsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { client, role } = await requireOverviewAccess();
  if (role !== "CEO" && role !== "Admin") redirect("/dashboard/announcements");
  const { id } = await params;
  const query = await searchParams;
  if (!isClientId(id) || !/^\d+$/.test(query.revision ?? "")) notFound();
  const revision = Number(query.revision);
  if (!Number.isSafeInteger(revision) || revision < 1) notFound();
  const page = /^\d+$/.test(query.page ?? "") ? Math.max(1, Number(query.page)) : 1;
  const status = ["all", "not_viewed", "awaiting_acknowledgement", "viewed", "acknowledged", "history_incomplete"].includes(query.status ?? "all") ? query.status ?? "all" : "all";
  const search = (query.q ?? "").trim().slice(0, 120);
  const [announcement, summaryResult, pageResult] = await Promise.all([
    client.from("announcement_revisions").select("title,revision,published_at,audience_type,departments")
      .eq("announcement_id", id).eq("revision", revision).maybeSingle(),
    client.rpc("announcement_tracking_summary", { p_id: id, p_revision: revision }),
    client.rpc("announcement_tracking_page", { p_id: id, p_revision: revision, p_offset: (page - 1) * 50, p_search: search, p_status: status })
      .overrideTypes<Row[], { merge: false }>(),
  ]);
  if (!announcement.data) notFound();
  if (summaryResult.error || pageResult.error) notFound();
  const summary = summaryResult.data as Record<string, number>;
  const rows = (pageResult.data ?? []) as unknown as Row[];
  const total = Number(rows[0]?.total_count ?? 0);
  const pages = Math.max(1, Math.ceil(total / 50));
  const href = (nextPage: number) => `/dashboard/announcements/${id}/recipients?${new URLSearchParams({
    revision: String(revision), ...(search ? { q: search } : {}), ...(status !== "all" ? { status } : {}), ...(nextPage > 1 ? { page: String(nextPage) } : {}),
  })}`;
  return <DashboardShell role={role} section="announcements">
    <section className="eba-announcements" aria-labelledby="recipient-tracking-title">
      <header className="eba-announcements__page-heading">
        <div><Link href="/dashboard/announcements">← Announcements</Link><h1 id="recipient-tracking-title">Recipient tracking</h1><p>{announcement.data.title} · Revision {revision}</p></div>
      </header>
      <dl className="announcement-tracking__summary">
        <div><dt>Intended</dt><dd>{summary.intended ?? 0}</dd></div>
        <div><dt>Viewed</dt><dd>{summary.viewed ?? 0}</dd></div>
        <div><dt>Acknowledged</dt><dd>{summary.acknowledged ?? 0}</dd></div>
        <div><dt>Not viewed</dt><dd>{summary.not_viewed ?? 0}</dd></div>
        <div><dt>Awaiting acknowledgement</dt><dd>{summary.awaiting_acknowledgement ?? 0}</dd></div>
        <div><dt>Historical · audience unknown</dt><dd>{summary.history_incomplete ?? 0}</dd></div>
      </dl>
      <form className="eba-announcements__toolbar" method="get">
        <input type="hidden" name="revision" value={revision} />
        <label>Search recipients<input type="search" name="q" defaultValue={search} placeholder="Name or department" /></label>
        <label>Status<select name="status" defaultValue={status}>
          <option value="all">All recipients</option><option value="not_viewed">Not viewed</option>
          <option value="awaiting_acknowledgement">Awaiting acknowledgement</option><option value="viewed">Viewed</option><option value="acknowledged">Acknowledged</option>
          <option value="history_incomplete">Historical · audience unknown</option>
        </select></label>
        <button type="submit">Filter</button>
      </form>
      {!rows.length ? <p className="eba-announcements__empty">No recipients match these filters.</p> : <div className="announcement-tracking__table-wrap"><table className="announcement-tracking__table">
        <thead><tr><th scope="col">Recipient</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">First viewed · Lagos</th><th scope="col">Acknowledged · Lagos</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.recipient_id}>
          <th scope="row">{row.recipient_name}</th>
          <td>{row.departments.map((value) => departmentNames[value] ?? value).join(", ") || "—"}</td>
          <td>{statusLabels[row.recipient_status] ?? row.recipient_status}</td>
          <td>{row.first_viewed_at ? dateTime.format(new Date(row.first_viewed_at)) : "—"}</td>
          <td>{row.acknowledged_at ? dateTime.format(new Date(row.acknowledged_at)) : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
      <nav className="announcement-tracking__pagination" aria-label="Recipient tracking pages">
        {page > 1 && <Link href={href(page - 1)}>← Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link href={href(page + 1)}>Next →</Link>}
      </nav>
    </section>
  </DashboardShell>;
}

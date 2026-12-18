import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import { DashboardIcon } from "../navigation";
import DashboardLoading from "../loading";
import { ClientConversation } from "../../client-conversation/conversation";
import { ClientForm } from "./client-form";
import { ClientFileCleanupForm, DeleteClientForm } from "./delete-client-form";
import { clientDirectoryPath, clientLimits, type ClientAsset, type ClientRecord, type ClientSummary } from "./directory";
import { ClientAssetUpload } from "./client-asset-upload";
import { ClientReferenceAccess } from "./client-reference-access";

export type Query = Record<string, string | string[] | undefined>;
const pageSize = 25;
const tabs = { details: "Reference", access: "Internal access", activity: "Activity", messages: "Messages" } as const;

export function ClientsWorkspace({ searchParams, id }: { searchParams: Promise<Query>; id?: string }) {
  return <Suspense fallback={<DashboardLoading />}><Workspace searchParams={searchParams} id={id} /></Suspense>;
}

function Monogram({ name }: { name: string }) {
  return <span className="eba-client-workspace__monogram" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase()}</span>;
}

async function Workspace({ searchParams, id }: { searchParams: Promise<Query>; id?: string }) {
  const { client, role } = await requireOverviewAccess();
  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q.trim().slice(0, clientLimits.name) : "";
  const page = typeof params.page === "string" && /^[1-9]\d{0,3}$/.test(params.page) ? Number(params.page) : 1;
  const context = { q: search || undefined, page: page > 1 ? page : undefined };
  const requestedTab = params.tab === "messages" || params.tab === "access" || params.tab === "activity" ? params.tab : "details";
  const management = role === "CEO" || role === "Admin";
  const tab = management || requestedTab === "details" ? requestedTab : "details";
  const admin = role === "Admin";
  if (id === "new" && !management) redirect(clientDirectoryPath);
  const creating = id === "new";
  const listing = client.rpc("search_client_directory", { p_query: search, p_offset: (page - 1) * pageSize });
  const loadRecord = (selected: string) => client.from("client_directory")
    .select("id,name,primary_contact,email,phone,notes,website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes").eq("id", selected).maybeSingle<ClientRecord>();
  const [list, direct, cleanup] = await Promise.all([
    listing,
    id && id !== "new" ? loadRecord(id) : null,
    admin && !id ? client.from("client_file_cleanup").select("object_path").limit(1) : null,
  ]);
  const rows: ClientSummary[] = Array.isArray(list.data) ? list.data : [];
  const visible = rows.slice(0, pageSize);
  const detail = direct ?? (!creating && visible[0] ? await loadRecord(visible[0].id) : null);
  if (direct && !direct.data && !direct.error) notFound();
  const record = detail?.data;
  const [unread, permissions, assetRows, grantRows, staffOptions, auditRows] = record ? await Promise.all([
    client.rpc("client_unread_message_count", { p_client: record.id }),
    client.rpc("client_reference_permissions", { p_client: record.id }),
    client.from("client_reference_assets").select("id,asset_type,object_path,filename,content_type,size_bytes").eq("client_id", record.id).order("created_at", { ascending: false }),
    management ? client.from("client_reference_grants").select("id,user_id,department,can_edit").eq("client_id", record.id).order("created_at") : Promise.resolve({ data: [], error: null }),
    management ? client.rpc("client_reference_staff_options") : Promise.resolve({ data: [], error: null }),
    management ? client.from("client_reference_audit").select("action,actor_id,created_at,changes").eq("client_id", record.id).order("id", { ascending: false }).limit(30) : Promise.resolve({ data: [], error: null }),
  ]) : [null, null, null, null, null, null];
  const canEdit = management || Boolean((permissions?.data as { can_edit?: boolean } | null)?.can_edit);
  const effectiveEditing = params.edit === "1" && canEdit;
  const assets: ClientAsset[] = (assetRows?.data ?? []).map((asset) => ({
    id: asset.id, asset_type: asset.asset_type, filename: asset.filename, content_type: asset.content_type,
    size_bytes: asset.size_bytes, url: `/dashboard/clients/assets/${asset.id}`,
  }));
  const assetsByType = (type: string) => assets.filter((asset) => asset.asset_type === type && asset.url);
  const href = (selected?: string, query?: { tab?: string; edit?: string; page?: number }) =>
    ({ pathname: selected ? clientDirectoryPath + "/" + selected : clientDirectoryPath, query: { ...context, ...query } });

  return (
    <DashboardShell role={role} section="clients">
      <section className="eba-clients eba-client-workspace" aria-labelledby="clients-title" data-client-open={Boolean(id)}>
        <header className="eba-clients__header">
          <div><h1 id="clients-title">Clients</h1></div>
          {management && <Link className="eba-clients__primary" href={href("new")}><span aria-hidden="true">＋ </span>Add client</Link>}
        </header>
        {Boolean(cleanup?.data?.length) && <ClientFileCleanupForm />}
        <div className="eba-client-workspace__grid">
          <aside className="eba-client-workspace__roster" aria-label="Client directory" id="client-directory">
            <h2 className="eba-client-workspace__roster-title">Directory</h2>
            <form action={clientDirectoryPath} className="eba-clients__search">
              <label className="sr-only" htmlFor="client-search">Search clients</label>
              <div>
                <input type="search" name="q" id="client-search" maxLength={clientLimits.name} defaultValue={search} key={search} placeholder="Search clients" />
                <button className="eba-client-workspace__search-button" type="submit" aria-label="Search clients">
                  <DashboardIcon path="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5" />
                </button>
                {search && <Link href={clientDirectoryPath}>Clear</Link>}
              </div>
            </form>
            <div className="eba-clients__list">
              {list.error ? <p role="status">Clients could not be loaded.</p> : visible.length ? (
                <ul>{visible.map((entry) => (
                  <li key={entry.id}>
                    <Link href={href(entry.id, { tab })} aria-current={record?.id === entry.id ? "true" : undefined}>
                      <Monogram name={entry.name} />
                      <span><strong>{entry.name}</strong>{entry.primary_contact && <small>{entry.primary_contact}</small>}</span>
                      <span className="eba-client-workspace__chevron" aria-hidden="true">›</span>
                    </Link>
                  </li>
                ))}</ul>
              ) : <p>{search ? "No clients match your search." : page > 1 ? "No clients on this page." : !management ? "No client references are shared with your account." : "No clients added yet."}</p>}
            </div>
            {!list.error && (page > 1 || rows.length > pageSize) && (
              <nav className="eba-clients__pagination" aria-label="Client directory pages">
                {page > 1 && <Link href={href(undefined, { page: page - 1 })}>← Previous</Link>}
                {rows.length > pageSize && page < 9999 && <Link href={href(undefined, { page: page + 1 })}>Next →</Link>}
              </nav>
            )}
          </aside>
          <section className="eba-client-workspace__profile" id="client-profile" aria-label="Client workspace">
            {id && <Link className="eba-client-workspace__back" href={href()}>← Back to clients</Link>}
            {creating ? <div className="eba-client-workspace__body"><h2>New client</h2><ClientForm /></div> : record ? (
              <>
                <header className="eba-client-workspace__masthead">
                  <Monogram name={record.name} />
                  <div className="eba-client-workspace__identity">
                    <h2>{record.name}</h2>
                    {record.primary_contact && <p>{record.primary_contact}</p>}
                  </div>
                  <div className="eba-client-workspace__profile-actions">
                    {canEdit && !effectiveEditing && <Link className="eba-clients__primary" href={href(record.id, { edit: "1" })}>Edit details</Link>}
                    {admin && <DeleteClientForm key={record.id} id={record.id} name={record.name} />}
                  </div>
                </header>
                <nav className="eba-client-workspace__tabs" aria-label="Client profile sections">
                  {(management ? Object.keys(tabs) : ["details"]).map((key) => (
                    <Link key={key} href={href(record.id, { tab: key })} aria-current={!effectiveEditing && key === tab ? "page" : undefined}>
                      {tabs[key as keyof typeof tabs]}
                      {key === "messages" && Number(unread?.data) > 0 && <span className="eba-client-chat__unread" aria-label={unread?.data + " unread"}>{unread?.data}</span>}
                    </Link>
                  ))}
                </nav>
                <div className="eba-client-workspace__body">
                  {effectiveEditing ? <><h3>Edit client reference</h3><ClientForm record={record} /></> : tab === "details" ? (
                    <>
                      <div className="eba-client-reference__brand">
                        {assetsByType("logo").slice(0,1).map((asset) => <Image key={asset.id} src={asset.url} width={192} height={96} unoptimized alt={`${record.name} logo`} />)}
                        <h3>Client reference</h3>
                        {assetsByType("background").slice(0,1).map((asset) => <Image key={asset.id} className="eba-client-reference__background" src={asset.url} width={320} height={128} unoptimized alt={`${record.name} approved background`} />)}
                      </div>
                      <p><Link href="/dashboard/projects">View campaign tasks in Projects</Link></p>
                      {canEdit && <ClientAssetUpload clientId={record.id} />}
                      <h3>Contacts</h3>
                      <dl className="eba-client-workspace__details">
                        <div><dt>Primary contact</dt><dd>{record.primary_contact ?? "Not provided"}</dd></div>
                        <div><dt>Email</dt><dd>{record.email ?? "Not provided"}</dd></div>
                        <div><dt>Phone</dt><dd>{record.phone ?? "Not provided"}</dd></div>
                        {record.contacts.map((contact, index) => <div key={`${contact.name}-${index}`}><dt>{contact.role}</dt><dd>{contact.name}{contact.email && <> · <a href={`mailto:${contact.email}`}>{contact.email}</a></>}{contact.phone && <> · <a href={`tel:${contact.phone}`}>{contact.phone}</a></>}</dd></div>)}
                        {record.notes && <div><dt>Internal notes</dt><dd>{record.notes}</dd></div>}
                      </dl>
                      {record.website && <p><a href={record.website} rel="noreferrer" target="_blank">Website ↗</a></p>}
                      {record.social_handles.length > 0 && <section><h3>Social</h3><ul>{record.social_handles.map((item, index) => <li key={`${item.platform}-${index}`}>{item.platform}: {item.handle}</li>)}</ul></section>}
                      {record.public_links.length > 0 && <section><h3>Approved references</h3><ul>{record.public_links.map((item, index) => <li key={`${item.label}-${index}`}><a href={item.url} rel="noreferrer" target="_blank">{item.label} ↗</a></li>)}</ul></section>}
                      {record.brand_instructions && <section><h3>Brand instructions</h3><p>{record.brand_instructions}</p></section>}
                      {record.brand_dos_donts && <section><h3>Brand dos and don’ts</h3><p>{record.brand_dos_donts}</p></section>}
                      {record.servicing_notes && <section><h3>Servicing notes</h3><p>{record.servicing_notes}</p></section>}
                      {assets.filter((asset) => !["logo", "background"].includes(asset.asset_type) && asset.url).length > 0 && <section><h3>Brand files</h3><ul>{assets.filter((asset) => !["logo", "background"].includes(asset.asset_type) && asset.url).map((asset) => <li key={asset.id}><a href={asset.url} target="_blank" rel="noreferrer">{asset.filename}</a> · {asset.asset_type.replaceAll("_", " ")}</li>)}</ul></section>}
                    </>
                  ) : tab === "messages" && management ? (
                    <><h3>Messages</h3><ClientConversation client={client} clientId={record.id} side="staff" canSend={admin}
                      baseUrl={clientDirectoryPath + "/" + record.id + "?" + new URLSearchParams({ tab: "messages", ...(search ? { q: search } : {}), ...(page > 1 ? { page: String(page) } : {}) })}
                      before={params.before} /></>
                  ) : tab === "access" && management ? (
                    <ClientReferenceAccess clientId={record.id} options={(staffOptions?.data ?? []) as { user_id: string; display_name: string; role: string; departments: string[] }[]} grants={(grantRows?.data ?? []) as { id: string; user_id: string | null; department: string | null; can_edit: boolean }[]} />
                  ) : tab === "activity" && management ? <section><h3>Reference activity</h3>{auditRows?.error ? <p>Activity unavailable.</p> : <ul>{(auditRows?.data ?? []).map((entry, index) => <li key={index}>{entry.action.replaceAll("_", " ")} · {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(entry.created_at))}</li>)}</ul>}</section>
                    : null}
                </div>
              </>
            ) : <div className="eba-client-workspace__body"><h2>{detail?.error ? "Client unavailable" : "Client workspace"}</h2><p>{detail?.error ? "This client could not be loaded." : "Choose a client from the directory to see their profile."}</p></div>}
          </section>
        </div>
      </section>
    </DashboardShell>
  );
}

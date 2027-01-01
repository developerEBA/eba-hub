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
import { clientDirectoryPath, clientLimits, clientTypes, clientStatuses, isClientType, isClientStatus, type ClientAsset, type ClientRecord, type ClientSummary } from "./directory";
import { ClientAssetUpload } from "./client-asset-upload";
import { ClientReferenceAccess } from "./client-reference-access";

export type Query = Record<string, string | string[] | undefined>;
const pageSize = 25;
const tabs = { details: "Overview", assets: "Brand assets", access: "Internal access", activity: "Activity", messages: "Messages" } as const;

export function ClientsWorkspace({ searchParams, id }: { searchParams: Promise<Query>; id?: string }) {
  return <Suspense fallback={<DashboardLoading />}><Workspace searchParams={searchParams} id={id} /></Suspense>;
}

function Monogram({ name, assetId }: { name: string; assetId?: string | null }) {
  if (assetId) return <Image className="eba-client-workspace__monogram eba-client-workspace__avatar" src={`/dashboard/clients/assets/${assetId}`} width={68} height={68} alt="" unoptimized loading="lazy" />;
  return <span className="eba-client-workspace__monogram" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase()}</span>;
}

async function Workspace({ searchParams, id }: { searchParams: Promise<Query>; id?: string }) {
  const { client, role } = await requireOverviewAccess();
  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q.trim().slice(0, clientLimits.name) : "";
  const page = typeof params.page === "string" && /^[1-9]\d{0,3}$/.test(params.page) ? Number(params.page) : 1;
  const typeFilter = typeof params.type === "string" && isClientType(params.type) ? params.type : "";
  const statusFilter = typeof params.status === "string" && isClientStatus(params.status) ? params.status : "";
  const context = { q: search || undefined, type: typeFilter || undefined, status: statusFilter || undefined, page: page > 1 ? page : undefined };
  const requestedTab = params.tab === "messages" || params.tab === "access" || params.tab === "activity" || params.tab === "assets" ? params.tab : "details";
  const management = role === "CEO" || role === "Admin";
  const tab = management || requestedTab === "details" || requestedTab === "assets" ? requestedTab : "details";
  const admin = role === "Admin";
  if (id === "new" && !management) redirect(clientDirectoryPath);
  const creating = id === "new";
  const listing = client.rpc("search_client_directory_profiles", { p_query: search, p_type: typeFilter, p_status: statusFilter, p_offset: (page - 1) * pageSize });
  const loadRecord = (selected: string) => client.from("client_directory")
    .select("id,name,primary_contact,email,phone,notes,website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes,client_type,client_status,founder,brand_colours,brand_fonts,services,assigned_team,hod_visible").eq("id", selected).maybeSingle<ClientRecord>();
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
              <div className="eba-client-directory__search-field">
                <input type="search" name="q" id="client-search" aria-label="Search clients" maxLength={clientLimits.name} defaultValue={search} key={search} placeholder="Search clients" />
                <button className="eba-client-workspace__search-button" type="submit" aria-label="Search clients">
                  <DashboardIcon path="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5" />
                </button>
              </div>
              <div className="eba-client-directory__filters">
                <label>Type<select name="type" defaultValue={typeFilter} key={typeFilter} aria-label="Filter by client type"><option value="">All types</option>{Object.entries(clientTypes).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label>Status<select name="status" defaultValue={statusFilter} key={statusFilter} aria-label="Filter by client status"><option value="">All statuses</option>{Object.entries(clientStatuses).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <div className="eba-client-directory__filter-actions">
                  <button className="eba-client-workspace__edit" type="submit">Apply filters</button>
                  {(search || typeFilter || statusFilter) && <Link className="eba-client-directory__clear" href={clientDirectoryPath}>Clear filters</Link>}
                </div>
              </div>
            </form>
            <div className="eba-clients__list">
              {list.error ? <p role="status">Clients could not be loaded.</p> : visible.length ? (
                <div className="eba-client-directory__groups">{Object.entries(clientTypes).map(([type,label]) => {
                  const group = visible.filter((entry) => entry.client_type === type);
                  return group.length > 0 && <section key={type} aria-label={label}>
                    <h3>{label} <span>{group.length}</span></h3>
                    <ul>{group.map((entry) => (
                      <li key={entry.id}>
                        <Link href={href(entry.id, { tab })} aria-current={record?.id === entry.id ? "true" : undefined}>
                          <Monogram name={entry.name} assetId={entry.avatar_id} />
                          <span className="eba-client-directory__name"><strong>{entry.name}</strong><small>{clientStatuses[entry.client_status]}{entry.primary_contact ? ` · ${entry.primary_contact}` : ""}</small></span>
                          <span className="eba-client-workspace__chevron" aria-hidden="true">›</span>
                        </Link>
                      </li>
                    ))}</ul>
                  </section>;
                })}</div>
              ) : <p>{search || typeFilter || statusFilter ? "No clients match your filters." : page > 1 ? "No clients on this page." : !management ? "No client references are shared with your account." : "No clients added yet."}</p>}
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
            {creating ? <div className="eba-client-workspace__body"><h2>New client</h2><ClientForm management={management} /></div> : record ? (
              <>
                <header className="eba-client-workspace__masthead">
                  <Monogram name={record.name} assetId={assets.find((a) => a.asset_type === (record.client_type === "personal" ? "photo" : "logo") && a.content_type.startsWith("image/"))?.id ?? assets.find((a) => ["logo","photo"].includes(a.asset_type) && a.content_type.startsWith("image/"))?.id} />
                  <div className="eba-client-workspace__identity">
                    <h2>{record.name}</h2>
                    <div className="eba-client-directory__badges"><span>{clientTypes[record.client_type]}</span><span data-status={record.client_status}>{clientStatuses[record.client_status]}</span></div>
                    {record.primary_contact && <p>{record.primary_contact}</p>}
                  </div>
                  <div className="eba-client-workspace__profile-actions">
                    {canEdit && !effectiveEditing && <Link className="eba-clients__primary" href={href(record.id, { edit: "1" })}>Edit details</Link>}
                    {admin && <DeleteClientForm key={record.id} id={record.id} name={record.name} />}
                  </div>
                </header>
                <nav className="eba-client-workspace__tabs" aria-label="Client profile sections">
                  {(management ? Object.keys(tabs) : ["details", "assets"]).map((key) => (
                    <Link key={key} href={href(record.id, { tab: key })} aria-current={!effectiveEditing && key === tab ? "page" : undefined}>
                      {tabs[key as keyof typeof tabs]}
                      {key === "messages" && Number(unread?.data) > 0 && <span className="eba-client-chat__unread" aria-label={unread?.data + " unread"}>{unread?.data}</span>}
                    </Link>
                  ))}
                </nav>
                <div className="eba-client-workspace__body">
                  {effectiveEditing ? <><h3>Edit client reference</h3><ClientForm key={record.id} record={record} management={management} /></> : tab === "details" ? (
                    <>
                      <div className="eba-client-profile__sections">
                        <section className="eba-client-profile__panel"><h3>Contact &amp; online presence</h3>
                          <dl className="eba-client-workspace__details">
                            <div><dt>Founder</dt><dd>{record.founder || "Not provided"}</dd></div>
                            <div><dt>Primary contact</dt><dd>{record.primary_contact || "Not provided"}</dd></div>
                            <div><dt>Email</dt><dd>{record.email ? <a href={`mailto:${record.email}`}>{record.email}</a> : "Not provided"}</dd></div>
                            <div><dt>Phone</dt><dd>{record.phone ? <a href={`tel:${record.phone}`}>{record.phone}</a> : "Not provided"}</dd></div>
                            <div><dt>Website</dt><dd>{record.website ? <a href={record.website} rel="noreferrer" target="_blank">{record.website} ↗</a> : "Not provided"}</dd></div>
                            {record.contacts.map((contact, index) => <div key={`${contact.name}-${index}`}><dt>{contact.role}</dt><dd>{contact.name}{contact.email && <> · <a href={`mailto:${contact.email}`}>{contact.email}</a></>}{contact.phone && <> · <a href={`tel:${contact.phone}`}>{contact.phone}</a></>}</dd></div>)}
                            <div><dt>Social media</dt><dd>{record.social_handles.length ? <ul>{record.social_handles.map((item, index) => <li key={`${item.platform}-${index}`}>{item.platform}: {item.handle}</li>)}</ul> : "Not provided"}</dd></div>
                          </dl>
                        </section>
                        <section className="eba-client-profile__panel"><h3>Brand identity</h3>
                          <dl className="eba-client-workspace__details">
                            <div><dt>Colours</dt><dd>{record.brand_colours || "Not provided"}</dd></div>
                            <div><dt>Fonts</dt><dd>{record.brand_fonts || "Not provided"}</dd></div>
                            <div><dt>Instructions</dt><dd>{record.brand_instructions || "Not provided"}</dd></div>
                            <div><dt>Dos and don’ts</dt><dd>{record.brand_dos_donts || "Not provided"}</dd></div>
                          </dl>
                          <Link className="eba-client-workspace__edit" href={href(record.id, { tab: "assets" })}>View brand assets</Link>
                        </section>
                        <section className="eba-client-profile__panel"><h3>Team &amp; servicing</h3>
                          <dl className="eba-client-workspace__details">
                            <div><dt>EBA services</dt><dd>{record.services || "Not provided"}</dd></div>
                            <div><dt>Assigned team</dt><dd>{record.assigned_team || "Not assigned"}</dd></div>
                            <div><dt>Servicing notes</dt><dd>{record.servicing_notes || "Not provided"}</dd></div>
                            <div><dt>Internal notes</dt><dd>{record.notes || "Not provided"}</dd></div>
                          </dl>
                          <Link href="/dashboard/projects">View campaign tasks in Projects</Link>
                        </section>
                      </div>
                    </>
                  ) : tab === "assets" ? (
                    <div className="eba-client-profile__sections">
                      <section className="eba-client-profile__panel"><h3>Brand assets</h3>
                        <p>Private reference library for approved logos, photos, guides, designs, media kits and portfolios.</p>
                        {canEdit && <ClientAssetUpload clientId={record.id} />}
                        {assetRows?.error ? <p role="status">Brand assets could not be loaded.</p> : assets.length ? (
                          <div className="eba-client-profile__asset-grid">{assets.map((asset) => <a className="eba-client-profile__asset" key={asset.id} href={asset.url} target="_blank" rel="noreferrer">
                            {asset.content_type.startsWith("image/") ? <Image src={asset.url} width={240} height={140} alt="" unoptimized loading="lazy" /> : <span className="eba-client-profile__file-icon" aria-hidden="true">PDF</span>}
                            <strong>{asset.filename}</strong><small>{asset.asset_type.replaceAll("_", " ")} · {Math.max(1, Math.ceil(asset.size_bytes / 1024))} KB</small>
                          </a>)}</div>
                        ) : <p className="eba-client-profile__empty">No brand assets uploaded yet.</p>}
                      </section>
                      <section className="eba-client-profile__panel"><h3>Media and approved links</h3>
                        <p>Use approved, access-restricted links for videos and larger source design files.</p>
                        {record.public_links.length ? <ul>{record.public_links.map((item,index) => <li key={`${item.label}-${index}`}><a href={item.url} rel="noreferrer" target="_blank">{item.label} ↗</a></li>)}</ul> : <p className="eba-client-profile__empty">No links added yet.</p>}
                        {canEdit && <Link className="eba-client-workspace__edit" href={href(record.id, { edit: "1" })}>Add or update links</Link>}
                      </section>
                    </div>
                  ) : tab === "messages" && management ? (
                    <><h3>Messages</h3><ClientConversation client={client} clientId={record.id} side="staff" canSend={admin}
                      baseUrl={clientDirectoryPath + "/" + record.id + "?" + new URLSearchParams({ tab: "messages", ...(search ? { q: search } : {}), ...(page > 1 ? { page: String(page) } : {}) })}
                      before={params.before} /></>
                  ) : tab === "access" && management ? (
                    <ClientReferenceAccess hodVisible={record.hod_visible} clientId={record.id} options={(staffOptions?.data ?? []) as { user_id: string; display_name: string; role: string; departments: string[] }[]} grants={(grantRows?.data ?? []) as { id: string; user_id: string | null; department: string | null; can_edit: boolean }[]} />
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

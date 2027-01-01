"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveClient } from "./actions";
import { clientDirectoryPath, clientLimits, clientStatuses, clientTypes, type ClientRecord } from "./directory";

export function ClientForm({ record, management }: { record?: ClientRecord; management: boolean }) {
  const lines = (values: { [key: string]: string }[]) => values.map((value) => Object.values(value).join(" | ")).join("\n");
  const [draft, setDraft] = useState({
    name: record?.name ?? "",
    primary_contact: record?.primary_contact ?? "",
    email: record?.email ?? "",
    phone: record?.phone ?? "",
    founder: record?.founder ?? "",
    notes: record?.notes ?? "",
    website: record?.website ?? "",
    contacts: record ? lines(record.contacts.map(({ name, role, email, phone }) => ({ name, role, email, phone }))) : "",
    social_handles: record ? lines(record.social_handles.map(({ platform, handle }) => ({ platform, handle }))) : "",
    public_links: record ? lines(record.public_links.map(({ label, url }) => ({ label, url }))) : "",
    brand_instructions: record?.brand_instructions ?? "",
    brand_dos_donts: record?.brand_dos_donts ?? "",
    servicing_notes: record?.servicing_notes ?? "",
    brand_colours: record?.brand_colours ?? "",
    brand_fonts: record?.brand_fonts ?? "",
    services: record?.services ?? "",
    assigned_team: record?.assigned_team ?? "",
    client_type: record?.client_type ?? "unclassified",
    client_status: record?.client_status ?? "active",
    hod_visible: record?.hod_visible ?? true,
  });
  const [error, action, pending] = useActionState(saveClient.bind(null, record?.id ?? null), null);
  const cancel = record ? clientDirectoryPath + "/" + record.id : clientDirectoryPath;
  type Key = Exclude<keyof typeof draft, "hod_visible">;
  const change = (key: Key, value: string) => setDraft((previous) => ({ ...previous, [key]: value }));
  const input = (key: Key, label: string, max: number, type = "text", placeholder?: string) => (
    <label>{label}<input name={key} type={type} required={key === "name"} maxLength={max} value={draft[key]} readOnly={pending} placeholder={placeholder}
      onChange={(event) => change(key, event.target.value)} /></label>
  );
  const area = (key: Key, label: string, max: number, hint?: string, rows = 3) => (
    <label>{label}{hint && <small>{hint}</small>}<textarea name={key} rows={rows} maxLength={max} value={draft[key]} readOnly={pending}
      onChange={(event) => change(key, event.target.value)} /></label>
  );
  return (
    <form className="eba-clients__form eba-client-profile-form" action={action}>
      <fieldset><legend>Client identity</legend>
        <div className="eba-client-profile-form__fields">
          {input("name", "Client or organization name (required)", clientLimits.name)}
          <label>Client type<select name="client_type" value={draft.client_type} onChange={(e) => change("client_type", e.target.value)}>{Object.entries(clientTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Status<select name="client_status" value={draft.client_status} onChange={(e) => change("client_status", e.target.value)}>{Object.entries(clientStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {input("founder", "Founder", clientLimits.founder)}
        </div>
        {management && <label className="eba-client-reference__edit-check"><input type="hidden" name="hod_visibility_present" value="yes" /><input type="checkbox" name="hod_visible" value="yes" checked={draft.hod_visible} onChange={(e) => setDraft({...draft, hod_visible:e.target.checked})} /> Share this profile with active HODs (view only unless separately granted editing)</label>}
      </fieldset>
      <fieldset><legend>Contact &amp; online presence</legend>
        <div className="eba-client-profile-form__fields">
          {input("primary_contact", "Primary contact", clientLimits.primary_contact)}
          {input("email", "Email", clientLimits.email, "email")}
          {input("phone", "Phone", clientLimits.phone, "tel")}
          {input("website", "Website", 2048, "url", "https://example.com")}
        </div>
        {area("contacts", "Other key contacts", 10000, "One per line: name | role | email | phone")}
        {area("social_handles", "Social media handles", 6000, "One per line: platform | handle")}
        {area("public_links", "Approved links and media references", 10000, "One per line: label | HTTPS URL. Use authorized links for videos or large source design files.")}
      </fieldset>
      <fieldset><legend>Brand identity &amp; guidelines</legend>
        <div className="eba-client-profile-form__fields">
          {area("brand_colours", "Brand colours", clientLimits.brand_colours, "Names or hex codes")}
          {area("brand_fonts", "Brand fonts", clientLimits.brand_fonts)}
        </div>
        {area("brand_instructions", "Brand instructions", 8000)}
        {area("brand_dos_donts", "Brand dos and don’ts", 8000)}
      </fieldset>
      <fieldset><legend>Team &amp; servicing</legend>
        {area("services", "Services EBA provides", clientLimits.services)}
        {area("assigned_team", "Assigned department and team members", clientLimits.assigned_team, "Reference only. Permissions are managed in Internal access.")}
        {area("servicing_notes", "Servicing notes", 8000)}
        {area("notes", "Internal notes", clientLimits.notes)}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div>
        <button className="eba-clients__primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save client"}</button>
        <Link href={cancel}>Cancel</Link>
      </div>
    </form>
  );
}

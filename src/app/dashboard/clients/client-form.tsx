"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveClient } from "./actions";
import { clientDirectoryPath, clientLimits, type ClientRecord } from "./directory";

const fields = [
  { key: "name", label: "Client or organization name", type: "text" },
  { key: "primary_contact", label: "Primary contact", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "tel" },
] as const;

export function ClientForm({ record }: { record?: ClientRecord }) {
  const lines = (values: { [key: string]: string }[]) => values.map((value) => Object.values(value).join(" | ")).join("\n");
  const [draft, setDraft] = useState({
    name: record?.name ?? "",
    primary_contact: record?.primary_contact ?? "",
    email: record?.email ?? "",
    phone: record?.phone ?? "",
    notes: record?.notes ?? "",
    website: record?.website ?? "",
    contacts: record ? lines(record.contacts.map(({ name, role, email, phone }) => ({ name, role, email, phone }))) : "",
    social_handles: record ? lines(record.social_handles.map(({ platform, handle }) => ({ platform, handle }))) : "",
    public_links: record ? lines(record.public_links.map(({ label, url }) => ({ label, url }))) : "",
    brand_instructions: record?.brand_instructions ?? "",
    brand_dos_donts: record?.brand_dos_donts ?? "",
    servicing_notes: record?.servicing_notes ?? "",
  });
  const [error, action, pending] = useActionState(saveClient.bind(null, record?.id ?? null), null);
  const cancel = record ? clientDirectoryPath + "/" + record.id : clientDirectoryPath;

  return (
    <form className="eba-clients__form" action={action}>
      {fields.map(({ key, label, type }) => (
        <label key={key}>{label}{key === "name" ? " (required)" : ""}
          <input name={key} type={type} required={key === "name"} maxLength={clientLimits[key]}
            value={draft[key]} readOnly={pending}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
        </label>
      ))}
      <label>Internal notes
        <textarea name="notes" rows={4} maxLength={clientLimits.notes} value={draft.notes}
          readOnly={pending} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
      </label>
      <label>Website<input name="website" type="url" inputMode="url" placeholder="https://example.com" maxLength={2048} value={draft.website} readOnly={pending} onChange={(event) => setDraft({ ...draft, website: event.target.value })} /></label>
      <label>Key contacts, including founder <small>One per line: name | role | email | phone</small>
        <textarea name="contacts" rows={4} maxLength={10000} value={draft.contacts} readOnly={pending} onChange={(event) => setDraft({ ...draft, contacts: event.target.value })} />
      </label>
      <label>Social handles <small>One per line: platform | handle</small>
        <textarea name="social_handles" rows={3} maxLength={6000} value={draft.social_handles} readOnly={pending} onChange={(event) => setDraft({ ...draft, social_handles: event.target.value })} />
      </label>
      <label>Approved public links <small>One per line: label | HTTPS URL</small>
        <textarea name="public_links" rows={3} maxLength={10000} value={draft.public_links} readOnly={pending} onChange={(event) => setDraft({ ...draft, public_links: event.target.value })} />
      </label>
      <label>Brand instructions<textarea name="brand_instructions" rows={4} maxLength={8000} value={draft.brand_instructions} readOnly={pending} onChange={(event) => setDraft({ ...draft, brand_instructions: event.target.value })} /></label>
      <label>Brand dos and don’ts<textarea name="brand_dos_donts" rows={4} maxLength={8000} value={draft.brand_dos_donts} readOnly={pending} onChange={(event) => setDraft({ ...draft, brand_dos_donts: event.target.value })} /></label>
      <label>Servicing notes<textarea name="servicing_notes" rows={4} maxLength={8000} value={draft.servicing_notes} readOnly={pending} onChange={(event) => setDraft({ ...draft, servicing_notes: event.target.value })} /></label>
      {error && <p role="alert">{error}</p>}
      <div>
        <button className="eba-clients__primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save client"}</button>
        <Link href={cancel}>Cancel</Link>
      </div>
    </form>
  );
}

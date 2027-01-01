"use client";

import { useActionState } from "react";
import { departments } from "../../../lib/staff-access/model";
import { grantClientAccess, revokeClientAccess } from "./actions";

type StaffOption = { user_id: string; display_name: string; role: string; departments: string[] };
type Grant = { id: string; user_id: string | null; department: string | null; can_edit: boolean };

function GrantForm({ clientId, options }: { clientId: string; options: StaffOption[] }) {
  const [state, action, pending] = useActionState(grantClientAccess.bind(null, clientId), null);
  return <form action={action} className="eba-client-reference__grant-form">
    <label>Person<select name="user_id" defaultValue=""><option value="">Choose a person</option>{options.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name} · {person.role.toUpperCase()}{person.departments.length ? ` · ${person.departments.join(", ")}` : ""}</option>)}</select></label>
    <span>or</span>
    <label>Department<select name="department" defaultValue=""><option value="">Choose a department</option>{Object.entries(departments).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="eba-client-reference__edit-check"><input type="checkbox" name="can_edit" value="yes" /> Allow editing</label>
    <button type="submit" disabled={pending}>{pending ? "Saving…" : "Grant access"}</button>
    {state?.error && <p role="alert">{state.error}</p>}{state?.message && <p role="status">{state.message}</p>}
  </form>;
}

export function ClientReferenceAccess({ clientId, options, grants, hodVisible }: { clientId: string; options: StaffOption[]; grants: Grant[]; hodVisible: boolean }) {
  const names = new Map(options.map((person) => [person.user_id, person.display_name]));
  return <section className="eba-client-reference__access" aria-labelledby="client-reference-access-title">
    <h3 id="client-reference-access-title">Internal access</h3><p>{hodVisible ? "Active HODs have view access. Editing requires a separate grant." : "HODs require an individual or department grant."}</p>
    {grants.length ? <ul>{grants.map((grant) => <li key={grant.id}>
      <span>{grant.user_id ? names.get(grant.user_id) ?? "Staff member" : departments[grant.department as keyof typeof departments] ?? grant.department}</span>
      <span>{grant.can_edit ? "Can edit" : "View only"}</span>
      <form action={revokeClientAccess.bind(null, clientId, grant.id)}><button type="submit">Remove access</button></form>
    </li>)}</ul> : <p>No additional individual or department grants.</p>}
    <GrantForm clientId={clientId} options={options} />
  </section>;
}

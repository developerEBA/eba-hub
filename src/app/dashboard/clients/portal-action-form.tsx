"use client";

import { useActionState, type ReactNode } from "react";
import { managePortal } from "./portal-actions";

export function PortalActionForm({ clientId, operation, label, children }: {
  clientId: string;
  operation: string;
  label: string;
  children: ReactNode;
}) {
  const [state, action, pending] = useActionState(managePortal.bind(null, clientId, operation), null);

  return (
    <form className="eba-client-management__form" action={action}>
      {children}
      <button className="eba-clients__primary" type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
      {state && <p role="status">{state.message}</p>}
    </form>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApprovalRequestFields, type ApprovalDepartment } from "../approvals/request-fields";

export function EmployeeRequestForm({ departments, onSubmitted }: {
  departments: ApprovalDepartment[];
  onSubmitted?: () => void;
}) {
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formVersion, setFormVersion] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const formElement = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      requestId.current ??= crypto.randomUUID();
      const form = new FormData(formElement);
      form.set("requestId", requestId.current);
      const response = await fetch("/dashboard/requests/api", { method: "POST", body: form, credentials: "same-origin" });
      const result = await response.json();
      if (!response.ok) throw Error(result.error ?? "Request could not be submitted.");
      formElement.reset();
      setFormVersion(previous => previous + 1);
      requestId.current = null;
      onSubmitted?.();
      router.push("/dashboard/requests?request=" + result.id);
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Request could not be submitted. Retry."); }
    finally { setBusy(false); }
  }

  return <form className="eba-hod-request" onSubmit={submit}>
    <ApprovalRequestFields key={formVersion} departments={departments} sender="employee" busy={busy} />
    {error && <p role="alert">{error}</p>}
    <button type="submit" disabled={busy || departments.length === 0}>{busy ? "Submitting…" : "Submit request"}</button>
  </form>;
}

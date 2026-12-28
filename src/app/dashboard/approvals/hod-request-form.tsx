"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApprovalRequestFields, type ApprovalDepartment } from "./request-fields";

export function HodRequestForm({ departments, onSubmitted, sender = "hod" }: {
  departments: ApprovalDepartment[];
  sender?: "hod" | "admin";
  onSubmitted?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const [formVersion, setFormVersion] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending)return;
    const formElement = event.currentTarget;
    setPending(true); setMessage("");
    try {
      requestId.current ??= crypto.randomUUID();
      const form = new FormData(formElement);
      form.set("requestId", requestId.current);
      const response = await fetch("/dashboard/approvals/api", { method: "POST", body: form, credentials: "same-origin" });
      const result = await response.json();
      if(!response.ok)throw Error(result.error ?? "Request could not be submitted.");
      formElement.reset();
      setFormVersion(previous => previous + 1);
      requestId.current = null;
      onSubmitted?.();
      router.push("/dashboard/approvals?view=own&request=" + result.id);
      router.refresh();
    } catch(error) { setMessage(error instanceof Error ? error.message : "Request could not be submitted. Retry."); }
    finally { setPending(false); }
  }

  return <form className="eba-hod-request" onSubmit={submit}>
    <ApprovalRequestFields key={formVersion} departments={departments} sender={sender} busy={pending} />
    {message && <p role="alert">{message}</p>}
    <button type="submit" disabled={pending || departments.length===0}>{pending?"Submitting…":"Submit request"}</button>
  </form>;
}

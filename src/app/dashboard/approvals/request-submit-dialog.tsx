"use client";

import { useEffect, useRef, useState } from "react";
import { EmployeeRequestForm } from "../requests/request-form";
import { HodRequestForm } from "./hod-request-form";

type Department = { id: string; label: string };

export function RequestSubmitDialog({ label, mode, departments }: {
  label: string;
  mode: "employee" | "hod" | "admin";
  departments: Department[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [success, setSuccess] = useState(false);
  const [fading, setFading] = useState(false);
  const [toastVersion, setToastVersion] = useState(0);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    if (!success) return;
    const fade = window.setTimeout(() => setFading(true), 9_700);
    const dismiss = window.setTimeout(() => setSuccess(false), 10_000);
    return () => { window.clearTimeout(fade); window.clearTimeout(dismiss); };
  }, [success, toastVersion]);
  function submitted() {
    setSuccess(true);
    setFading(false);
    setToastVersion((version) => version + 1);
    setOpen(false);
  }
  return <>
    <button type="button" className="eba-approvals__new-request" onClick={() => setOpen(true)}>{label}</button>
    {success && <div className="eba-approvals__toast" data-state={fading ? "exiting" : "visible"} role="status" aria-live="polite">
      <span className="eba-approvals__toast-check" aria-hidden="true">✓</span>
      <span>Request submitted successfully.</span>
      <button type="button" aria-label="Dismiss notification" onClick={() => setSuccess(false)}>×</button>
    </div>}
    <dialog ref={ref} className="eba-approvals__submit-dialog" aria-label="New approval request"
      onClose={() => setOpen(false)} onCancel={(event) => { event.preventDefault(); setOpen(false); }}>
      <header><div><p className="eba-approvals__eyebrow">Approvals</p><h2>New request</h2></div>
        <button type="button" aria-label="Close new request" onClick={() => setOpen(false)}>×</button></header>
      {mode === "employee"
        ? <EmployeeRequestForm departments={departments} onSubmitted={submitted} />
        : <HodRequestForm departments={departments} sender={mode === "admin" ? "admin" : "hod"} onSubmitted={submitted} />}
    </dialog>
  </>;
}

"use client";
import { useId, useRef, useState } from "react";
import { allListened, receiptState, type MessageReceipt } from "./message-receipts";

const clock = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const format = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? clock.format(new Date(value)) : "Not yet";
export function MessageReceiptInfo({ rows, group, voice, known }: { rows: MessageReceipt[]; group: boolean; voice: boolean; known: boolean }) {
  const state = receiptState(rows);
  const listened = voice && allListened(rows);
  const [opened, setOpened] = useState(false);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const label = !known ? "Checking delivery" : rows.length === 0 ? "Sent · delivery not confirmed" : listened ? (group ? "Listened by all recipients" : "Listened") : state === "read" ? (group ? "Read by all recipients" : "Read") : state === "delivered" ? (group ? "Delivered to all recipients" : "Delivered") : "Sent";
  return <div className="eba-receipt-wrap">
    <button type="button" className="eba-receipt-receipt" data-state={listened ? "listened" : state} aria-label={label + "; message info"} title={label}
      aria-expanded={opened} aria-controls={id} onClick={() => { dialog.current?.showModal(); setOpened(true); }}>
      <span aria-hidden="true">{!known ? "…" : state === "sent" ? "✓" : "✓✓"}{listened ? " 🎙" : ""}</span>
    </button>
    <dialog ref={dialog} className="eba-receipt-info" id={id} aria-labelledby={id + "-title"} aria-describedby={id + "-summary"} onClose={() => setOpened(false)}>
      <header className="eba-receipt-header">
        <h2 id={id + "-title"}>Message info</h2>
        <button className="eba-receipt-close" type="button" aria-label="Close message info" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <p id={id + "-summary"} className="eba-receipt-summary">{label}{group && known && rows.length > 0 ? ` · ${rows.length} recipient${rows.length === 1 ? "" : "s"}` : ""}</p>
      {!known ? <p className="eba-receipt-empty">Checking delivery…</p> : rows.length === 0 ? <p className="eba-receipt-empty">Delivery has not been confirmed for this message.</p> : <div className="eba-receipt-recipients" role="list">{rows.map((row,index) => <div className="eba-receipt-recipient" role="listitem" key={row.recipient_id ?? index}>
        <strong>{row.available ? row.recipient_name ?? "Recipient" : "Former or unavailable recipient"}</strong>
        {row.available && <dl><div><dt>Delivered</dt><dd>{format(row.delivered_at)}</dd></div><div><dt>Read</dt><dd>{format(row.read_at)}</dd></div>{voice && <div><dt>Listened</dt><dd>{format(row.listened_at)}</dd></div>}</dl>}
      </div>)}</div>}
      {group && known && rows.length > 0 && <small className="eba-receipt-note">Recipients are recorded when the message is sent.</small>}
    </dialog>
  </div>;
}

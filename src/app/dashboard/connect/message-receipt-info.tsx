"use client";
import { useId, useRef, useState } from "react";
import { allListened, receiptState, type MessageReceipt } from "./message-receipts";
import styles from "./message-receipt-info.module.css";

const clock = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const format = (value: string | null) => value ? clock.format(new Date(value)) : "—";
export function MessageReceiptInfo({ rows, group, voice, known }: { rows: MessageReceipt[]; group: boolean; voice: boolean; known: boolean }) {
  const state = receiptState(rows);
  const listened = voice && allListened(rows);
  const [opened, setOpened] = useState(false);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const label = !known ? "Checking delivery" : rows.length === 0 ? "Sent · delivery not confirmed" : listened ? (group ? "Listened by all recipients" : "Listened") : state === "read" ? (group ? "Read by all recipients" : "Read") : state === "delivered" ? (group ? "Delivered to all recipients" : "Delivered") : "Sent";
  return <div className={styles.wrap}>
    <button type="button" className={styles.receipt} data-state={listened ? "listened" : state} aria-label={label + "; message info"} title={label}
      aria-expanded={opened} aria-controls={id} onClick={() => { dialog.current?.showModal(); setOpened(true); }}>
      <span aria-hidden="true">{!known ? "…" : state === "sent" ? "✓" : "✓✓"}{listened ? " 🎙" : ""}</span>
    </button>
    <dialog ref={dialog} className={styles.info} id={id} aria-label="Message info" onClose={() => setOpened(false)}>
      <strong>Message info</strong>
      <small>Receipts reflect the recipients at send time.</small>
      {!known ? <p>Checking delivery…</p> : rows.length === 0 ? <p>Delivery has not been confirmed for this message.</p> : <ul>{rows.map((row,index) => <li key={row.recipient_id ?? index}>
        <strong>{row.available ? row.recipient_name ?? "Recipient" : "Former or unavailable recipient"}</strong>
        {row.available && <dl><div><dt>Delivered</dt><dd>{format(row.delivered_at)}</dd></div><div><dt>Read</dt><dd>{format(row.read_at)}</dd></div>{voice && <div><dt>Listened</dt><dd>{format(row.listened_at)}</dd></div>}</dl>}
      </li>)}</ul>}
      <button type="button" onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </div>;
}

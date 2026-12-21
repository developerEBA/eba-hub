"use client";
import { useEffect, useState } from "react";
import type { GoogleStatus } from "../../../lib/google-organizer/server";

const labels = { setup_required: "Setup required", unavailable: "Status unavailable", disconnected: "Disconnected", connected: "Connected", revoked: "Reconnect required", verification_failed: "Unable to verify access" };
async function readStatus(signal?: AbortSignal): Promise<GoogleStatus> {
  try {
    const response = await fetch("/api/google/status", { cache: "no-store", signal });
    if (!response.ok) return { state: "unavailable", email: null, meetSupported: null, verifiedAt: null, revocationFailed: false, diagnosticCode: response.status === 403 ? "GOOGLE_STATUS_FORBIDDEN" : "GOOGLE_STATUS_REQUEST_FAILED" };
    const status = await response.json() as GoogleStatus;
    if (!status || !["setup_required", "unavailable", "disconnected", "connected", "revoked", "verification_failed"].includes(status.state)) {
      return { state: "unavailable", email: null, meetSupported: null, verifiedAt: null, revocationFailed: false, diagnosticCode: "GOOGLE_STATUS_INVALID_RESPONSE" };
    }
    return status;
  } catch {
    return { state: "unavailable", email: null, meetSupported: null, verifiedAt: null, revocationFailed: false, diagnosticCode: "GOOGLE_STATUS_REQUEST_FAILED" };
  }
}
export function GoogleConnectionCard({ role, message }: { role: "CEO" | "Admin"; message?: string }) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void readStatus(controller.signal).then(value => {
      if (!controller.signal.aborted) { setStatus(value); setChecking(false); }
    });
    return () => controller.abort();
  }, []);
  const connected = status?.state === "connected";
  const organizerAccount = status?.email ?? (checking ? "Checking account…" : status?.state === "disconnected" ? "No account connected" : status?.state === "setup_required" ? "Workspace setup required" : "Account unavailable");
  const verifiedAt = status?.verifiedAt
    ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(status.verifiedAt))
    : "Not yet verified";
  return <article className="eba-google" aria-labelledby="google-title">
    <header><span className="eba-google__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 9h18M8 13h3v3H8z"/></svg></span><div><h2 id="google-title">Google Calendar &amp; Meet</h2><p>{organizerAccount}</p></div>
      <span className="eba-google__status" data-state={checking ? "checking" : status?.state ?? "unavailable"} data-connected={connected && !checking} role="status">{checking ? "Checking" : status ? labels[status.state] : "Status unavailable"}</span>
    </header>
    {message && <p className="eba-google__notice" role="status">{message}</p>}
    <dl><div><dt>Meet conferencing</dt><dd>{checking ? "Checking…" : connected ? status.meetSupported ? "Available" : "Unavailable on this calendar" : "Not verified"}</dd></div>
      <div><dt>Last verified</dt><dd>{verifiedAt}</dd></div></dl>
    {status?.state === "setup_required" && <p className="eba-google__message" role="status">Google Calendar is not ready to connect. Workspace setup needs attention.</p>}
    {status?.state === "unavailable" && <p className="eba-google__message" role="status">Connection status is temporarily unavailable. Refresh status to try again.</p>}
    {status?.state === "verification_failed" && <p className="eba-google__message" role="status">Google access could not be verified. Reconnect to restore meeting features.</p>}
    {status?.state === "revoked" && <p className="eba-google__message" role="status">Google access has expired or was revoked. Reconnect the organizer account.</p>}
    {status?.revocationFailed && <p className="eba-google__message" role="status">EBA Hub stopped using this connection, but Google did not confirm removal. Remove EBA Hub from the Google account’s connected apps to revoke it fully.</p>}
    <details className="eba-google__details"><summary>Recording requirements</summary><p>Recording requires an eligible host or co-host to join from the web. Availability depends on the organizer’s settings; authorization alone does not guarantee a recording.</p></details>
    <details className="eba-google__details"><summary>Required participants</summary><p>Meetings created by this organizer invite active verified CEOs, Admins, and the assigned Communications HOD. Events hosted elsewhere are not imported or changed; the external organizer must invite them.</p></details>
    <footer>
      {role === "Admin" ? <><form action="/api/google/connect" method="post" onSubmit={() => setPending(true)}><button className="eba-google__primary" disabled={pending || checking || status?.state === "setup_required"}>{pending ? "Please wait…" : status?.email ? "Reconnect" : "Connect"}</button></form>
        <form action="/api/google/disconnect" method="post" onSubmit={(event) => { if(!window.confirm("Disconnect the Google organizer account? Existing scheduled meetings remain, but Google Calendar and Meet syncing will stop.")){event.preventDefault();return;} setPending(true); }}><button disabled={pending || checking || (!status?.email && status?.state !== "setup_required")} type="submit">Disconnect</button></form></> : <p className="eba-google__management-note">Connection management is available to Admins.</p>}
      <button type="button" disabled={checking || pending} onClick={() => { setChecking(true); void readStatus().then(setStatus).finally(() => setChecking(false)); }}>Refresh status</button>
    </footer>
  </article>;
}

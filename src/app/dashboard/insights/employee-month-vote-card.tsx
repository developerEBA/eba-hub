"use client";

import { useCallback, useEffect, useState } from "react";
import { OverviewCard } from "../overview-card";

type Candidate = { user_id: string; display_name: string };
type Payload = { period: string; candidates: Candidate[]; submitted: boolean };

export function EmployeeMonthVoteCard() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/dashboard/insights/employee-month-ballot", { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      setPayload(await response.json() as Payload);
      setError(false);
    } catch { setError(true); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void refresh(),0); return () => window.clearTimeout(timer); }, [refresh]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/dashboard/insights/employee-month-ballot", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nominee: selected }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Your nomination could not be saved.");
      setMessage(result.saved ? "Your nomination was recorded." : "You have already nominated someone this month.");
      setConfirming(false);
      await refresh();
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : "Your nomination could not be saved."); }
    finally { setBusy(false); }
  }

  return <OverviewCard title="Employee of the Month nominations">
    {error ? <p role="status">Nominations are temporarily unavailable. Try again later.</p>
      : !payload ? <p role="status">Loading eligible colleagues…</p>
      : payload.submitted ? <p role="status">Your nomination for {payload.period} has been submitted.</p>
      : !payload.candidates.length ? <p>No eligible Employees are available to nominate this month.</p>
      : <form className="eba-employee-month-vote" onSubmit={submit}>
        <p>Choose one eligible Employee across departments for {payload.period}.</p>
        <label>Search colleagues<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setConfirming(false); }} placeholder="Search names" /></label>
        <label>Nominee<select value={selected} onChange={(event) => { setSelected(event.target.value); setConfirming(false); }} required>
          <option value="">Choose a colleague</option>{payload.candidates.filter((candidate) => candidate.display_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).map((candidate) => <option key={candidate.user_id} value={candidate.user_id}>{candidate.display_name}</option>)}
        </select></label>
        {search.trim() && <p>Matching names: {payload.candidates.filter((candidate) => candidate.display_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).slice(0,5).map((candidate) => candidate.display_name).join(", ") || "No matches"}</p>}
        {confirming && <p role="status">Confirm your nomination of {payload.candidates.find((candidate) => candidate.user_id === selected)?.display_name} for {payload.period}?</p>}
        {confirming ? <><button type="submit" disabled={busy || !selected}>{busy ? "Saving…" : "Confirm nomination"}</button><button type="button" disabled={busy} onClick={() => setConfirming(false)}>Change selection</button></>
          : <button type="submit" disabled={busy || !selected}>Review nomination</button>}
        {message && <p role="status">{message}</p>}
      </form>}
  </OverviewCard>;
}

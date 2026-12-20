"use client";

import { useCallback, useEffect, useState } from "react";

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
  useEffect(() => { const timer = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(timer); }, [refresh]);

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

  const candidates = payload?.candidates.filter((candidate) => candidate.display_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())) ?? [];
  return <section className="eba-employee-month-vote" aria-labelledby="employee-month-vote-title">
    <header><div><p className="recognition-kicker">Your monthly nomination</p><h2 id="employee-month-vote-title">Recognize a colleague</h2><p>Choose one eligible Employee for {payload?.period ?? "this month"}.</p></div></header>
    {error ? <p role="status">Nominations are temporarily unavailable. Try again later.</p>
      : !payload ? <p role="status">Loading eligible colleagues…</p>
        : payload.submitted ? <p className="eba-employee-month-vote__submitted" role="status">Your nomination for {payload.period} has been submitted.</p>
          : !payload.candidates.length ? <p>No eligible Employees are available to nominate this month.</p>
            : <form className="eba-employee-month-vote__form" onSubmit={submit}>
              <label className="eba-employee-month-vote__search">Search colleagues<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setConfirming(false); }} placeholder="Search eligible colleagues" /></label>
              <div className="eba-employee-month-vote__candidates" role="radiogroup" aria-label="Employee nomination">
                {candidates.map((candidate) => <label className={selected === candidate.user_id ? "is-selected" : ""} key={candidate.user_id}>
                  <input type="radio" name="employee-month-nominee" value={candidate.user_id} checked={selected === candidate.user_id} onChange={() => { setSelected(candidate.user_id); setConfirming(false); }} />
                  <span className="eba-employee-month-vote__avatar" aria-hidden="true">{candidate.display_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                  <strong>{candidate.display_name}</strong><span className="eba-employee-month-vote__check" aria-hidden="true">✓</span>
                </label>)}
              </div>
              {!candidates.length && <p>No eligible colleagues match that search.</p>}
              {confirming && <p role="status">Confirm your nomination of {payload.candidates.find((candidate) => candidate.user_id === selected)?.display_name} for {payload.period}?</p>}
              {confirming ? <div className="eba-employee-month-vote__actions"><button type="submit" disabled={busy || !selected}>{busy ? "Saving…" : "Confirm nomination"}</button><button type="button" disabled={busy} onClick={() => setConfirming(false)}>Change selection</button></div>
                : <button className="eba-button--primary" type="submit" disabled={busy || !selected}>Review nomination</button>}
              {message && <p role="status">{message}</p>}
            </form>}
  </section>;
}

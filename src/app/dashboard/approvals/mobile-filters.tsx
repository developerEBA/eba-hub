"use client";
import { useRef } from "react";

export function ApprovalMobileFilters({ search, type, tab, view = "all", types }: { search: string; type: string; tab: string; view?: "all" | "own" | "review"; types: Record<string, string> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button className="eba-approvals__mobile-filter-trigger" type="button" onClick={() => dialog.current?.showModal()} aria-label="Open approval filters">Filter</button>
    <dialog className="eba-approvals__mobile-filter-dialog" ref={dialog} aria-labelledby="approval-filter-title">
      <form action="/dashboard/approvals">
        <header><h2 id="approval-filter-title">Filter requests</h2><button type="button" aria-label="Close filters" onClick={() => dialog.current?.close()}>×</button></header>
        <input type="hidden" name="tab" value={tab}/>{view!=="all"&&<input type="hidden" name="view" value={view}/>}
        <label>Search<input name="q" type="search" maxLength={100} defaultValue={search} placeholder="Find a request"/></label>
        <label>Request type<select name="type" defaultValue={type}><option value="">All request types</option>{Object.entries(types).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <footer><button type="button" onClick={() => dialog.current?.close()}>Cancel</button><button type="submit">Apply filters</button></footer>
      </form>
    </dialog>
  </>;
}

"use client";

import { useId, useRef, useState } from "react";

export type ChoiceGroup = { label?: string; options: { value: string; label: string; detail?: string }[] };

export function CompactChoice({ name, label, placeholder, value, groups, onChange, disabled = false }: {
  name: string;
  label: string;
  placeholder: string;
  value: string;
  groups: ChoiceGroup[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState(0);
  const [page, setPage] = useState(0);
  const availableGroups = groups.filter(group => group.options.length);
  const segmented = name === "requestType" && availableGroups.length > 1;
  const visibleGroups = segmented ? availableGroups.slice(activeGroup, activeGroup + 1) : availableGroups;
  const flat = visibleGroups.flatMap(group => group.options.map(option => ({ group: group.label, option })));
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(flat.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = flat.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const pagedGroups: ChoiceGroup[] = [];
  for (const row of pageRows) {
    const previous = pagedGroups.at(-1);
    if (previous && previous.label === row.group) previous.options.push(row.option);
    else pagedGroups.push({label: row.group, options: [row.option]});
  }
  const selected = groups.flatMap(group => group.options).find(option => option.value === value);
  function close() { dialog.current?.close(); }
  return <div className="eba-approval-choice">
    <span id={id + "-label"} className="eba-approval-choice__label">{label}</span>
    <input type="hidden" name={name} value={value} />
    <button ref={trigger} type="button" data-approval-field={name} className="eba-approval-choice__trigger"
      disabled={disabled || !groups.some(group => group.options.length)} aria-labelledby={id + "-label " + id + "-value"}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={id + "-dialog"}
      onClick={() => {
        const selectedGroup = availableGroups.findIndex(group => group.options.some(option => option.value === value));
        setActiveGroup(Math.max(0, selectedGroup));
        const initialIndex = availableGroups.flatMap(group => group.options).findIndex(option => option.value === value);
        setPage(segmented ? 0 : Math.max(0, Math.floor(initialIndex / pageSize)));
        dialog.current?.showModal(); setOpen(true);
      }}>
      <span id={id + "-value"} data-placeholder={!selected}>{selected ? selected.label + (selected.detail ? " · " + selected.detail : "") : placeholder}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </button>
    <dialog ref={dialog} id={id + "-dialog"} className="eba-approval-choice__dialog" aria-labelledby={id + "-heading"}
      onCancel={event => { event.stopPropagation(); }}
      onClose={event => { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }}
      onClick={event => { if (event.target === event.currentTarget) { const box = event.currentTarget.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close(); } }}>
      <header>
        <h3 id={id + "-heading"}>{label === "Send to" ? "Choose an approver" : label === "Department" ? "Choose department" : "Choose approval type"}</h3>
        <button type="button" className="eba-approval-choice__close" aria-label={"Close " + label.toLowerCase()} onClick={close}>×</button>
      </header>
      {segmented && <nav className="eba-approval-choice__segments" aria-label="Approval categories">
        {availableGroups.map((group, index) => <button key={group.label ?? index} type="button" aria-pressed={activeGroup === index}
          onClick={() => { setActiveGroup(index); setPage(0); }}>{index === 0 ? group.label : "General staff"}</button>)}
      </nav>}
      <div className="eba-approval-choice__options">
        {pagedGroups.map((group, index) => <section key={group.label ?? index}
          aria-label={group.label}>
          {!segmented && group.label && <h4>{group.label}</h4>}
          {group.options.map(option => <button key={option.value} type="button" className="eba-approval-choice__option"
            aria-pressed={value === option.value} onClick={() => { onChange(option.value); close(); }}>
            <span><span>{option.label}</span>{option.detail && option.detail !== group.label && <small>{option.detail}</small>}</span>
            {value === option.value && <span className="eba-approval-choice__check" aria-hidden="true">✓</span>}
          </button>)}
        </section>)}
      </div>
      {pageCount > 1 && <footer className="eba-approval-choice__pages" aria-label="More options">
        <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>‹ Previous</button>
        <span aria-live="polite">{currentPage + 1} of {pageCount}</span>
        <button type="button" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next ›</button>
      </footer>}
    </dialog>
  </div>;
}

// Custom controls retain exact form names; validate missing picks before any
// network request, while native title/date/file validation stays intact.
export function requiredApprovalChoice(form: FormData) {
  for (const [name, message] of [
    ["department", "Choose a department."],
    ["requestType", "Choose an approval type."],
    ["assignedReviewerId", "Choose who should approve this request."],
  ]) {
    const value = form.get(name);
    if (typeof value !== "string" || !value.trim()) return { name, message };
  }
  return null;
}

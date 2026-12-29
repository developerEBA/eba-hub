"use client";

import { useState } from "react";
import type { Directory, Meeting } from "./model";

export function ImportedParticipantEditor({ meeting, directory, userId, pending, onCancel, onSave }: {
  meeting: Meeting; directory: Directory; userId: string; pending: boolean;
  onCancel: () => void; onSave: (add: string[], remove: string[]) => void;
}) {
  const required = new Set([userId, ...directory.requiredParticipants.map(person=>person.user_id)]);
  const people = directory.people.filter(person=>!required.has(person.user_id));
  const invited = new Set(meeting.attendee_ids);
  const [selected,setSelected] = useState(() => new Set(people.filter(person=>invited.has(person.user_id)).map(person=>person.user_id)));
  const add = people.filter(person=>selected.has(person.user_id) && !invited.has(person.user_id)).map(person=>person.user_id);
  const remove = people.filter(person=>!selected.has(person.user_id) && invited.has(person.user_id)).map(person=>person.user_id);
  return <form className="cal-form cal-participant-editor" onSubmit={event=>{event.preventDefault();onSave(add,remove);}}>
    <p className="cal-participant-editor__intro">Choose who should attend this occurrence. Its date, time and Google Meet link will stay the same. Required participants and other existing guests stay invited.</p>
    <fieldset className="cal-attendees" disabled={pending || !directory.ready}>
      <legend>Additional participants</legend>
      {people.length ? <div className="cal-participant-editor__list">
        {people.map(person=><label key={person.user_id}>
          <input type="checkbox" checked={selected.has(person.user_id)} onChange={event=>{
            const checked=event.currentTarget.checked;
            setSelected(previous=>{const next=new Set(previous);if(checked)next.add(person.user_id);else next.delete(person.user_id);return next;});
          }}/>
          <span>{person.display_name}<small>{person.role==="hod"?"HOD":person.role==="staff"?"Employee":person.role==="admin"?"Admin":"CEO"}</small></span>
          {invited.has(person.user_id) && <small className="cal-participant-editor__existing">Invited</small>}
        </label>)}
      </div> : <p>{directory.ready?"No optional eligible staff accounts are available yet.":"Staff directory could not load. Refresh and try again."}</p>}
    </fieldset>
    <p className="cal-participant-editor__summary" aria-live="polite">{add.length || remove.length ? `${add.length} to add · ${remove.length} to remove` : "No changes selected."}</p>
    <footer className="cal-form__footer">
      <button type="button" disabled={pending} onClick={onCancel}>Back</button>
      <button type="submit" className="cal-primary" disabled={pending || !directory.ready || (!add.length && !remove.length)}>{pending?"Saving…":"Save & notify"}</button>
    </footer>
  </form>;
}

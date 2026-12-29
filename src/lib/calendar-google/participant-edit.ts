import { incomingEvent } from "./import-model";
import type { GoogleEvent } from "./provider";
import type { Meeting } from "../../app/dashboard/calendar/model";

/** The attendee array is replaced by Google, so keep every unselected guest
 * (including external guests, rooms, and their existing response metadata). */
export function importedParticipantPatch(event: GoogleEvent, ownerEmail: string, addEmails: string[], removeEmails: string[]) {
  const incoming = incomingEvent(event, ownerEmail);
  if (!incoming || "cancelled" in incoming || !event.etag || event.attendeesOmitted) {
    throw new Error("Google meeting is unavailable or its guest list is incomplete. Refresh and try again.");
  }
  const owners = ownerEmail.toLowerCase();
  const additions = new Set(addEmails.map(e => e.toLowerCase()));
  const removals = new Set(removeEmails.map(e => e.toLowerCase()));
  if (additions.has(owners) || removals.has(owners) || Array.from(additions).some(e => removals.has(e))) {
    throw new Error("The organizer and protected participants cannot be changed.");
  }
  const current = event.attendees ?? [];
  if (current.some(a => !a || typeof a.email !== "string" || !a.email)) throw new Error("Google returned an incomplete guest list.");
  if (current.some(a => additions.has(a.email.toLowerCase()) && a.responseStatus === "declined")) {
    throw new Error("A selected participant already declined the Google invitation. Ask them to respond to their existing invitation.");
  }
  const existing = new Set(current.map(a => a.email.toLowerCase()));
  const guests = current.filter(a => !removals.has(a.email.toLowerCase()));
  const missing = Array.from(additions).filter(e => !existing.has(e));
  const attendees = [...guests, ...missing.map(email => ({ email, responseStatus: "needsAction" }))];
  if (attendees.length > 100) throw new Error("This meeting exceeds the 100-participant limit.");
  return { attendees, changed: missing.length > 0 || guests.length !== current.length };
}

/** Do not patch against a moved, recreated or externally renamed occurrence. */
export function importedEventMatchesMeeting(event: GoogleEvent, email: string, meeting: Meeting, providerEventId: string) {
  const incoming = incomingEvent(event, email);
  return Boolean(event.id === providerEventId && incoming && !("cancelled" in incoming)
    && Date.parse(incoming.start) === Date.parse(meeting.starts_at)
    && Date.parse(incoming.end) === Date.parse(meeting.ends_at)
    && incoming.title === meeting.title && (incoming.agenda ?? null) === (meeting.agenda ?? null)
    && incoming.url === (meeting.join_url ?? null)
    && Date.parse(incoming.end) > Date.now());
}

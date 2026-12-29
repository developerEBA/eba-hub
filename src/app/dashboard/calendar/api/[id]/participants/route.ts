import { calendarAdmin, calendarAuth, calendarHeaders, findMeeting, loadDirectory } from "../../../server";
import { uuidPattern } from "../../../model";
import { CalendarGoogleProvider, GoogleHttpError } from "../../../../../../lib/calendar-google/provider";
import { organizerAccess } from "../../../../../../lib/google-organizer/server";
import { incomingEvent } from "../../../../../../lib/calendar-google/import-model";
import { importedEventMatchesMeeting, importedParticipantPatch } from "../../../../../../lib/calendar-google/participant-edit";

const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: calendarHeaders });
const ids = (value:unknown): value is string[] => Array.isArray(value) && value.length <= 100
  && value.every(id => typeof id === "string" && uuidPattern.test(id)) && new Set(value).size === value.length;
const canEditImported = (role:string) => role === "Admin" || role === "CEO";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Forbidden." }, 403);
  const auth = await calendarAuth();
  if (!auth) return reply({ error: "Sign in again." }, 401);
  if (!canEditImported(auth.role)) return reply({ error: "Only the verified meeting organizer can edit these participants." }, 403);
  const { id } = await params;
  if (!uuidPattern.test(id)) return reply({ error: "Meeting unavailable." }, 404);
  let body: { version: number; add: string[]; remove: string[] };
  try {
    if (Number(request.headers.get("content-length")) > 12000) throw Error();
    const raw = await request.text();
    if (raw.length > 12000) throw Error();
    const parsed = JSON.parse(raw);
    if (!parsed || !Number.isSafeInteger(parsed.version) || parsed.version < 1 || !ids(parsed.add) || !ids(parsed.remove)
      || parsed.add.length + parsed.remove.length > 100 || parsed.add.some((id:string)=>parsed.remove.includes(id))) throw Error();
    body = parsed;
  } catch { return reply({ error: "Select valid participants and refresh the meeting." }, 400); }
  const found = await findMeeting(auth.client, auth.user.id, id, auth.role);
  if (found.error) return reply({ error: "Meeting unavailable. Try again later." }, 503);
  const meeting = found.data;
  if (!meeting || meeting.organizer_id !== auth.user.id || meeting.source !== "google") return reply({ error: "Meeting unavailable or you are not its organizer." }, 404);
  if (meeting.version !== body.version || meeting.status !== "scheduled" || Date.parse(meeting.ends_at) <= Date.now() || meeting.joining_closed_at) {
    return reply({ error: "This meeting has changed or ended. Refresh it before editing participants." }, 409);
  }
  const changes = [...body.add, ...body.remove];
  if (!changes.length) return reply({ id, message: "No participant changes." });
  const db = calendarAdmin(), email = process.env.GOOGLE_ORGANIZER_EMAIL, ownerEmail = process.env.GOOGLE_IMPORT_OWNER_EMAIL?.trim();
  if (!db || !email) return reply({ error: "The Google organizer connection is unavailable." }, 503);
  const directory = await loadDirectory(auth.role);
  if (!directory.ready) return reply({ error: "Staff directory is unavailable. Try again later." }, 503);
  const protectedIds = new Set([auth.user.id, ...directory.requiredParticipants.map(p => p.user_id)]);
  const selectable = new Set(directory.people.map(p => p.user_id));
  if (changes.some(person => !selectable.has(person) || protectedIds.has(person))) return reply({ error: "Only eligible optional participants may be changed." }, 400);
  if (body.add.some(person => meeting.attendee_ids.includes(person)) || body.remove.some(person => !meeting.attendee_ids.includes(person))) {
    return reply({ error: "The participant list has changed. Refresh the meeting." }, 409);
  }
  const deadline = Date.now() + 25000;
  let lease: string | undefined, page: string | null = null, confirmed = false, attempted = false;
  const control = async (action: string, data: Record<string, unknown> = {}) => {
    const result = await db.rpc("calendar_google_import", { p_action: action, p_email: email, p_data: { ...data, ...(ownerEmail ? { owner_email: ownerEmail } : {}) } })
      .abortSignal(AbortSignal.timeout(Math.max(1, Math.min(3000, deadline - Date.now()))));
    if (result.error) throw Error("Import unavailable");
    return result.data;
  };
  try {
    // Import-owner mapping is tied to current successful OAuth proof, not a
    // role, an email supplied by the browser, or a guessed Google event ID.
    const owner = await db.rpc("calendar_google_import_owner", { p_email: email, p_owner_email: ownerEmail || null });
    if (owner.error || owner.data !== auth.user.id) return reply({ error: "Only the connected Google Calendar owner can change these invitations." }, 403);
    const claim = await control("claim");
    if (!claim?.lease) return reply({ error: "Calendar is syncing. Please try again in a moment." }, 409);
    lease = claim.lease;
    page = claim.page ?? null;
    // The same lease serializes manual imports and the scheduled importer.
    // Pin the OAuth connection version/owner: reconnecting must never allow a
    // stale request to act under a different organizer authorization.
    const importState = await db.from("calendar_google_import_state").select("owner_id,email,connection_version,lease,lease_until")
      .eq("singleton",true).maybeSingle();
    const leaseState = importState.data;
    if (importState.error || !leaseState || leaseState.owner_id !== auth.user.id || leaseState.email !== email || leaseState.lease !== lease
      || !Number.isSafeInteger(leaseState.connection_version) || Date.parse(leaseState.lease_until) <= Date.now()) {
      return reply({ error: "The Google organizer connection changed. Refresh and try again." }, 409);
    }
    const current = await db.from("calendar_occurrences").select("id,organizer_id,source,status,version,ends_at,joining_closed_at,provider_calendar_id,provider_event_id")
      .eq("id", id).maybeSingle();
    const row = current.data;
    if (current.error || !row || row.organizer_id !== auth.user.id || row.source !== "google" || row.status !== "scheduled"
      || row.version !== body.version || row.joining_closed_at || Date.parse(row.ends_at) <= Date.now()
      || row.provider_calendar_id !== email || typeof row.provider_event_id !== "string" || !row.provider_event_id) {
      return reply({ error: "Meeting changed or belongs to a different calendar. Refresh it." }, 409);
    }
    const [people, required] = await Promise.all([db.rpc("calendar_google_people", { p_ids: changes }), db.rpc("calendar_required_participant_emails")]);
    if (people.error || required.error || !Array.isArray(people.data) || !Array.isArray(required.data)) return reply({ error: "Staff directory is unavailable." }, 503);
    const mapping = new Map<string, string>();
    for (const person of people.data) {
      if (typeof person.user_id !== "string" || typeof person.email !== "string" || !/^[^@\s]+@enibrand\.com$/i.test(person.email)) return reply({ error: "An invitation account is unavailable." }, 409);
      mapping.set(person.user_id, person.email.toLowerCase());
    }
    const requiredEmails = new Set(required.data.map((value:unknown)=>typeof value === "string" ? value.toLowerCase() : ""));
    if (changes.some(person => !mapping.has(person) || requiredEmails.has(mapping.get(person)!) || mapping.get(person) === email.toLowerCase())
      || new Set(mapping.values()).size !== changes.length) return reply({ error: "A selected participant is now ineligible or required. Refresh the meeting." }, 409);
    const additions = body.add.map(person=>mapping.get(person)!);
    const removals = body.remove.map(person=>mapping.get(person)!);
    const provider = new CalendarGoogleProvider(async () => {
      const access = await organizerAccess();
      if (access.version !== leaseState.connection_version || Date.now() >= Date.parse(leaseState.lease_until)) throw Error("Organizer connection changed");
      return access.accessToken;
    }, deadline - 4000);
    const event = await provider.getEvent(row.provider_event_id);
    if (!event || !importedEventMatchesMeeting(event,email,meeting,row.provider_event_id)) {
      return reply({ error: "The Google meeting changed. Refresh Calendar before editing." }, 409);
    }
    let patch;
    try { patch = importedParticipantPatch(event,email,additions,removals); }
    catch (error) { return reply({ error: error instanceof Error ? error.message : "Google guests could not be loaded." }, 409); }
    let updated = event;
    if (patch.changed) {
      attempted = true;
      // Only attendees are sent; no time, title, recurrence or conference
      // fields. ETag prevents overwriting an intervening change in Google.
      updated = await provider.patchEvent(event.id,event.etag!,{ attendees:patch.attendees });
    }
    const actual = incomingEvent(updated,email);
    const actualGuests = new Set((updated.attendees ?? []).map(a=>a.email.toLowerCase()));
    if (!actual || "cancelled" in actual || !importedEventMatchesMeeting(updated,email,meeting,row.provider_event_id)
      || updated.attendeesOmitted || additions.some(e=>!actual.attendees.includes(e)) || removals.some(e=>actualGuests.has(e))
      || patch.attendees.some(a=>!actualGuests.has(a.email.toLowerCase()))) {
      return reply({ error: "Google did not confirm the participant list. Refresh the meeting before trying again." }, 409);
    }
    confirmed = true;
    // Record the verified provider state using the existing import contract.
    // No new event, direct table mutation, or recording reconfiguration.
    const result = await control("finish", { lease, events: [{ ...actual, preexisting_attendees: actual.attendees }], page });
    if (!result || typeof result.imported !== "number") throw Error("Import unavailable");
    lease = undefined;
    const saved = await findMeeting(auth.client,auth.user.id,id,auth.role);
    const synchronized = !saved.error && saved.data && body.add.every(person=>saved.data!.attendee_ids.includes(person)) && body.remove.every(person=>!saved.data!.attendee_ids.includes(person));
    return reply({ id, message: synchronized ? "Participants updated. Google Calendar invitation notifications requested." : "Google participants updated. EBA Hub is syncing the invitation list." });
  } catch (error) {
    if (confirmed) return reply({ id, message: "Google participants updated. EBA Hub is syncing the invitation list." });
    if (error instanceof GoogleHttpError && error.status === 412) return reply({ error: "The Google guest list changed. Refresh the meeting and try again." }, 409);
    return reply({ error: attempted ? "Google could not confirm the change. Refresh before retrying to review the current invitation list." : "Google Calendar is temporarily unavailable. Try again later." }, 503);
  } finally {
    if (lease) {
      // Preserve the import cursor on a validation failure; reset only when
      // a provider write may have happened so the next import refreshes it.
      try {
        if (attempted || confirmed) await control("reset",{lease});
        else await control("finish",{lease,events:[],page});
      } catch { /* Lease expires automatically; the worker can recover. */ }
    }
  }
}

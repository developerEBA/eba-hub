import { calendarAuth, calendarHeaders, loadTodayFocusMeetings, setupMessage } from "../../calendar/server";

export async function GET() {
  const auth = await calendarAuth();
  if (!auth) return Response.json({ error: "Sign in with an active, verified company account." }, { status: 401, headers: calendarHeaders });
  const result = await loadTodayFocusMeetings(auth.client, auth.user.id, auth.role);
  if (!result.ready) return Response.json({ error: setupMessage, meetings: [] }, { status: 503, headers: calendarHeaders });
  return Response.json({ meetings: result.meetings }, { headers: calendarHeaders });
}

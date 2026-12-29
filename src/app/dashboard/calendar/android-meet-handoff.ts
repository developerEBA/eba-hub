import { validMeetUrl } from "./meet-model";

const modernMeet = "com.google.android.apps.tachyon";
const classicMeet = "com.google.android.apps.meetings";

export function isAndroidJoin(request: Request) {
  return /android/i.test(request.headers.get("user-agent") ?? "")
    || request.headers.get("sec-ch-ua-platform")?.replace(/"/g, "").toLowerCase() === "android";
}

// Google's verified Meet App Links support both package IDs. Avoid a forced
// store install: Chrome's fallback always returns to the authenticated Hub
// join endpoint, where the meeting and join window are checked again.
export function androidMeetHandoff(request: Request, id: string, meetUrl: string) {
  if (!validMeetUrl(meetUrl)) throw Error("Invalid Meet link");
  const current = new URL(request.url);
  const stage = current.searchParams.get("handoff");
  const code = new URL(meetUrl).pathname.slice(1);
  const next = new URL(`/dashboard/calendar/api/${id}/join`, current.origin);
  next.searchParams.set("handoff", stage === "alternate" ? "manual" : "alternate");
  const packageId = stage === "alternate" ? classicMeet : modernMeet;
  const intent = `intent://meet.google.com/${code}#Intent;scheme=https;action=android.intent.action.VIEW;package=${packageId};S.browser_fallback_url=${encodeURIComponent(next.href)};end`;
  const heading = stage === "manual" ? "Join using your meeting code" : "Ready to join";
  const description = stage === "alternate"
    ? "The first app could not open. Try the other Meet version or use your meeting code."
    : stage === "manual" ? "Open Google Meet on your phone and enter the code below."
      : "Tap to open your installed Google Meet app.";
  const primary = stage === "manual" ? "" : `<a class="primary" href="${intent}" rel="noreferrer">${stage === "alternate" ? "Try another Meet version" : "Open Google Meet"}</a>`;
  // Only the validated meeting URL/code and encoded same-origin fallback enter
  // this document. No meeting title, attendees, account or other private data.
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Join meeting · EBA Hub</title><style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,sans-serif;background:#061e17;color:#f5f7f5}
*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:1rem}
main{width:min(100%,23rem);background:#203b32;border:1px solid #49675b;border-radius:1.15rem;padding:1.25rem;box-shadow:0 16px 45px #0004}
.brand{font-size:.8rem;font-weight:800;letter-spacing:.12em;color:#e9c574}h1{font-size:1.35rem;line-height:1.2;margin:.6rem 0}
p{font-size:.88rem;line-height:1.5;color:#c1d2ca;margin:.5rem 0 1rem}a{color:#e9c574;text-underline-offset:.18em}
.primary{display:block;background:#e9c574;color:#061e17;text-decoration:none;text-align:center;border-radius:.65rem;padding:.8rem;font-weight:750;line-height:1.3;margin:.75rem 0 1rem}
label{display:block;font-size:.75rem;color:#c1d2ca;font-weight:650}input{width:100%;margin:.35rem 0;padding:.65rem;color:#f5f7f5;background:#102c23;border:1px solid #59736a;border-radius:.5rem;font-size:1rem;font-family:monospace;letter-spacing:.04em}
small{display:block;font-size:.73rem;color:#c1d2ca;line-height:1.4}
.secondary{display:flex;flex-wrap:wrap;gap:.8rem 1rem;margin-top:1rem;font-size:.8rem}
a:focus-visible,input:focus-visible{outline:2px solid #e9c574;outline-offset:3px}
@media(max-height:450px){body{padding:.5rem}main{width:min(100%,27rem);padding:.8rem}h1{margin:.4rem 0}p{margin:.3rem 0 .55rem}.primary{margin:.45rem 0 .6rem;padding:.65rem}input{padding:.45rem;margin:.25rem 0}.secondary{margin-top:.65rem}}
</style></head><body><main><div class="brand">EBA HUB · GOOGLE MEET</div><h1>${heading}</h1><p>${description}</p>${primary}<label for="meeting-code">Meeting code</label><input id="meeting-code" value="${code}" readonly aria-describedby="code-help"><small id="code-help">Press and hold to copy. In the Meet app, tap Code and enter it.</small><nav class="secondary" aria-label="Other ways to join"><a href="${meetUrl}" rel="noreferrer">Open meeting link</a><a href="/dashboard/calendar">Back to Calendar</a></nav></main></body></html>`;
}

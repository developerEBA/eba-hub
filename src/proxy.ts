import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseClient, staffSessionCookie } from "./lib/supabase-client";

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/client" || request.nextUrl.pathname.startsWith("/client/")) {
    const response = new NextResponse(null, { status: 404 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  let response = NextResponse.next({ request });
  const client = createSupabaseClient({
    getAll: () => request.cookies.getAll(),
    setAll(entries, headers) {
      for (const { name, value } of entries) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of entries) response.cookies.set(name, value, options);
      for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
    },
  }, staffSessionCookie);

  // The installed app launches a full document at /dashboard. The proxy
  // only maintains cookies; it has never used claims as an access decision.
  // The protected Overview ALWAYS calls getVerifiedStaffSession (Auth
  // getUser) and checks the current active staff membership before rendering
  // any private data. For this exact navigation, refresh cookies if necessary
  // using the SDK, discard the untrusted session result, and let that existing
  // verified server gate perform identity verification once. All other
  // paths, API requests, actions and RSC requests retain getClaims.
  const isOverviewDocument = request.method === "GET"
    && request.nextUrl.pathname === "/dashboard" && !request.nextUrl.search
    && request.headers.get("sec-fetch-mode") === "navigate"
    && request.headers.get("sec-fetch-dest") === "document"
    && !request.headers.has("rsc") && !request.headers.has("next-action");
  const sessionStart = performance.now();
  if (isOverviewDocument) await client?.auth.getSession();
  else await client?.auth.getClaims();
  if (isOverviewDocument) {
    response.headers.set("Server-Timing", `eba-session;dur=${Math.round(performance.now() - sessionStart)}`);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/account/profile/:path*", "/client/:path*"],
};

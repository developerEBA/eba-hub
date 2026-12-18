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

  await client?.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/account/profile/:path*", "/client/:path*"],
};

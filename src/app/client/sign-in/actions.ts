"use server";

import { redirect } from "next/navigation";
import { clearStaffSession, createSessionClient } from "../../../lib/staff-auth";
import { portalSessionCookie } from "../../../lib/supabase-client";
import { portalSignIn } from "../access";

export async function signInClient(_previous: string | null, _form: FormData) {
  void _previous;
  void _form;
  return "Client Portal is no longer available.";
}

export async function signOutClient() {
  const client = await createSessionClient(portalSessionCookie);
  if (client) await clearStaffSession(client, portalSessionCookie);
  redirect(portalSignIn);
}

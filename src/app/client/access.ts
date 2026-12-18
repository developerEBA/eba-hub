import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { createSessionClient } from "../../lib/staff-auth";

export const portalSignIn = "/client/sign-in";
export const portalPath = "/client/portal";
type PortalAccess = { client: NonNullable<Awaited<ReturnType<typeof createSessionClient>>>; clientId: string };

export async function getPortalAccess(): Promise<PortalAccess | null> {
  return null;
}

export async function requirePortalAccess(): Promise<PortalAccess> {
  await connection();
  notFound();
}

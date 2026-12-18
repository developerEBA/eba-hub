"use server";

import { revalidatePath } from "next/cache";
import { requireDashboardAccess } from "../access";
import { clientDirectoryPath, isClientId } from "./directory";

export type PortalActionState = { message: string; invitation?: string } | null;

function value(form: FormData, key: string) {
  const entry = form.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

export async function managePortal(
  clientId: string,
  operation: string,
  _previous: PortalActionState,
  form: FormData,
): Promise<PortalActionState> {
  const { client, role } = await requireDashboardAccess();
  if (role !== "Admin") return { message: "Only an Admin can manage client access and sharing." };
  if (!isClientId(clientId)) return { message: "Client unavailable." };
  void form;
  if (!["invite_revoked", "access_revoked", "share_revoked"].includes(operation)) {
    return { message: "External Client Portal access is disabled. Existing records are retained." };
  }
  const id = value(form, "id");
  if (!isClientId(id)) return { message: "The selected record is unavailable." };

  const { data, error } = await client.rpc("manage_client_portal", {
    p_client: clientId, p_action: operation, p_data: { id },
  });
  if (error || data !== "ok") {
    return { message: "The change could not be saved. Check whether the item has already changed." };
  }

  revalidatePath(clientDirectoryPath + "/" + clientId);
  return { message: "Change saved." };
}

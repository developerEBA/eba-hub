"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireDashboardAccess, requireOverviewAccess } from "../access";
import { clientDirectoryPath, clientLimits, isClientId, isClientType, isClientStatus } from "./directory";
import { clientAssetMimeTypes, validateUploadContent } from "../../../lib/upload-validation.mjs";

function field(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function saveClient(id: string | null, _previous: string | null, form: FormData) {
  const { client, role } = await requireOverviewAccess();
  if (id === null && role !== "CEO" && role !== "Admin") return "Only CEO or Admin can add a client.";
  if (id !== null && (typeof id !== "string" || !isClientId(id))) return "Client unavailable.";

  const clientType = field(form, "client_type");
  const clientStatus = field(form, "client_status");
  if (!isClientType(clientType) || !isClientStatus(clientStatus)) return "Choose a client type and status.";
  const profileFields = ["founder", "brand_colours", "brand_fonts", "services", "assigned_team"] as const;
  const profile = Object.fromEntries(profileFields.map((key) => [key, field(form, key) || null]));
  if (profileFields.some((key) => (profile[key]?.length ?? 0) > clientLimits[key])) return "Keep profile fields within the displayed limits.";
  const management = role === "CEO" || role === "Admin";
  const name = field(form, "name");
  const primaryContact = field(form, "primary_contact");
  const email = field(form, "email");
  const phone = field(form, "phone");
  const notes = field(form, "notes");
  const website = field(form, "website");
  const brandInstructions = field(form, "brand_instructions");
  const brandDosDonts = field(form, "brand_dos_donts");
  const servicingNotes = field(form, "servicing_notes");
  if (!name || name.length > clientLimits.name) return "Enter a client or organization name up to 160 characters.";
  if (primaryContact.length > clientLimits.primary_contact) return "Keep the primary contact name to 120 characters or fewer.";
  if (email && (email.length > clientLimits.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return "Enter a valid email address.";
  }
  if (phone && (phone.length > clientLimits.phone || !/^[+\d(). -]+$/.test(phone) || !/\d/.test(phone))) {
    return "Enter a valid phone number.";
  }
  if (notes.length > clientLimits.notes) return "Keep notes to 4,000 characters or fewer.";
  const safeUrl = (value: string) => {
    if (!value) return null;
    try { const parsed = new URL(value); return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : null; }
    catch { return null; }
  };
  if (website && !safeUrl(website)) return "Enter a valid HTTPS website.";
  if ([brandInstructions, brandDosDonts, servicingNotes].some((value) => value.length > 8000)) return "Keep each notes section to 8,000 characters or fewer.";
  const parseLines = <T,>(raw: string, label: string, parse: (parts: string[]) => T | null): T[] | string => {
    const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length > 50) return `${label} can contain up to 50 entries.`;
    const result = lines.map((line) => parse(line.split("|").map((part) => part.trim())));
    if (result.some((value) => value === null)) return `Check the ${label.toLocaleLowerCase()} format.`;
    return result as T[];
  };
  const contacts = parseLines(field(form, "contacts"), "Contacts", (parts) => {
    const [contactName, contactRole, contactEmail = "", contactPhone = ""] = parts;
    if (!contactName || !contactRole || parts.length > 4 || contactName.length > 120 || contactRole.length > 120
      || (contactEmail && (contactEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)))
      || (contactPhone && (contactPhone.length > 40 || !/^[+\d(). -]+$/.test(contactPhone)))) return null;
    return { name: contactName, role: contactRole, email: contactEmail, phone: contactPhone };
  });
  const socials = parseLines(field(form, "social_handles"), "Social handles", (parts) => {
    const [platform, handle] = parts;
    return platform && handle && parts.length === 2 && platform.length <= 40 && handle.length <= 120 ? { platform, handle } : null;
  });
  const links = parseLines(field(form, "public_links"), "Public links", (parts) => {
    const [label, url] = parts;
    const valid = safeUrl(url);
    return label && valid && parts.length === 2 && label.length <= 120 ? { label, url: valid } : null;
  });
  if (typeof contacts === "string") return contacts;
  if (typeof socials === "string") return socials;
  if (typeof links === "string") return links;

  const values = {
    name, primary_contact: primaryContact || null, email: email || null, phone: phone || null, notes: notes || null,
    website: safeUrl(website), contacts, social_handles: socials, public_links: links,
    brand_instructions: brandInstructions, brand_dos_donts: brandDosDonts, servicing_notes: servicingNotes,
    ...profile, client_type: clientType, client_status: clientStatus,
    ...(management && form.has("hod_visibility_present") ? { hod_visible: form.get("hod_visible") === "yes" } : {}),
  };
  const table = client.from("client_directory");
  const mutation = id === null ? table.insert(values) : table.update(values).eq("id", id);
  const { data, error } = await mutation.select("id").maybeSingle();
  if (error || !data) return "Client could not be saved. Check your access and try again.";

  const path = clientDirectoryPath + "/" + data.id;
  revalidatePath(clientDirectoryPath);
  revalidatePath(path);
  redirect(path);
}

export async function uploadClientAsset(clientId: string, _previous: string | null, form: FormData) {
  const { client, user } = await requireOverviewAccess();
  if (!isClientId(clientId)) return "Client unavailable.";
  const file = form.get("file"), assetType = form.get("asset_type");
  const allowedAssetTypes = ["logo", "background", "brand_guide", "brand_asset", "media_kit", "portfolio", "reference", "photo", "design_file"];
  if (!(file instanceof File) || !(await validateUploadContent(file, clientAssetMimeTypes, 10_000_000))) return "Choose a valid PDF or image up to 10 MB.";
  if (typeof assetType !== "string" || !allowedAssetTypes.includes(assetType)) return "Choose an asset type.";
  if (["logo", "background", "photo"].includes(assetType) && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "Choose a JPG, PNG or WebP image for this asset type.";
  const id = crypto.randomUUID();
  const path = `${clientId}/${id}`;
  const upload = await client.storage.from("client-reference-assets").upload(path, file, { contentType: file.type, upsert: false });
  if (upload.error) return "Asset could not be uploaded. Check your edit access and try again.";
  const filename = file.name.replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 180) || "Client asset";
  const saved = await client.from("client_reference_assets").insert({
    id, client_id: clientId, asset_type: assetType, object_path: path, filename,
    content_type: file.type, size_bytes: file.size, created_by: user.id,
  });
  if (saved.error) {
    await client.storage.from("client-reference-assets").remove([path]);
    return "Asset could not be saved. Check your edit access and try again.";
  }
  revalidatePath(`${clientDirectoryPath}/${clientId}`);
  return "Asset uploaded.";
}

export async function grantClientAccess(clientId: string, _previous: { message?: string; error?: string } | null, form: FormData) {
  const { client, user, role } = await requireOverviewAccess();
  if ((role !== "CEO" && role !== "Admin") || !isClientId(clientId)) return { error: "Management access required." };
  const userId = field(form, "user_id"), department = field(form, "department");
  if (Boolean(userId) === Boolean(department)) return { error: "Choose one person or department." };
  const edit = form.get("can_edit") === "yes";
  const result = await client.from("client_reference_grants").insert({
    client_id: clientId, user_id: userId || null, department: department || null, can_edit: edit, granted_by: user.id,
  });
  if (result.error) return { error: "Access could not be granted. Check that the staff member is active." };
  revalidatePath(`${clientDirectoryPath}/${clientId}`);
  return { message: "Access granted." };
}

export async function revokeClientAccess(clientId: string, grantId: string, _form: FormData) {
  void _form;
  const { client, role } = await requireOverviewAccess();
  if ((role !== "CEO" && role !== "Admin") || !isClientId(clientId) || !isClientId(grantId)) return;
  await client.from("client_reference_grants").delete().eq("client_id", clientId).eq("id", grantId);
  revalidatePath(`${clientDirectoryPath}/${clientId}`);
}

export async function deleteClient(id: string, _previous: string | null, form: FormData) {
  const { client, role } = await requireDashboardAccess();
  if (role !== "Admin") return "Only an Admin can delete a client.";
  if (typeof id !== "string" || !isClientId(id) || form.get("confirm") !== "yes") {
    return "Confirm that you want to delete this client.";
  }
  const { data, error } = await client.rpc("delete_client_record", { p_client: id });
  if (error || data !== true) return "The client could not be deleted. Try again or contact your workspace administrator.";
  await cleanClientFiles(client, id);
  revalidatePath(clientDirectoryPath);
  revalidatePath(clientDirectoryPath + "/" + id);
  redirect(clientDirectoryPath);
}

async function cleanClientFiles(client: Awaited<ReturnType<typeof requireDashboardAccess>>["client"], id?: string) {
  try {
    let query = client.from("client_file_cleanup").select("object_path").order("object_path").limit(100);
    if (id) query = query.eq("client_id", id);
    const { data, error } = await query;
    if (error) return false;
    if (!data.length) return true;

    const paths = data.map(({ object_path }) => object_path);
    const removal = await client.storage.from("client-shared-files").remove(paths);
    if (removal.error) return false;

    const finished = await client.rpc("finish_client_file_cleanup", { p_paths: paths });
    if (finished.error) return false;

    const remaining = await client.from("client_file_cleanup").select("object_path").in("object_path", paths).limit(1);
    return !remaining.error && remaining.data.length === 0;
  } catch {
    return false;
  }
}

export async function retryClientFileCleanup() {
  const { client, role } = await requireDashboardAccess();
  if (role !== "Admin") return "Only an Admin can retry file cleanup.";
  const succeeded = await cleanClientFiles(client);
  revalidatePath(clientDirectoryPath);
  return succeeded ? "Cleanup batch completed." : "Some files could not be removed. You can retry cleanup.";
}

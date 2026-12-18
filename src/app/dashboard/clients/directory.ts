export const clientDirectoryPath = "/dashboard/clients";

export const clientLimits = {
  name: 160,
  primary_contact: 120,
  email: 254,
  phone: 40,
  notes: 4000,
};

export type ClientSummary = {
  id: string;
  name: string;
  primary_contact: string | null;
};

export type ClientRecord = ClientSummary & {
  email: string | null;
  phone: string | null;
  notes: string | null;
  website: string | null;
  contacts: { name: string; role: string; email: string; phone: string }[];
  social_handles: { platform: string; handle: string }[];
  public_links: { label: string; url: string }[];
  brand_instructions: string;
  brand_dos_donts: string;
  servicing_notes: string;
};

export type ClientAsset = { id: string; asset_type: string; filename: string; content_type: string; size_bytes: number; url: string };

export function isClientId(id: string) {
  return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
}

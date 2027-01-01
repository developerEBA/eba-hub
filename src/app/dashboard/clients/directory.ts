export const clientDirectoryPath = "/dashboard/clients";

export const clientLimits = {
  name: 160,
  primary_contact: 120,
  email: 254,
  phone: 40,
  notes: 4000,
  founder: 160,
  brand_colours: 1000,
  brand_fonts: 1000,
  services: 4000,
  assigned_team: 4000,
};

export const clientTypes = { personal: "Personal brands", company: "Company brands", unclassified: "Unclassified" } as const;
export const clientStatuses = { active: "Active", inactive: "Inactive", archived: "Archived" } as const;
export type ClientType = keyof typeof clientTypes;
export type ClientStatus = keyof typeof clientStatuses;
export const isClientType = (value: string): value is ClientType => Object.hasOwn(clientTypes, value);
export const isClientStatus = (value: string): value is ClientStatus => Object.hasOwn(clientStatuses, value);

export type ClientSummary = {
  id: string;
  name: string;
  primary_contact: string | null;
  client_type: ClientType;
  client_status: ClientStatus;
  avatar_id?: string | null;
};

export type ClientRecord = ClientSummary & {
  email: string | null;
  phone: string | null;
  notes: string | null;
  website: string | null;
  founder: string | null;
  brand_colours: string | null;
  brand_fonts: string | null;
  services: string | null;
  assigned_team: string | null;
  hod_visible: boolean;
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

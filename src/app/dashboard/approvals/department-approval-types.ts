/** Stable names for new submissions and readable labels for existing requests. */
export const departmentApprovalTypes = {
  graphics: {
    graphics_design: "Design approval",
    graphics_logo: "Logo approval",
    graphics_flyer: "Flyer approval",
    graphics_social: "Social media design approval",
    graphics_print: "Printing approval",
  },
  development: {
    development_website: "Website approval",
    development_update: "Website update approval",
    development_app: "App approval",
    development_software: "Software purchase approval",
    development_launch: "Website launch approval",
  },
  communications: {
    communications_content: "Content approval",
    communications_caption: "Caption approval",
    communications_announcement: "Announcement approval",
    communications_email: "Email approval",
    communications_press: "Press release approval",
  },
  events: {
    events_event: "Event approval",
    events_budget: "Event budget approval",
    events_venue: "Venue approval",
    events_vendor: "Vendor approval",
    events_programme: "Event programme approval",
  },
  marketing: {
    marketing_campaign: "Campaign approval",
    marketing_advertising: "Advertising approval",
    marketing_budget: "Marketing budget approval",
    marketing_promotion: "Promotion approval",
    marketing_partnership: "Partnership approval",
  },
  administration: {
    administration_recruitment: "Staff recruitment approval",
    administration_purchase: "Office purchase approval",
    administration_payment: "Payment approval",
    administration_welfare: "Staff welfare approval",
    administration_policy: "Office policy approval",
  },
} as const;

export const generalApprovalTypes = { leave: "Leave request", sick: "Sick notice", absence: "Absence notice" } as const;
const legacyTypes = { graphics: "Graphics design", marketing: "Marketing campaign", website: "Website review" };
export const approvalTypes: Record<string, string> = {
  ...legacyTypes,
  ...generalApprovalTypes,
  ...Object.assign({}, ...Object.values(departmentApprovalTypes)),
  other: "Others",
};
export const approvalDepartments = Object.keys(departmentApprovalTypes);
export function departmentApprovalOptions(department: string): [string, string][] {
  if (!Object.hasOwn(departmentApprovalTypes, department)) return [];
  return [...Object.entries(departmentApprovalTypes[department as keyof typeof departmentApprovalTypes]), ["other", "Others"]];
}
export function isDepartmentApprovalType(department: string, type: string) {
  return departmentApprovalOptions(department).some(([id]) => id === type)
    || (Object.hasOwn(departmentApprovalTypes, department) && Object.hasOwn(generalApprovalTypes, type));
}

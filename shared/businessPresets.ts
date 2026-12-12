/** QueueSync presets describe guided defaults; they never create operational records. */
export const BUSINESS_PRESET_IDS = ["RESTAURANT", "CLINIC", "SALON", "CUSTOM"] as const;
export type BusinessPresetId = (typeof BUSINESS_PRESET_IDS)[number];

export type BusinessPresetDefinition = {
  id: BusinessPresetId;
  label: string;
  summary: string;
  defaultCategory: string;
  serviceLabel: string;
  resourceLabel: string;
  customerLabel: string;
  suggestedServices: readonly string[];
  suggestedResourceTypes: readonly string[];
};

export const BUSINESS_PRESETS: Record<BusinessPresetId, BusinessPresetDefinition> = {
  RESTAURANT: {
    id: "RESTAURANT",
    label: "Restaurant",
    summary: "Set up dining reservations and a separate walk-in queue.",
    defaultCategory: "Restaurant",
    serviceLabel: "Dining services",
    resourceLabel: "Tables and dining areas",
    customerLabel: "reservation",
    suggestedServices: ["Breakfast", "Lunch", "Dinner", "Buffet"],
    suggestedResourceTypes: ["Table", "Dining section", "Private dining room"],
  },
  CLINIC: {
    id: "CLINIC",
    label: "Clinic",
    summary: "Schedule administrative appointments and manage check-ins.",
    defaultCategory: "Clinic",
    serviceLabel: "Appointment types",
    resourceLabel: "Professionals and rooms",
    customerLabel: "appointment",
    suggestedServices: ["General consultation", "Follow-up", "Dental consultation"],
    suggestedResourceTypes: ["Professional", "Consultation room", "Equipment"],
  },
  SALON: {
    id: "SALON",
    label: "Salon",
    summary: "Match appointment services with available staff and resources.",
    defaultCategory: "Salon",
    serviceLabel: "Salon services",
    resourceLabel: "Staff and treatment spaces",
    customerLabel: "appointment",
    suggestedServices: ["Haircut", "Hair styling", "Hair colouring", "Facial", "Manicure", "Pedicure", "Beard grooming"],
    suggestedResourceTypes: ["Stylist", "Styling chair", "Beauty room", "Equipment"],
  },
  CUSTOM: {
    id: "CUSTOM",
    label: "Custom business",
    summary: "Configure your own services, resources, capacity, and schedules.",
    defaultCategory: "",
    serviceLabel: "Services",
    resourceLabel: "Resources and staff",
    customerLabel: "booking",
    suggestedServices: [],
    suggestedResourceTypes: [],
  },
};

export function getBusinessPreset(value: string | null | undefined): BusinessPresetDefinition {
  return value && BUSINESS_PRESET_IDS.includes(value as BusinessPresetId)
    ? BUSINESS_PRESETS[value as BusinessPresetId]
    : BUSINESS_PRESETS.CUSTOM;
}

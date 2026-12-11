export const PLUGIN_KEYS = [
  "website_core",
  "cbse_disclosure",
  "dpdp_vault",
  "fee_recovery",
  "whatsapp_hub",
  "principal_pulse",
  "admission_crm",
  "attendance_adms",
  "tally_connector",
  "transport_compliance",
  "parent_ai",
  // sold in plans since migration 045: the school ERP, and the intelligence layer
  "school_erp",
  "ai_suite",
  "ops_intelligence",
  "finance_intelligence",
  "academic_intelligence",
  // Aira, the school assistant: in Scholar Pro and Enterprise, or an add-on (migrations 048 and 050)
  "aira_assistant",
] as const;

export type PluginKey = (typeof PLUGIN_KEYS)[number];

export function isPluginKey(value: string): value is PluginKey {
  return (PLUGIN_KEYS as readonly string[]).includes(value);
}

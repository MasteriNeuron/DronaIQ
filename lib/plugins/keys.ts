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
] as const;

export type PluginKey = (typeof PLUGIN_KEYS)[number];

export function isPluginKey(value: string): value is PluginKey {
  return (PLUGIN_KEYS as readonly string[]).includes(value);
}

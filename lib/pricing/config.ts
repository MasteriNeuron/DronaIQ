import type { PluginKey } from "@/lib/plugins/keys";

/** Public pricing configuration (DronaIQ Hybrid Rate Card). Amounts are RUPEES, excl. GST. */
export const BASE_MONTHLY_RUPEES = 1499;
export const PER_STUDENT_MONTHLY_RUPEES = 10;
export const GST_PERCENT = 18;
export const MIN_STUDENTS = 50;
export const MAX_STUDENTS = 10_000;
export const DEFAULT_STUDENTS = 500;

/** Size bands. "1,500+" means strictly more than 1,500: 1,500 itself is in the middle band. */
export const BAND_SMALL_MAX = 500;
export const BAND_MID_MAX = 1500;
export type Band = "small" | "mid" | "large";
export const bandFor = (students: number): Band => (students <= BAND_SMALL_MAX ? "small" : students <= BAND_MID_MAX ? "mid" : "large");

export type ExtensionPricing =
  | { kind: "per_student"; perStudentRupees: number; minRupees: number }
  | { kind: "banded"; small: number; mid: number; large: number }
  /** No monthly fee: billed only through the prepaid usage wallet. */
  | { kind: "metered" };

export interface ExtensionConfig {
  /** Same string as the plugin key, so a purchase maps 1:1 to a tenant_entitlements row. */
  key: Extract<PluginKey, "fee_recovery" | "principal_pulse" | "admission_crm" | "parent_ai" | "whatsapp_hub">;
  label: string;
  description: string;
  pricing: ExtensionPricing;
}

export const EXTENSIONS: ExtensionConfig[] = [
  { key: "fee_recovery", label: "Fee Recovery Intelligence + UPI AutoPay / Smart Collect", description: "Reminders, UPI QR / AutoPay collections, FIFO reconciliation", pricing: { kind: "per_student", perStudentRupees: 4, minRupees: 999 } },
  { key: "principal_pulse", label: "Principal Command Centre & DronaIQ Pulse", description: "Exception-only dashboard and a 5-line daily digest", pricing: { kind: "banded", small: 1499, mid: 2499, large: 3999 } },
  { key: "admission_crm", label: "Admission CRM Pro", description: "Enquiry-to-enrolment pipeline with WhatsApp qualification", pricing: { kind: "banded", small: 999, mid: 1499, large: 2499 } },
  { key: "parent_ai", label: "Parent AI Assistant", description: "Unlimited in-app answers for parents; WhatsApp replies are metered", pricing: { kind: "per_student", perStudentRupees: 3, minRupees: 999 } },
  { key: "whatsapp_hub", label: "WhatsApp Automation Hub", description: "Fee, attendance and admission messages on your own WhatsApp Business number", pricing: { kind: "metered" } },
];
/** Back-compat alias for older imports. */
export const TIER1_EXTENSIONS = EXTENSIONS;

export const SWITCH_CREDIT_MAX_MONTHS = 6;

export const INCLUDED_IN_BASE = [
  "Core ERP",
  "School website: 10 blocks, 12 layouts, 147 colour palettes and 33 premium hero designs, Hindi + English",
  "CBSE Appendix IX disclosure with expiry reminders",
  "DPDP May 2027 Consent Vault (bundled, not a paid add-on)",
  "Per-school SEO: sitemap, robots, structured data",
];

/** Meta INR Cloud API rate multiplier applied to metered WhatsApp messages. */
export const WHATSAPP_RATE_MULTIPLIER = 1.25;

export const METERED_NOTICE =
  "WhatsApp is metered at 1.25x Meta's INR Cloud API rates through a prepaid wallet. Messages are paid for before they are sent, so there are no surprise bills and the balance can never go negative. Parent AI replies on WhatsApp are metered the same way; in-app use is unlimited.";

export const GST_NOTICE = "All prices are exclusive of GST. + 18% GST is added at checkout.";

export const SWITCH_CREDIT_NOTICE =
  "Already paid your current website or ERP vendor for the year? Show us the invoice and we credit the months you have prepaid, up to 6 months, so you don't pay twice while you switch. Subject to invoice verification.";

/** Human-readable price rule for the UI. */
export function pricingLabel(p: ExtensionPricing, students: number): string {
  const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  if (p.kind === "metered") return "Metered (prepaid wallet)";
  if (p.kind === "per_student") return `${inr(p.perStudentRupees)}/student/mo (min ${inr(p.minRupees)})`;
  return `${inr(p[bandFor(students)])}/mo for your size`;
}

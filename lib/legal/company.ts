/**
 * The facts every legal and support page states about DronaIQ. Change them here and every policy updates.
 *
 * BEFORE RELYING ON THE POLICIES: put the registered legal name, the full registered address and the grievance officer's name here,
 * and have the policies reviewed by a lawyer. Until then the pages name "DronaIQ" and the city only.
 */
export const COMPANY_FACTS = {
  /** The registered legal name of the business that operates DronaIQ (e.g. "XYZ Technologies Private Limited"). */
  legalName: "DronaIQ",
  brand: "DronaIQ",
  /** Registered or business address. */
  address: "Lucknow, Uttar Pradesh, India",
  city: "Lucknow",
  website: "https://dronaiq.in",
  supportEmail: "support@dronaiq.in",
  privacyEmail: "support@dronaiq.in",
  grievanceOfficer: { name: "Grievance Officer, DronaIQ", email: "support@dronaiq.in" },
  /** Support desk hours (India time). */
  supportHours: "Monday to Saturday, 9:30 am to 6:30 pm IST (closed on national holidays)",
  /** Courts with jurisdiction under the Terms. */
  jurisdiction: "Lucknow, Uttar Pradesh",
  /** The date the current versions of the policies took effect. */
  effectiveDate: "1 December 2026",
} as const;

/**
 * The service providers that process data for DronaIQ, by what they do. Listed in the Privacy Policy. Keep it true: add a provider
 * here before using it.
 */
export const SUB_PROCESSORS: readonly { name: string; purpose: string; location: string }[] = [
  { name: "Supabase", purpose: "Database, sign-in and file storage for school records", location: "Mumbai, India (AWS ap-south-1)" },
  { name: "MilesWeb", purpose: "Application hosting and email delivery", location: "India" },
  { name: "Google", purpose: "\"Continue with Google\" sign-in (only if you choose it)", location: "Global" },
  { name: "DeepSeek", purpose: "AI answers for the school AI and Eklavya (personal identifiers removed from school records before sending)", location: "Outside India" },
  { name: "Meta (WhatsApp Business)", purpose: "WhatsApp messages a school chooses to send", location: "Global" },
  { name: "Razorpay / Cashfree", purpose: "Online payments (fees and subscriptions)", location: "India" },
  { name: "S3-compatible object storage", purpose: "School website images and documents", location: "As configured for the school" },
  { name: "Telegram", purpose: "Alerts to the DronaIQ support team about new support tickets", location: "Global" },
];

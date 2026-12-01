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
 * The kinds of service providers that process data for DronaIQ, by what they do, as listed in the Privacy Policy. Vendors are
 * described by role, not named, so the public pages do not advertise our infrastructure. Keep it true: add a role here before
 * using a new kind of provider. Schools can ask for the current vendor list under a confidentiality agreement.
 */
export const SUB_PROCESSORS: readonly { name: string; purpose: string; location: string }[] = [
  { name: "Cloud database and storage provider", purpose: "Database, sign-in and file storage for school records", location: "India (Mumbai)" },
  { name: "Hosting provider", purpose: "Runs the DronaIQ application and delivers email", location: "India" },
  { name: "Sign-in provider", purpose: "Signing in with an existing account, only if you choose it", location: "Global" },
  { name: "AI model provider", purpose: "Answers for the School AI and Eklavya; personal identifiers are removed from school records before sending", location: "Outside India" },
  { name: "Messaging providers", purpose: "WhatsApp messages a school chooses to send, and alerts to our support team about new tickets", location: "Global" },
  { name: "RBI-authorised payment gateways", purpose: "Online payments for fees and subscriptions", location: "India" },
  { name: "Object storage provider", purpose: "School website images and documents", location: "As configured for the school" },
];

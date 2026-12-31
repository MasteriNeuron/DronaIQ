export interface SectionDef { slug: string; label: string; blurb: string }
export const BASE = "/portal/principal/comms/platform";
export const SECTIONS: readonly SectionDef[] = [
  { slug: "", label: "Overview", blurb: "How messages are doing across every channel, and anything that needs attention" },
  { slug: "history", label: "Delivery history", blurb: "Every message, what happened to it, and why it was held back" },
  { slug: "campaigns", label: "Scheduled & bulk", blurb: "Send to a class, all guardians or staff now or at a set time" },
  { slug: "templates", label: "Templates", blurb: "The wording of each message, versioned and approved by a second person" },
  { slug: "emergency", label: "Emergency alerts", blurb: "Urgent notices that a different principal approves before they go out" },
  { slug: "settings", label: "Limits & my settings", blurb: "Daily limits, your own contacts and consent, and the audit trail" },
] as const;
export const SLUGS: readonly string[] = SECTIONS.map((s) => s.slug);
export const hrefFor = (slug: string) => (slug ? `${BASE}/${slug}` : BASE);

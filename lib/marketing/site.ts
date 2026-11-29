export const SITE_NAME = "DronaIQ";
export const SITE_URL = (process.env.NEXT_PUBLIC_PLATFORM_URL ?? "https://dronaiq.in").replace(/\/$/, "");
/** Live seeded sandbox school (see `npm run seed:demo`). Override per environment. */
export const DEMO_URL = (process.env.NEXT_PUBLIC_DEMO_URL ?? "https://demo-cbse.dronaiq.in").replace(/\/$/, "");
export const DEMO_DISCLOSURE_URL = `${DEMO_URL}/mandatory-public-disclosure`;

/** Digits only (country code, no +). Empty => wa.me opens a chooser, so the CTA still works before the number is set. */
const wa = (process.env.NEXT_PUBLIC_MARKETING_WHATSAPP ?? "").replace(/\D/g, "").slice(0, 15);
export const waLink = (message: string) => `https://wa.me/${wa}?text=${encodeURIComponent(message.slice(0, 900))}`;

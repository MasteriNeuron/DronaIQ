/**
 * Eklavya: DronaIQ's support assistant for the platform itself (product questions, plugins, pricing, sales, account
 * help, tickets and a hand-off to a person). Everything that decides how it behaves lives here, never in a component.
 * Pure data and pure functions: safe to import in the browser as well as on the server.
 */
export const EKLAVYA_NAME = "Eklavya";
export const EKLAVYA_TAGLINE = "Your Support Assistant";
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@dronaiq.in";
export const AVATAR_SRC = "/brand/eklavya-avatar.webp";

/** Where the visitor is. Decided on the server from the page path, never taken from the browser as-is. */
export const CONTEXTS = ["website", "pricing", "onboarding", "workspace", "portal", "hq"] as const;
export type EklavyaContext = (typeof CONTEXTS)[number];
export const CONTEXT_LABEL: Record<EklavyaContext, string> = {
  website: "the DronaIQ website",
  pricing: "the pricing page",
  onboarding: "school set-up",
  workspace: "the school admin console",
  portal: "a DronaIQ role portal",
  hq: "Founder HQ",
};

const under = (path: string, p: string) => path === p || path.startsWith(`${p}/`);

export function contextForPath(raw: unknown): EklavyaContext {
  const path = typeof raw === "string" ? raw.split(/[?#]/)[0]!.toLowerCase() : "";
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 300) return "website";
  if (under(path, "/pricing")) return "pricing";
  if (under(path, "/onboarding") || under(path, "/signup")) return "onboarding";
  if (under(path, "/dashboard") || under(path, "/admin")) return "workspace";
  if (under(path, "/portal")) return "portal";
  if (under(path, "/hq")) return "hq";
  return "website";
}

/**
 * Pages where Eklavya never shows: print views, the API, and school websites, including the sample school in /demo
 * (a school's site is the school's own; real tenant hosts are also excluded by the root layout).
 */
export function eklavyaHiddenOn(raw: string | null | undefined): boolean {
  const path = (raw ?? "").split(/[?#]/)[0]!.toLowerCase();
  return under(path, "/portal/print") || under(path, "/portal/gate") || under(path, "/dev") || under(path, "/api") || under(path, "/sites") || under(path, "/demo");
}

/**
 * Pages with the phone dock (the role portals and the school console): there the dock's More sheet opens Eklavya, so the floating
 * launcher is hidden on phones and never sits on top of the dock. The console sign-in page has no dock.
 */
export function eklavyaInDock(raw: string | null | undefined): boolean {
  const path = (raw ?? "").split(/[?#]/)[0]!.toLowerCase();
  if (under(path, "/admin/login")) return false;
  return (under(path, "/portal") && !under(path, "/portal/print")) || under(path, "/dashboard") || under(path, "/admin") || under(path, "/dev/dock");
}

/** Where the launcher sits: above the marketing WhatsApp bar, above the school AI companion in portals, else in the corner. */
export function launcherOffset(raw: string | null | undefined): "bottom-5" | "bottom-20" | "bottom-24" {
  const path = (raw ?? "").split(/[?#]/)[0]!.toLowerCase();
  if (under(path, "/portal")) return "bottom-24";
  if (["/dashboard", "/admin", "/hq", "/onboarding"].some((p) => under(path, p))) return "bottom-5";
  return "bottom-20";
}

export const ROLES = ["owner", "principal", "teacher", "parent", "student", "other"] as const;
export type VisitorRole = (typeof ROLES)[number];
export const ROLE_LABEL: Record<VisitorRole, string> = {
  owner: "School owner / trustee",
  principal: "Principal / administrator",
  teacher: "Teacher or staff",
  parent: "Parent",
  student: "Student",
  other: "Something else",
};
export const isRole = (v: unknown): v is VisitorRole => typeof v === "string" && (ROLES as readonly string[]).includes(v);

export const CATEGORIES = ["pricing", "demo", "features", "setup", "billing", "login", "technical", "feedback", "general", "human"] as const;
export type EklavyaCategory = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<EklavyaCategory, string> = {
  pricing: "Plans and pricing",
  demo: "Book a demo",
  features: "Features and plugins",
  setup: "Setting up my school",
  billing: "Billing or payment",
  login: "Login or account",
  technical: "Technical problem",
  feedback: "Suggestion or feedback",
  general: "General question",
  human: "Talk to a person",
};
export const isCategory = (v: unknown): v is EklavyaCategory => typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type EklavyaPriority = (typeof PRIORITIES)[number];
export const isPriority = (v: unknown): v is EklavyaPriority => typeof v === "string" && (PRIORITIES as readonly string[]).includes(v);
/** A billing problem or a demo request is at least "high"; an assistant's suggestion can raise a priority, never lower it. */
export function priorityFor(category: EklavyaCategory, asked: EklavyaPriority | null): EklavyaPriority {
  const base: EklavyaPriority = category === "billing" || category === "demo" ? "high" : "normal";
  return asked && PRIORITIES.indexOf(asked) > PRIORITIES.indexOf(base) ? asked : base;
}

/** A best guess at what a message is about, used only to pre-select the ticket category (the visitor can change it). */
export function guessCategory(text: string): EklavyaCategory {
  const t = text.toLowerCase();
  if (/\b(suggest|suggestion|feedback|feature request|improve|idea)\b/.test(t)) return "feedback";
  if (/\b(demo|walkthrough|call me|callback|meeting|visit)\b/.test(t)) return "demo";
  if (/\b(paid|payment|charged|refund|invoice|gst|razorpay|upi|wallet|renew)\b/.test(t)) return "billing";
  if (/\b(price|pricing|cost|plan|quote|per student|discount|trial)\b/.test(t)) return "pricing";
  if (/\b(login|log in|sign in|password|otp|verification|account|google|reset)\b/.test(t)) return "login";
  if (/\b(set ?up|onboard|onboarding|import|domain|website|invite|teacher account)\b/.test(t)) return "setup";
  if (/\b(error|bug|crash|loading|slow|stuck|blank|not working|broken)\b/.test(t)) return "technical";
  if (/\b(feature|module|plugin|integration|tally|whatsapp|biometric|transport|fees?|attendance|exam)\b/.test(t)) return "features";
  return "general";
}

export const TICKET_STATUSES = ["Open", "In Progress", "Awaiting Customer", "Resolved", "Closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const isTicketStatus = (v: unknown): v is TicketStatus => typeof v === "string" && (TICKET_STATUSES as readonly string[]).includes(v);

export const LIMITS = {
  message: 800,
  subject: 120,
  description: 2000,
  context: 12,
  perMinuteConversation: 10,
  perMinuteIp: 40,
  perDayConversation: 80,
  startsPerHourIp: 6,
  ticketsPerHourConversation: 3,
  ticketsPerHourIp: 6,
  liveRequestsPerHourConversation: 3,
  liveRequestsPerHourIp: 6,
  maxTokens: 480,
  timeoutMs: 25_000,
  conversationDays: 120,
  retrieved: 6,
} as const;

import type { PluginKey } from "@/lib/plugins/keys";

/**
 * DronaIQ's annual plans: what each one switches on, its student cap and its prices. This file is the single source of truth: HQ applies a
 * plan with it, the self-serve trial uses it, and the pricing page, FAQ and Eklavya read the prices from it. Prices are ex-GST, in rupees.
 *
 * Pricing model: the standard price is the real price from STANDARD_FROM (and for any billing that is not annual upfront). Until
 * OFFER_ENDS, annual upfront payment gets the launch offer, and a school that signs during the offer keeps that price for OFFER_LOCK_YEARS.
 */
export const PLAN_IDS = ["website", "foundation", "growth", "scholar_pro", "enterprise"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const OFFER_ENDS = "2027-03-31";
export const STANDARD_FROM = "2027-04-01";
export const OFFER_LOCK_YEARS = 2;
/** Extra students over a plan's cap, sold in packs instead of a jump to the next plan. */
export const OVERFLOW_PACK = { students: 100, rupeesPerYear: 10_000 } as const;
/** Quarterly billing costs this much more than the annual price. */
export const QUARTERLY_UPLIFT_PERCENT = 15;

export interface Plan {
  id: PlanId;
  name: string;
  /** Student cap; null = no cap (website-only, or quoted). */
  maxStudents: number | null;
  /** Standard annual price; null = quoted. */
  standardYearly: number | null;
  /** Launch-offer annual price (annual upfront until OFFER_ENDS); equal to standardYearly when there is no offer. */
  offerYearly: number | null;
  tagline: string;
  /** Everything the plan switches on. Each plan includes the one before it. */
  plugins: readonly PluginKey[];
  /** What a school sees in the plan card, in plain words. */
  highlights: readonly string[];
}

/** The public website, CBSE disclosure, DPDP consent and admission enquiries: every plan starts here. */
const WEBSITE: readonly PluginKey[] = ["website_core", "cbse_disclosure", "dpdp_vault", "admission_crm"];
/** The school ERP (students, staff, attendance, timetable, homework, exams, fees, portals, accounting, campus) and fee collection. */
const FOUNDATION: readonly PluginKey[] = [...WEBSITE, "school_erp", "fee_recovery", "whatsapp_hub"];
/** Plus the principal's daily pulse, Parent AI, early warnings and transport compliance. */
const GROWTH: readonly PluginKey[] = [...FOUNDATION, "principal_pulse", "parent_ai", "ops_intelligence", "transport_compliance"];
/** Plus the institutional AI, academic and financial intelligence, TallyPrime, biometric attendance and Aira, the school assistant. */
const SCHOLAR_PRO: readonly PluginKey[] = [...GROWTH, "ai_suite", "academic_intelligence", "finance_intelligence", "tally_connector", "attendance_adms", "aira_assistant"];

export const PLANS: Readonly<Record<PlanId, Plan>> = {
  website: {
    id: "website", name: "Website + Admissions", maxStudents: null, standardYearly: 6_999, offerYearly: 6_999,
    tagline: "A CBSE-ready school website with online admission enquiries.",
    plugins: WEBSITE,
    highlights: ["School website: 12 layouts, 120 palettes and 3 premium hero designs, Hindi + English", "CBSE Appendix IX disclosure with expiry reminders", "Admission enquiry pipeline", "DPDP consent vault"],
  },
  foundation: {
    id: "foundation", name: "Foundation", maxStudents: 400, standardYearly: 39_999, offerYearly: 35_999,
    tagline: "The full school ERP for schools up to 400 students.",
    plugins: FOUNDATION,
    highlights: ["Everything in Website + Admissions", "Premium website looks: all 33 hero designs and 147 palettes", "Students, staff, attendance, timetable, homework, exams and report cards", "Fees with UPI QR / AutoPay and reminders", "Principal, teacher, parent and student portals", "WhatsApp messages (prepaid wallet)"],
  },
  growth: {
    id: "growth", name: "Growth", maxStudents: 1_000, standardYearly: 97_499, offerYearly: 77_999,
    tagline: "For schools up to 1,000 students that want the intelligence layer.",
    plugins: GROWTH,
    highlights: ["Everything in Foundation", "Principal Pulse: exception-only dashboard and daily digest", "Campus early warnings", "Transport compliance file"],
  },
  scholar_pro: {
    id: "scholar_pro", name: "Scholar Pro", maxStudents: 2_200, standardYearly: 2_22_999, offerYearly: 1_56_099,
    tagline: "Every module and every AI feature, for schools up to 2,200 students.",
    plugins: SCHOLAR_PRO,
    highlights: ["Everything in Growth", "Aira, your school assistant, on your website and portals", "Institutional AI: ask your MIS in plain words, briefs, knowledge base", "Academic intelligence: learning gaps and interventions", "Financial intelligence: cash-flow forecast and anomaly review", "TallyPrime connector and biometric attendance"],
  },
  enterprise: {
    id: "enterprise", name: "Enterprise / Multi-campus", maxStudents: null, standardYearly: null, offerYearly: null,
    tagline: "Trusts and groups above 2,200 students: everything, with a quoted price.",
    plugins: SCHOLAR_PRO,
    highlights: ["Everything in Scholar Pro", "Multi-campus roll-up", "Quoted per campus or per student"],
  },
};

/** The plan a new self-serve school tries for 14 days: Growth, so the trial shows the ERP and the intelligence layer. */
export const TRIAL_PLAN: PlanId = "growth";

/** Add-ons that a plan can switch on, in the order HQ shows them. website_core is never toggled on its own. */
export const SELLABLE_ADDONS: readonly PluginKey[] = [
  "school_erp", "admission_crm", "cbse_disclosure", "dpdp_vault", "fee_recovery", "whatsapp_hub", "principal_pulse", "parent_ai",
  "ops_intelligence", "transport_compliance", "ai_suite", "academic_intelligence", "finance_intelligence", "tally_connector", "attendance_adms", "aira_assistant",
];

/**
 * Aira, the school assistant: included in Scholar Pro and Enterprise, an add-on for the other plans. "website" puts it on
 * the school website only; "complete" adds the portals (parents, students, staff). Ex-GST, rupees a year.
 */
export const AIRA_PRICING = { website: 9_999, complete: 24_999, completeLarge: 39_999, largeAbove: 1_000 } as const;
export type AiraScope = "website" | "complete";

export const ADDON_LABEL: Readonly<Record<PluginKey, string>> = {
  website_core: "School website", cbse_disclosure: "CBSE disclosure", dpdp_vault: "DPDP vault", admission_crm: "Admission CRM",
  school_erp: "School ERP", fee_recovery: "Fee recovery", whatsapp_hub: "WhatsApp hub", principal_pulse: "Principal Pulse", parent_ai: "Parent AI", aira_assistant: "Aira school assistant",
  ops_intelligence: "Early warnings", transport_compliance: "Transport compliance", ai_suite: "Institutional AI", academic_intelligence: "Academic intelligence",
  finance_intelligence: "Financial intelligence", tally_connector: "TallyPrime", attendance_adms: "Biometric attendance",
};

export const isPlanId = (v: unknown): v is PlanId => typeof v === "string" && (PLAN_IDS as readonly string[]).includes(v);

/** Percentage off the standard price during the launch offer (0 when there is none). */
export function offerPercent(p: Plan): number {
  if (!p.standardYearly || !p.offerYearly || p.offerYearly >= p.standardYearly) return 0;
  return Math.round((1 - p.offerYearly / p.standardYearly) * 100);
}

/** True on and before the last day of the launch offer (India time). */
export function offerActive(now: Date = new Date()): boolean {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return ist <= OFFER_ENDS;
}

/** The plugins a plan switches on for a school's board: Appendix IX only for CBSE schools. */
export function pluginsFor(plan: PlanId, board?: string | null): PluginKey[] {
  return PLANS[plan].plugins.filter((k) => k !== "cbse_disclosure" || !board || board.toUpperCase() === "CBSE");
}

/** The smallest plan whose cap fits the school (website-only schools choose that plan themselves). */
export function planForStudents(students: number): PlanId {
  if (students <= 400) return "foundation";
  if (students <= 1_000) return "growth";
  if (students <= 2_200) return "scholar_pro";
  return "enterprise";
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** One-time and usage-based extras, shown under the plans and used by the FAQ and Eklavya. Ex-taxes, rupees. */
export interface Extra { id: string; name: string; price: string; note: string }
export const LAUNCH_FEE = { full: 14_999, early: 7_499, earlyUntil: "2027-03-15" } as const;
export const EXTRAS: readonly Extra[] = [
  { id: "launch", name: "Turnkey launch", price: `${rupees(LAUNCH_FEE.full)} one-time`, note: `Data migration, setup and staff training. ${rupees(LAUNCH_FEE.early)} for schools that sign before 15 March 2027.` },
  { id: "overflow", name: "Extra students", price: `${rupees(OVERFLOW_PACK.rupeesPerYear)} per ${OVERFLOW_PACK.students} students / year`, note: "Just over your plan's cap? Add a pack instead of moving up a plan." },
  { id: "domain", name: "Managed domain + SSL", price: "₹1,999 / year", note: "Your school's own .in or .com address, renewed and secured for you." },
  { id: "whatsapp", name: "WhatsApp messages", price: "Prepaid wallet", note: "Meta's message rate plus our service margin, recharged in advance, so the balance can never go negative." },
  { id: "sms", name: "TRAI DLT SMS", price: "₹7,499 setup + ₹0.25 / SMS", note: "Registered templates and sender ID for fee and attendance SMS." },
  { id: "app", name: "White-label parent app", price: "₹24,999 + ₹9,999 / year", note: "Your school's own app in the Play Store and App Store." },
  { id: "aira", name: "School assistant (Aira)", price: `From ${rupees(AIRA_PRICING.website)} / year`, note: `Your school's own assistant, with its own name and face. It answers parents and visitors from your school's information, notices and calendar. On your website: ${rupees(AIRA_PRICING.website)} / year. Website and portals: ${rupees(AIRA_PRICING.complete)} / year up to ${AIRA_PRICING.largeAbove.toLocaleString("en-IN")} students, ${rupees(AIRA_PRICING.completeLarge)} above. Included in Scholar Pro and Enterprise. It is switched on for your school as soon as you buy it.` },
];

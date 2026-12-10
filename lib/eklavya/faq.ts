import { SWITCH_CREDIT_MAX_MONTHS } from "@/lib/pricing/config";
import { EXTRAS, OFFER_ENDS, OFFER_LOCK_YEARS, PLAN_IDS, PLANS, offerPercent } from "@/lib/plans/catalog";
import { TRIAL_DAYS } from "@/lib/marketing/catalog";
import { SUPPORT_EMAIL } from "./config";

/**
 * The approved FAQ: one source for the public /faq page, Eklavya's quick questions and Eklavya's knowledge base.
 * Prices are read from lib/plans/catalog, never typed here, so the FAQ can never drift from the pricing page.
 * Links point only to pages that exist on dronaiq.in.
 */
export interface FaqEntry { id: string; q: string; a: string }
export interface FaqGroup { id: string; title: string; blurb: string; items: FaqEntry[] }

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const priced = PLAN_IDS.map((id) => PLANS[id]).filter((p) => p.offerYearly !== null);
const offerEnds = new Date(`${OFFER_ENDS}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const planLine = (p: (typeof priced)[number]) =>
  `${p.name}${p.maxStudents ? ` (up to ${p.maxStudents.toLocaleString("en-IN")} students)` : ""}: ${inr(p.offerYearly!)} a year${offerPercent(p) > 0 ? ` (launch offer, ${offerPercent(p)}% off the standard ${inr(p.standardYearly!)})` : ""}`;

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "getting-started",
    title: "Getting started",
    blurb: "What DronaIQ is, who it is for, and how a school goes live.",
    items: [
      {
        id: "what-is-dronaiq",
        q: "What is DronaIQ?",
        a: "DronaIQ is an AI-native School Operating System and website platform for Indian K-12 schools. One account gives your school a website, a staff admin console, and four role portals (Principal, Teacher, Student and Parent), with modules for admissions, attendance, timetable, homework, exams and report cards, fees, accounting, HR and payroll, campus operations, compliance and AI. [See the platform](/platform)",
      },
      {
        id: "name",
        q: "Where does the name DronaIQ come from?",
        a: "From Dronacharya, the great teacher of the Mahabharata. DronaIQ is school management software, a school ERP and website platform for Indian K-12 schools. It has nothing to do with drones.",
      },
      {
        id: "who-is-it-for",
        q: "Which schools is DronaIQ built for?",
        a: "Indian K-12 schools: CBSE, ICSE, State board and IB. CBSE schools also get the Appendix IX mandatory disclosure page set up automatically. DronaIQ is not built for colleges today. [See how it helps each team](/solutions/principals)",
      },
      {
        id: "start-trial",
        q: "How do I start the free trial?",
        a: `Choose [Start free trial](/signup), sign up with Google or your work email, then set up your school in three short steps: your school (name, city, board, size and your web address), choose a look for your website, and launch. Your school gets its own website at dronaiq.in/s/your-school and a ${TRIAL_DAYS}-day free trial. No card is needed to start.`,
      },
      {
        id: "trial-includes",
        q: "What is included in the trial?",
        a: `The trial lasts ${TRIAL_DAYS} days and starts with your full school website, the DPDP consent vault and the Admission CRM. CBSE schools also get the CBSE Appendix IX disclosure. You can add more modules from Plan & Billing in your dashboard at any time.`,
      },
      {
        id: "see-demo",
        q: "Can I see DronaIQ before signing up?",
        a: "Yes. Open the [live demo](/demo) to explore a sample school, take the [product tour](/resources/product-tour), or [contact us](/company/contact) to book a guided demo for your team.",
      },
      {
        id: "hindi",
        q: "Does DronaIQ support Hindi?",
        a: "Yes. School websites, the DPDP privacy check, the School AI Companion and plain-language leadership questions work in English and हिन्दी.",
      },
    ],
  },
  {
    id: "pricing",
    title: "Plans and pricing",
    blurb: "Annual plans by school size, the launch offer, extras and upgrades.",
    items: [
      {
        id: "how-priced",
        q: "How much does DronaIQ cost?",
        a: `One annual price per school, by size: ${priced.map(planLine).join("; ")}. Above 2,200 students or for several campuses, Enterprise is quoted. Prices exclude GST where applicable. [See the plans](/pricing)`,
      },
      {
        id: "launch-offer",
        q: "What is the launch offer?",
        a: `Schools that sign an annual plan and pay upfront by ${offerEnds} get ${PLAN_IDS.map((id) => PLANS[id]).filter((p) => offerPercent(p) > 0).map((p) => `${offerPercent(p)}% off ${p.name}`).join(", ")}, and keep that price for their first ${OFFER_LOCK_YEARS} years. After the offer, the standard price applies. [See the plans](/pricing)`,
      },
      {
        id: "base-includes",
        q: "What does each plan include?",
        a: `Each plan includes the one before it. ${priced.map((p) => `${p.name}: ${p.highlights.filter((h) => !h.startsWith("Everything in")).join("; ")}`).join(". ")}.`,
      },
      {
        id: "magazine-studio",
        q: "Can DronaIQ make our school magazine and handle our social media pages?",
        a: "Yes, as an optional add-on priced separately from your plan. Our editors design your annual magazine and termly newsletters in one of 56 professional styles, and keep your school's LinkedIn, Facebook, Instagram, YouTube, X and Google Business Profile pages active on a planned calendar. Your school owns every account, nothing is posted without the principal's approval, and only photos with parental consent are used. You get a written quote before any work starts. [See the Magazine & Social Studio](/platform/school-magazine-studio)",
      },
      {
        id: "add-ons",
        q: "What extras are there, and what do they cost?",
        a: `${EXTRAS.map((x) => `${x.name}: ${x.price}`).join("; ")}. A single module outside your plan can also be added on request. [See the pricing page](/pricing)`,
      },
      {
        id: "upgrade",
        q: "Can we start small and add the AI features later?",
        a: "Yes. Start on any plan and move up whenever you are ready: open Plan & Billing in your dashboard and choose Upgrade, or ask to add a single module. Everything you already have stays as it is, and the new features switch on the same day.",
      },
      {
        id: "whatsapp-cost",
        q: "How is WhatsApp messaging charged?",
        a: "WhatsApp messages are metered at 1.25x Meta's INR Cloud API rates through a prepaid wallet. Messages are paid for before they are sent, so there are no surprise bills and the balance can never go negative. Parent AI replies on WhatsApp are metered the same way; in-app use is unlimited.",
      },
      {
        id: "switch-credit",
        q: "We have already paid our current vendor for the year. Do we pay twice?",
        a: `No. Show us the invoice and we credit the months you have prepaid, up to ${SWITCH_CREDIT_MAX_MONTHS} months, so you don't pay twice while you switch. This is subject to invoice verification.`,
      },
      {
        id: "gst-invoice",
        q: "Do you give GST invoices?",
        a: "Yes. Every subscription payment has an invoice in Plan & Billing in your dashboard, with any GST shown separately.",
      },
    ],
  },
  {
    id: "modules",
    title: "Modules and plugins",
    blurb: "How modules work, and how to switch one on.",
    items: [
      {
        id: "what-modules",
        q: "Which modules does DronaIQ have?",
        a: "Modules are grouped into four areas: Student, Portals & Academics; Finance, Accounting & HR; Campus Operations & Student Life; and AI, Campus Intelligence & Governance. Each module page shows whether it is available today, an optional add-on, or on the roadmap. [Browse every module](/platform)",
      },
      {
        id: "switch-on-module",
        q: "How do I switch on a module?",
        a: "Sign in and open Plan & Billing in your dashboard. A module your plan does not include shows as \"Available in Marketplace\" in the menu; choose it there to add it. A module that is switched on appears in your menu straight away for the roles allowed to use it.",
      },
      {
        id: "add-students",
        q: "How do I add students and staff?",
        a: "Sign in and open Students & Staff in your dashboard. Choose Set up classes once (Nursery to Class 12, sections A and B), then Add student with the parent's name and mobile, and Add staff for your teachers and office team. You can assign each teacher to their classes and subjects from the same page.",
      },
      {
        id: "invite-people",
        q: "How do teachers and parents get their login?",
        a: "From Students & Staff, choose Invite next to a staff member, or Invite the parent after adding a student. DronaIQ creates a one-time link you can send on WhatsApp or email. The person opens it, signs in with Google or their email, and lands in their own portal. Links work for 7 days.",
      },
      {
        id: "roles-access",
        q: "Who in my school can see what?",
        a: "Access follows each person's role. Principals see everything; trustees can view but not change; admin staff handle fees, admissions, disclosures and consents; accountants handle fees and TallyPrime; teachers see their own classes and attendance. Parents and students only use their own portal.",
      },
      {
        id: "portals",
        q: "What are the four portals?",
        a: "Principal Command Centre (school KPIs, approvals, communication and governance), Teacher Workspace (timetable, classes, homework and parent notes), Student Learning Workspace (classes, homework, attendance and results) and Parent Portal (attendance, fees, report cards and circulars). Each person is taken to the right one when they sign in.",
      },
      {
        id: "ai-safety",
        q: "How does DronaIQ keep AI safe around children's data?",
        a: "Website visitors can only search documents and calendars marked public. Signed-in portals answer strictly within verified family or class links, personal identifiers are removed before any model call, answers cite school circulars, and drafts always need human approval.",
      },
    ],
  },
  {
    id: "websites",
    title: "School websites and compliance",
    blurb: "Your school's website, CBSE disclosure and DPDP.",
    items: [
      {
        id: "website-address",
        q: "What will my school website's address be?",
        a: "You choose it during set-up: dronaiq.in/s/your-school. Your own domain (for example www.yourschool.edu.in) can be connected later; [contact us](/company/contact) and we will help you verify it.",
      },
      {
        id: "themes",
        q: "Can I choose how the website looks?",
        a: "Yes. Pick one of 12 layouts and a colour palette when you set up, and change it later without losing content. Foundation and above include all 147 palettes and 33 premium hero designs; Website + Admissions includes 120 palettes and three of the premium designs. Try them on the [demo school](/demo). [See all designs](/websites/themes)",
      },
      {
        id: "cbse-disclosure",
        q: "Does DronaIQ handle CBSE Appendix IX mandatory disclosure?",
        a: "Yes. CBSE schools get the mandatory public disclosure page with document expiry reminders, so it stays current. [CBSE disclosure guide](/resources/cbse-disclosure-guide)",
      },
      {
        id: "dpdp",
        q: "Is DronaIQ ready for India's DPDP Act?",
        a: "The DPDP Consent Vault is part of the base plan: parental consent, notices, consent withdrawal, erasure requests and breach handling. Try the free [DPDP readiness check](/dpdp-readiness-check).",
      },
    ],
  },
  {
    id: "integrations",
    title: "Integrations and payments",
    blurb: "WhatsApp, TallyPrime, biometrics and online fees.",
    items: [
      {
        id: "integrations-list",
        q: "Which tools does DronaIQ connect with?",
        a: "WhatsApp Business (on your own number), TallyPrime, biometric attendance devices (ADMS), online payments and transport compliance. [See the integrations](/integrations)",
      },
      {
        id: "online-fees",
        q: "Can parents pay fees online?",
        a: "Yes. Parents pay from the Parent Portal by UPI and other online methods, and payments are matched to their child's dues automatically. The Fee Recovery add-on adds reminders and UPI AutoPay.",
      },
    ],
  },
  {
    id: "account",
    title: "Account and sign-in",
    blurb: "Signing in, passwords and your data.",
    items: [
      {
        id: "sign-in-ways",
        q: "How can I sign in?",
        a: "With Google, with your email and password, or with a 6-digit code sent to your email. [Sign in](/login)",
      },
      {
        id: "forgot-password",
        q: "I forgot my password. What do I do?",
        a: "Open [Forgot password](/forgot-password), enter your email, and we send a secure reset link. The link works on any device. If you signed up with Google, you can simply use Continue with Google.",
      },
      {
        id: "data-safety",
        q: "Is my school's data kept separate and safe?",
        a: "Yes. Every school's data is isolated at the database level, so one school can never see another's. Sign-in is verified on the server for every request. [Security & privacy](/company/security)",
      },
    ],
  },
  {
    id: "support",
    title: "Help and support",
    blurb: "How to reach a person.",
    items: [
      {
        id: "contact-support",
        q: "How do I reach the DronaIQ team?",
        a: `Ask Eklavya, our support assistant, from the chat button on any page. Eklavya can create a support ticket or connect you with a person. You can also write to ${SUPPORT_EMAIL} or use the [contact page](/company/contact).`,
      },
      {
        id: "talk-to-person",
        q: "Can I talk to a person?",
        a: "Yes. In the Eklavya chat, tap Talk to a person. You get a short reference code and can continue with our team on WhatsApp or Telegram.",
      },
    ],
  },
];

export const ALL_FAQS: FaqEntry[] = FAQ_GROUPS.flatMap((g) => g.items);
export const faqById = (id: unknown): FaqEntry | undefined => (typeof id === "string" ? ALL_FAQS.find((f) => f.id === id) : undefined);

/** The quick questions shown when a chat starts, chosen for where the visitor is. */
export function suggestedFaqs(context: string): FaqEntry[] {
  const ids: Record<string, string[]> = {
    website: ["what-is-dronaiq", "how-priced", "start-trial", "see-demo"],
    pricing: ["how-priced", "launch-offer", "upgrade", "add-ons"],
    onboarding: ["start-trial", "trial-includes", "website-address", "themes"],
    workspace: ["add-students", "invite-people", "switch-on-module", "contact-support"],
    portal: ["portals", "forgot-password", "online-fees", "contact-support"],
    hq: ["contact-support"],
  };
  return (ids[context] ?? ids.website!).map((id) => faqById(id)).filter((f): f is FaqEntry => Boolean(f));
}

/** Plain text of an answer (links shown as their label), for search snippets and structured data. */
export const plainAnswer = (a: string) => a.replace(/\[([^\]]+)\]\((\/[^)]*)\)/g, "$1").replace(/\*\*/g, "");

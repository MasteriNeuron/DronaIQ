import { OFFER_ENDS, OFFER_LOCK_YEARS, QUARTERLY_UPLIFT_PERCENT, LAUNCH_FEE } from "@/lib/plans/catalog";
import { COMPANY_FACTS as C, SUB_PROCESSORS } from "./company";

/**
 * DronaIQ's legal policies, written in plain English. One source for the /legal pages, the footer and the site map.
 * These are careful drafts that describe how the product actually works; have them reviewed by a lawyer before relying on them.
 */
export type Block = string | { list: string[] } | { table: { cols: string[]; rows: string[][] } };
export interface PolicySection { id: string; h: string; blocks: Block[] }
export interface Policy {
  slug: "privacy-policy" | "terms" | "refund-policy" | "service-delivery" | "grievance-redressal" | "cookie-policy";
  title: string;
  /** Short name for the footer. */
  short: string;
  icon: string;
  description: string;
  intro: string;
  glance: { icon: string; title: string; text: string }[];
  sections: PolicySection[];
}

const offerEnds = new Date(`${OFFER_ENDS}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const contact = `${C.legalName}, ${C.address}. Email: ${C.supportEmail}.`;

const PRIVACY: Policy = {
  slug: "privacy-policy",
  title: "Privacy Policy",
  short: "Privacy Policy",
  icon: "ShieldCheck",
  description: "How DronaIQ collects, uses, protects and shares personal data, including children's data, under India's Digital Personal Data Protection Act, 2023.",
  intro: `This policy explains what personal data ${C.brand} handles, why, and the choices you have. It is written for school leaders, staff, parents, students and visitors to dronaiq.in. It follows the Digital Personal Data Protection Act, 2023 (DPDP Act) and the Information Technology Act, 2000.`,
  glance: [
    { icon: "Building", title: "Schools own their data", text: "For student, parent and staff records, the school decides what is collected. We process it only on the school's instructions." },
    { icon: "MapPin", title: "Stored in India", text: "School records are kept in a database in Mumbai, India, with each school's data kept separate from every other school." },
    { icon: "Eye", title: "No ads, no selling", text: "We never sell personal data, never show advertising, and never track or profile children." },
    { icon: "Scale", title: "Your rights", text: "Ask to see, correct or erase your data, or raise a grievance. We reply within the times set out below." },
  ],
  sections: [
    { id: "roles", h: "Who is responsible for your data", blocks: [
      `${C.legalName} ("${C.brand}", "we", "us") operates the ${C.brand} website, the school console, the role portals and the school websites hosted on ${C.brand}.`,
      { list: [
        "School records (students, parents, staff, attendance, marks, fees and similar): the school is the Data Fiduciary. We are its Data Processor and use the data only to provide the service to that school.",
        "Your own account as a school leader or administrator, enquiries you send us, support chats and tickets, and visits to dronaiq.in: we are the Data Fiduciary.",
      ] },
      "If you are a parent, student or staff member and have a question about your school records, contact your school first. We will help the school answer you.",
    ] },
    { id: "collect", h: "What we collect", blocks: [
      { table: { cols: ["Who", "What", "Where it comes from"], rows: [
        ["School leaders and staff", "Name, email, phone, role, school, sign-in records", "You, your school, or Google if you sign in with Google"],
        ["Students and parents", "The records the school enters: name, class, guardian details, attendance, marks, fees, documents, consents", "The school"],
        ["Website visitors", "Pages visited, device and browser type, approximate location from the IP address (kept as a one-way hash for security)", "Your browser"],
        ["Enquiries and support", "Name, school, email or phone, your message, chat transcripts with Eklavya", "You"],
        ["Payments", "Amount, date, payment reference and status. Card, UPI and bank details are handled by the payment provider, never stored by us", "The payment provider"],
      ] } },
    ] },
    { id: "use", h: "How we use it", blocks: [
      { list: [
        "To provide and secure the service: sign-in, the console and portals, school websites, fees, reports and messages the school chooses to send.",
        "To answer enquiries, give support, and resolve tickets and grievances.",
        "To bill schools for their plan and keep tax and accounting records the law requires.",
        "To keep the service safe: rate limits, fraud and abuse checks, audit logs of sensitive changes.",
        "To improve the product using aggregated, de-identified usage information only.",
      ] },
      "We process personal data on the basis of consent, or for legitimate uses the DPDP Act allows, such as providing a service you or your school asked for and meeting legal obligations.",
    ] },
    { id: "children", h: "Children's data", blocks: [
      "Most students are under 18. The school is responsible for obtaining verifiable consent from a parent or lawful guardian before entering a child's data, and DronaIQ provides a consent ledger to record it.",
      { list: [
        "We do not track, behaviourally monitor or profile children, and we do not show advertising to anyone.",
        "Photos of students on a school website are shown only when the school has recorded guardian consent for public display.",
        "Parents see only their own children's records, and students only their own.",
      ] },
    ] },
    { id: "ai", h: "Artificial intelligence", blocks: [
      "Some features use AI to answer questions and draft summaries. Before school records are sent to an AI model, we remove personal identifiers such as names and phone numbers. Answers are grounded in the school's own approved documents, and AI never takes an action without a person approving it.",
      "Eklavya, our support assistant on dronaiq.in, sends your question and your first name to the AI model to answer you. Do not share passwords, OTPs, card or bank details in any chat.",
      "We do not use school records to train AI models.",
    ] },
    { id: "sharing", h: "Who we share it with", blocks: [
      "We share personal data only with service providers that help us run DronaIQ, under contracts that require them to protect it and use it only for that purpose:",
      { table: { cols: ["Type of provider", "What they do", "Where"], rows: SUB_PROCESSORS.map((s) => [s.name, s.purpose, s.location]) } },
      "Schools that need the names of our current providers for their own records can ask us; we share them under a confidentiality agreement.",
      "We may also disclose data when the law requires it, for example to comply with a court order, and we will tell the affected school unless the law forbids it. We never sell personal data.",
    ] },
    { id: "storage", h: "Where it is stored and for how long", blocks: [
      "School records are stored in India (Mumbai). Some providers listed above, such as the AI model provider, may process limited data outside India, as permitted by the DPDP Act.",
      { list: [
        "School records: for as long as the school uses DronaIQ, then exported to the school on request and deleted within 90 days of the subscription ending, unless the law requires us to keep them longer.",
        "Billing and tax records: 8 years, as Indian tax law requires.",
        "Support chats and tickets: up to 2 years, then deleted.",
        "Security logs: up to 1 year.",
      ] },
    ] },
    { id: "security", h: "How we protect it", blocks: [
      { list: [
        "Each school's data is isolated by database rules that check the school and the person's role on every request.",
        "Encryption in transit (HTTPS) everywhere, and encryption at rest for the database and stored files.",
        "Messaging credentials and integration keys are encrypted with keys kept outside the database.",
        "Sensitive actions (refunds, payroll, deletions, consent changes) are recorded in an audit log that cannot be edited.",
        "Access by our team is limited to what is needed to support a school, and is logged.",
      ] },
      "If a personal data breach occurs, we will inform the affected schools and the Data Protection Board of India as the DPDP Act requires.",
    ] },
    { id: "rights", h: "Your rights", blocks: [
      "Under the DPDP Act you may ask to access a summary of your personal data, correct or complete it, erase it, withdraw consent, and nominate someone to exercise these rights for you. For school records, the school acts on these requests; we help it do so.",
      `Write to ${C.privacyEmail}. We acknowledge requests within 48 hours and respond within 30 days. If you are not satisfied, see our Grievance Redressal policy, and you may also approach the Data Protection Board of India.`,
    ] },
    { id: "cookies", h: "Cookies", blocks: ["We use only the cookies needed to sign you in, keep you signed in securely and remember small preferences. See our Cookie Policy for the full list."] },
    { id: "changes", h: "Changes to this policy", blocks: [`We will post any change here with a new effective date, and tell school administrators by email before a significant change takes effect. This version is effective from ${C.effectiveDate}.`] },
    { id: "contact", h: "Contact", blocks: [contact, `Grievance Officer: ${C.grievanceOfficer.name}, ${C.grievanceOfficer.email}.`] },
  ],
};

const TERMS: Policy = {
  slug: "terms",
  title: "Terms of Service",
  short: "Terms of Service",
  icon: "Gavel",
  description: "The agreement between DronaIQ and the schools and people who use it: accounts, plans and billing, data ownership, acceptable use and liability.",
  intro: `These Terms are an agreement between ${C.legalName} and the school (or the person acting for it) that creates a ${C.brand} account, and every person who uses ${C.brand}. By creating an account or using the service you agree to them.`,
  glance: [
    { icon: "Building", title: "Your data stays yours", text: "The school owns its records and can export them at any time, including after it leaves." },
    { icon: "Receipt", title: "Clear annual billing", text: "Plans are billed yearly in advance. No hidden fees; any GST is shown separately." },
    { icon: "Undo2", title: "Fair exit", text: "Cancel any time. We export your data and delete it within 90 days." },
    { icon: "Scale", title: "Indian law", text: `Governed by the laws of India, with courts in ${C.jurisdiction}.` },
  ],
  sections: [
    { id: "service", h: "The service", blocks: [`${C.brand} provides a school website, a school administration console, role portals for principals, teachers, parents and students, and related modules and AI features, as described on dronaiq.in. What a school can use depends on its plan and the add-ons it has bought.`] },
    { id: "accounts", h: "Accounts", blocks: [
      { list: [
        "The person who creates a school account confirms they are authorised to act for the school.",
        "Keep sign-in details private. You are responsible for activity under your account; tell us at once if you suspect misuse.",
        "School administrators decide who is invited, and with which role. Remove people who should no longer have access.",
      ] },
    ] },
    { id: "school-duties", h: "The school's responsibilities", blocks: [
      { list: [
        "Collect and enter personal data lawfully, with the consents the DPDP Act requires, including verifiable parental consent for children.",
        "Check what you publish on your school website and in circulars, including the accuracy of CBSE disclosure documents.",
        "Review AI-generated drafts and figures before acting on them. AI output can be wrong.",
      ] },
    ] },
    { id: "acceptable-use", h: "Acceptable use", blocks: [
      "Do not use DronaIQ to break the law, harm children, send spam or unsolicited marketing, upload malware, try to access another school's data, probe or overload the service, resell it without our written agreement, or copy it to build a competing product.",
      "We may suspend access that puts other schools, children or the service at risk, and will tell you why unless the law prevents us.",
    ] },
    { id: "plans", h: "Plans, trial and billing", blocks: [
      { list: [
        "Every new school gets a free 14-day trial. No payment details are needed; at the end of the trial, choose a plan to keep going.",
        `Plans are priced per school per year and billed in advance. Quarterly billing, where offered, costs ${QUARTERLY_UPLIFT_PERCENT}% more.`,
        `Launch offer: schools that sign an annual plan and pay upfront by ${offerEnds} pay the offer price, which stays the same for their first ${OFFER_LOCK_YEARS} years.`,
        `One-time services such as Turnkey launch (₹${LAUNCH_FEE.full.toLocaleString("en-IN")}) and usage-based services such as the WhatsApp wallet and SMS are billed as shown on the pricing page.`,
        "Prices exclude GST where applicable. Invoices are available in Plan & Billing.",
        "We will give at least 30 days' notice of a price change, which applies from your next renewal.",
      ] },
      "If payment is overdue by more than 15 days we may limit the account to read-only access after notice; we never delete data because of a late payment without the notice described below.",
    ] },
    { id: "data", h: "Data ownership, export and deletion", blocks: [
      "The school owns its data. We use it only to provide the service, as described in our Privacy Policy.",
      "A school can export its records at any time. When a subscription ends, we keep the data for 90 days so the school can export it, then delete it, unless the school asks for earlier deletion or the law requires us to keep it.",
    ] },
    { id: "ip", h: "Intellectual property", blocks: [`${C.brand}, its software, design and content belong to ${C.legalName}. The school keeps all rights in its own content and data, and gives us a licence to host and display it only to provide the service.`] },
    { id: "availability", h: "Availability and support", blocks: [`We work to keep DronaIQ available at all times, apart from planned maintenance, which we schedule outside school hours where we can. Support is provided as described on our Support page, during ${C.supportHours}.`] },
    { id: "liability", h: "Warranties and liability", blocks: [
      "DronaIQ is provided with reasonable skill and care. Apart from that, and to the extent the law allows, it is provided as is, and we do not promise that it will be free of every error.",
      "Neither party is liable for indirect or consequential losses. Our total liability in any 12 months is limited to the fees the school paid us in those 12 months. Nothing limits liability that cannot be limited by law.",
    ] },
    { id: "termination", h: "Ending the agreement", blocks: ["A school may stop using DronaIQ at any time from Plan & Billing or by writing to us; see our Refund & Cancellation Policy. We may end the agreement for a serious breach of these Terms that is not fixed within 15 days of notice."] },
    { id: "law", h: "Governing law and disputes", blocks: [`These Terms are governed by the laws of India. We will first try to resolve any dispute through our grievance process. Courts in ${C.jurisdiction} have exclusive jurisdiction.`] },
    { id: "changes", h: "Changes", blocks: [`We may update these Terms and will give 30 days' notice of significant changes. This version is effective from ${C.effectiveDate}.`] },
    { id: "contact", h: "Contact", blocks: [contact] },
  ],
};

const REFUNDS: Policy = {
  slug: "refund-policy",
  title: "Refund & Cancellation Policy",
  short: "Refunds & Cancellation",
  icon: "Undo2",
  description: "How cancelling a DronaIQ plan works, when payments are refunded, and how long refunds take.",
  intro: "We want schools to stay because DronaIQ works for them, not because leaving is hard. This policy explains how to cancel and when you get money back.",
  glance: [
    { icon: "Sparkles", title: "Try free first", text: "14 days free, no card needed, nothing to cancel." },
    { icon: "Undo2", title: "14-day refund", text: "Not happy in the first 14 days after your first annual payment? Get a full refund of the plan fee." },
    { icon: "Wallet", title: "Wallet balance returned", text: "Unused prepaid WhatsApp or SMS credit is refunded when you leave." },
    { icon: "Timer", title: "Refunds in 7 to 10 days", text: "Approved refunds go back to the original payment method." },
  ],
  sections: [
    { id: "cancel", h: "How to cancel", blocks: [
      `Cancel from Plan & Billing in your dashboard, or write to ${C.supportEmail} from the school's registered email. Cancellation stops the next renewal; you keep access until the end of the period you paid for, and can export your data at any time.`,
    ] },
    { id: "refunds", h: "When we refund", blocks: [
      { table: { cols: ["Payment", "Refund"], rows: [
        ["Free trial", "Nothing is charged."],
        ["First annual plan payment", "Full refund if you cancel within 14 days of payment."],
        ["After 14 days, or a renewal", "No refund for the remaining months; access continues until the end of the paid period."],
        ["Turnkey launch fee", "Fully refundable until onboarding work starts; not refundable once data migration or training has begun."],
        ["WhatsApp or SMS wallet", "Unused balance refunded on request when the school leaves, less any charges already incurred with the messaging provider."],
        ["Duplicate or wrong payment", "Always refunded in full."],
      ] } },
      "If DronaIQ is unavailable for long stretches through our fault, we will offer service credit or a partial refund in proportion to the time lost.",
    ] },
    { id: "process", h: "How refunds are paid", blocks: [`Approved refunds are paid to the original payment method within 7 to 10 working days; the time for the money to reach your account depends on your bank. For NEFT payments we refund to the bank account the payment came from. Write to ${C.supportEmail} with the invoice number.`] },
    { id: "school-fees", h: "Fees parents pay to schools", blocks: ["When parents pay school fees through DronaIQ, the payment goes to the school's own payment account. Refunds of school fees are decided by the school under its own fee policy; DronaIQ carries out a refund only when the school approves it."] },
    { id: "contact", h: "Contact", blocks: [contact] },
  ],
};

const DELIVERY: Policy = {
  slug: "service-delivery",
  title: "Service Delivery Policy",
  short: "Service Delivery",
  icon: "Rocket",
  description: "How and when DronaIQ is delivered: an online service, ready to use within minutes, with no physical shipping.",
  intro: `${C.brand} is software delivered online. Nothing is shipped. This page explains when you get access after you sign up or pay.`,
  glance: [
    { icon: "Zap", title: "Minutes, not weeks", text: "A new school's website and console are ready right after sign-up." },
    { icon: "BadgeCheck", title: "Paid plans same day", text: "Plan features switch on within one working day of payment confirmation." },
    { icon: "Truck", title: "No shipping", text: "Everything is delivered online; there are no physical goods." },
  ],
  sections: [
    { id: "access", h: "When you get access", blocks: [
      { list: [
        "Free trial: immediately after you sign up and confirm your email.",
        "Paid plan or add-on: within one working day of the payment being confirmed (usually within minutes for online payments).",
        "Turnkey launch: we agree a schedule with you; typical data migration and training take 1 to 3 weeks depending on the school's size and records.",
        "Custom domain: live within 48 hours of the domain's DNS pointing to DronaIQ.",
      ] },
    ] },
    { id: "where", h: "How it is delivered", blocks: ["DronaIQ works in any modern web browser on a computer, tablet or phone. Sign-in details for staff, parents and students are sent by the school through invitation links by email or WhatsApp."] },
    { id: "problems", h: "If something does not arrive", blocks: [`If access is not active within the times above, write to ${C.supportEmail} or use Eklavya on dronaiq.in and we will fix it the same working day.`] },
    { id: "contact", h: "Contact", blocks: [contact] },
  ],
};

const GRIEVANCE: Policy = {
  slug: "grievance-redressal",
  title: "Grievance Redressal",
  short: "Grievance Redressal",
  icon: "Scale",
  description: "How to raise a complaint or a data-protection grievance with DronaIQ, who handles it, and how quickly we respond.",
  intro: "If something has gone wrong, we want to hear about it and fix it. This page sets out how to raise a grievance, including about personal data under the DPDP Act and the IT Rules.",
  glance: [
    { icon: "Ticket", title: "Raise it", text: "By email, through Eklavya, or by WhatsApp." },
    { icon: "Clock", title: "Acknowledged in 24 hours", text: "You get a reference number within 24 hours." },
    { icon: "CheckCircle2", title: "Resolved in 15 days", text: "Most grievances are resolved well within 15 days." },
  ],
  sections: [
    { id: "officer", h: "Grievance Officer", blocks: [`${C.grievanceOfficer.name}. Email: ${C.grievanceOfficer.email}. Address: ${C.address}.`] },
    { id: "how", h: "How to raise a grievance", blocks: [
      { list: [
        `Email ${C.grievanceOfficer.email} with the subject "Grievance", your name, school, contact details and what happened.`,
        "Or open Eklavya on dronaiq.in and choose Create a ticket.",
        "For school records (marks, attendance, fees), please also inform your school; the school is responsible for those records and we will work with it.",
      ] },
    ] },
    { id: "timelines", h: "What happens next", blocks: [
      { table: { cols: ["Step", "When"], rows: [
        ["Acknowledgement with a reference number", "Within 24 hours"],
        ["Update if we need more information", "Within 3 working days"],
        ["Resolution", "Within 15 days"],
        ["Urgent: a child's safety or a data breach", "Treated immediately"],
      ] } },
      "If you are not satisfied with our response to a personal-data grievance, you may approach the Data Protection Board of India.",
    ] },
    { id: "contact", h: "Contact", blocks: [contact] },
  ],
};

const COOKIES: Policy = {
  slug: "cookie-policy",
  title: "Cookie Policy",
  short: "Cookie Policy",
  icon: "Cookie",
  description: "The few cookies and browser storage items DronaIQ uses, why, and how long they last. No advertising or tracking cookies.",
  intro: "DronaIQ uses only what it needs to work and to keep your account secure. We do not use advertising cookies or third-party tracking.",
  glance: [
    { icon: "Lock", title: "Essential only", text: "Cookies for signing in and security." },
    { icon: "Eye", title: "No tracking", text: "No advertising, no cross-site tracking, no profiling." },
  ],
  sections: [
    { id: "list", h: "What we use", blocks: [
      { table: { cols: ["Name", "Purpose", "How long"], rows: [
        ["sb-…-auth-token", "Keeps you signed in securely", "Until you sign out, refreshed while you use DronaIQ"],
        ["dq_invite", "Remembers an invitation link while you sign up", "7 days"],
        ["eklavya_s", "Keeps your Eklavya support chat together", "120 days"],
        ["dq_offer_seen (browser storage)", "Shows the offer popup at most once a day", "Until you clear browser data"],
              ] } },
    ] },
    { id: "control", h: "Your choices", blocks: ["You can block or delete cookies in your browser settings. If you block the sign-in cookie, you will not be able to sign in."] },
    { id: "contact", h: "Contact", blocks: [contact] },
  ],
};

export const POLICIES: readonly Policy[] = [PRIVACY, TERMS, REFUNDS, DELIVERY, GRIEVANCE, COOKIES];
export const policyBySlug = (slug: string) => POLICIES.find((p) => p.slug === slug);

/** The page address of a policy. */
export const legalHref = (slug: Policy["slug"]) => ["", "legal", slug].join("/");

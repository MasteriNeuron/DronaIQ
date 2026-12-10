/**
 * Search intent for every indexable page: the title people search for, a description that answers it, and the
 * keyword set the page targets. One place, so titles, descriptions and keywords stay consistent and unique across
 * the sitemap. Titles are written for search results (≈ 50–60 characters before " | DronaIQ"); descriptions are
 * 120–160 characters and lead with what the searcher wants.
 *
 * Research basis: high-intent Indian K-12 searches ("school management software", "school ERP software India",
 * "fee management software for schools", "CBSE mandatory disclosure", "school website builder"), plus the
 * role and module long-tail each page answers.
 */
import { PLANS } from "@/lib/plans/catalog";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
export interface PageSeo { title?: string; description?: string; keywords: string[] }

const CORE = ["DronaIQ", "school management software India", "school ERP"];

export const PAGE_SEO: Record<string, PageSeo> = {
  "/": {
    keywords: ["school management software", "school ERP software India", "school management system", "school website builder", "CBSE school ERP", "school ERP with parent app", "AI school software", "K-12 school software India"],
  },
  "/platform": {
    title: "School ERP Software: All Modules for Indian Schools",
    description: "Every DronaIQ school ERP module in one place: admissions, attendance, exams and report cards, fees, accounting, payroll, campus operations, AI and compliance.",
    keywords: ["school ERP modules", "school management system features", "school ERP software India", "all-in-one school software"],
  },
  "/pricing": {
    title: `School ERP Pricing India: Plans from ${inr(PLANS.website.offerYearly!)}/Year`,
    description: `School ERP pricing for Indian schools: website from ${inr(PLANS.website.offerYearly!)}/yr, full ERP from ${inr(PLANS.foundation.offerYearly!)}/yr, AI in Growth and Scholar Pro. 14-day free trial.`,
    keywords: ["school ERP pricing", "school management software price India", "school ERP annual plan", "school website price India", "school ERP free trial", "affordable school ERP"],
  },
  "/faq": {
    title: "School ERP FAQ: Pricing, Trial, Portals & Support",
    description: "Answers about DronaIQ school ERP: pricing, the free trial, modules and portals, school websites, CBSE disclosure, DPDP, integrations, sign-in and support.",
    keywords: ["school ERP FAQ", "school management software questions", "DronaIQ help", "school ERP support"],
  },
  "/support": {
    title: "DronaIQ Support: Help for Schools in English & Hindi",
    description: "DronaIQ support for schools: Eklavya AI help at any hour, tickets acknowledged within a day, WhatsApp and email in English and Hindi, and onboarding help.",
    keywords: ["school ERP support", "DronaIQ help", "school software customer support India"],
  },
  "/legal/privacy-policy": {
    title: "Privacy Policy | DronaIQ",
    description: "How DronaIQ collects, uses, protects and shares personal data, including children's data, under India's Digital Personal Data Protection Act, 2023.",
    keywords: ["DronaIQ privacy policy", "school ERP data privacy", "DPDP school software"],
  },
  "/legal/terms": {
    title: "Terms of Service | DronaIQ",
    description: "The agreement between DronaIQ and the schools and people who use it: accounts, plans and billing, data ownership, acceptable use and liability.",
    keywords: ["DronaIQ terms of service", "school software terms"],
  },
  "/legal/refund-policy": {
    title: "Refund & Cancellation Policy | DronaIQ",
    description: "How cancelling a DronaIQ plan works, when payments are refunded in full or in part, how unused wallet credit is returned, and how long refunds take.",
    keywords: ["DronaIQ refund policy", "school software cancellation"],
  },
  "/legal/service-delivery": {
    title: "Service Delivery Policy | DronaIQ",
    description: "How and when DronaIQ is delivered: an online school platform ready within minutes of sign-up, paid plans active within a day, and no physical shipping.",
    keywords: ["DronaIQ service delivery", "school software delivery"],
  },
  "/legal/grievance-redressal": {
    title: "Grievance Redressal | DronaIQ",
    description: "How to raise a complaint or a data-protection grievance with DronaIQ, who the grievance officer is, and how quickly we acknowledge and resolve it.",
    keywords: ["DronaIQ grievance officer", "DPDP grievance redressal school"],
  },
  "/legal/cookie-policy": {
    title: "Cookie Policy | DronaIQ",
    description: "The few cookies and browser storage items DronaIQ uses, why we use them and how long they last. Essential only, with no advertising or tracking cookies.",
    keywords: ["DronaIQ cookie policy"],
  },
  "/site-map": { title: "DronaIQ Site Map", keywords: ["DronaIQ site map", "school ERP pages"] },
  "/integrations": {
    title: "School ERP Integrations: WhatsApp, UPI, Tally, Biometric",
    description: "Connect your school ERP to WhatsApp Business, UPI and Razorpay payments, TallyPrime, eSSL/ZKTeco biometric attendance and vehicle GPS. Optional add-ons.",
    keywords: ["school ERP integrations", "WhatsApp for schools", "Tally integration for schools", "biometric attendance for schools", "UPI fee payment school"],
  },
  "/dpdp-readiness-check": {
    title: "Free DPDP Act Readiness Check for Indian Schools",
    description: "Check your school's readiness for India's DPDP Act in minutes: parental consent, children's data, notices and breach handling. Free, in English and Hindi.",
    keywords: ["DPDP Act schools", "DPDP compliance checklist", "children's data protection India", "parental consent school"],
  },
  "/resources/product-tour": {
    title: "School ERP Product Tour: Portals, Fees, Exams & AI",
    keywords: ["school ERP demo", "school management software demo", "school ERP product tour"],
  },

  // modules
  "/platform/admission-management": { title: "Admission Management Software for Schools", keywords: ["admission management software", "school admission CRM", "online admission system for schools", "enquiry management school"] },
  "/platform/school-magazine-studio": { title: "School Magazine Design & Social Media Management for Schools", keywords: ["school magazine design", "school newsletter", "school social media management", "school LinkedIn page", "school annual magazine India"] },
  "/platform/role-portals": { title: "Principal, Teacher, Student & Parent Portals", keywords: ["parent portal for schools", "teacher portal", "student portal", "school parent app India"] },
  "/platform/student-management": { title: "Student Information System for Schools", keywords: ["student information system", "student records software", "school student database", "SIS India"] },
  "/platform/attendance-management": { title: "School Attendance Management Software", keywords: ["school attendance software", "student attendance system", "staff attendance app", "biometric attendance school"] },
  "/platform/academic-management": { title: "Academic Management: Classes, Sessions & Promotion", keywords: ["academic management system", "class and section management", "student promotion software"] },
  "/platform/timetable-management": { title: "School Timetable Software & Substitution Planner", keywords: ["school timetable software", "timetable generator for schools", "teacher substitution management"] },
  "/platform/homework-and-academic-intel": { title: "Homework & Academic Progress Tracking for Schools", keywords: ["homework management app", "academic progress tracking", "learning gap analysis"] },
  "/platform/assessment-management": { title: "School Exam Management & Marks Entry Software", keywords: ["exam management software", "marks entry system", "school examination software", "CBSE exam marks"] },
  "/platform/report-cards": { title: "Report Card Software for CBSE & State Schools", keywords: ["report card software", "CBSE report card generator", "progress report software", "A4 report card"] },
  "/platform/certificate-management": { title: "Transfer Certificate Software with Verification", keywords: ["transfer certificate software", "school TC generator", "certificate verification QR"] },
  "/platform/fee-management": { title: "School Fee Management Software with UPI Payments", keywords: ["fee management software", "school fee collection software", "online fee payment school", "UPI fee collection", "fee reminder software"] },
  "/platform/accounting-and-procurement": { title: "School Accounting Software: Budgets & Procurement", keywords: ["school accounting software", "double-entry accounting for schools", "school budget software", "purchase order software school"] },
  "/platform/accounting": { title: "TallyPrime Integration for School Fees", keywords: ["Tally integration for schools", "TallyPrime school fees", "school ERP Tally sync"] },
  "/platform/hr-and-payroll": { title: "School HR & Payroll Software: Leave, Hiring, Salary", keywords: ["school payroll software", "HR software for schools", "teacher leave management", "staff salary software India"] },
  "/platform/reports-and-mis": { title: "School MIS Reports & Executive Dashboards", keywords: ["school MIS software", "school reports dashboard", "management information system school"] },
  "/platform/gate-and-assets": { title: "School Gate Pass, Visitor & Asset Management", keywords: ["school visitor management", "gate pass system school", "school asset management"] },
  "/platform/library-management": { title: "School Library Management Software", keywords: ["library management software for schools", "school library system", "book issue return software"] },
  "/platform/inventory-management": { title: "School Inventory & Store Management Software", keywords: ["school inventory software", "store management school", "stock management for schools"] },
  "/platform/health-management": { title: "Student Welfare, Infirmary & Scholarship Software", keywords: ["school infirmary software", "student health records", "scholarship management software"] },
  "/platform/activities-and-houses": { title: "School House Points, Clubs & Co-Curricular Software", keywords: ["school house system software", "co-curricular activity management", "school clubs management"] },
  "/platform/transport-management": { title: "School Transport Management & Bus Compliance", keywords: ["school transport management software", "school bus tracking", "school bus compliance"] },
  "/platform/hostel-management": { title: "School Hostel Management (Planned)", keywords: ["hostel management software for schools", "boarding school software"] },
  "/platform/school-ai-companion": { title: "School AI Assistant for Parents, Teachers & Staff", keywords: ["AI for schools", "school chatbot", "AI assistant for parents", "school knowledge base AI"] },
  "/platform/institutional-ai": { title: "Institutional AI Workspace for School Leaders", keywords: ["AI for school administration", "school AI analytics", "AI school management"] },
  "/platform/ops-intelligence": { title: "Campus Operational Intelligence & Health Checks", keywords: ["school operations dashboard", "campus intelligence", "school health check software"] },
  "/platform/principal-command-centre": { title: "Principal Dashboard & Daily 9 AM Pulse", keywords: ["principal dashboard", "school principal software", "daily school report for principal"] },
  "/platform/cbse-disclosure": { title: "CBSE Appendix IX Mandatory Disclosure Software", keywords: ["CBSE mandatory public disclosure", "CBSE Appendix IX", "CBSE disclosure format", "CBSE affiliation website requirements"] },
  "/platform/dpdp-consent-vault": { title: "DPDP Consent Vault for Schools", keywords: ["DPDP consent management", "parental consent software", "school data privacy India"] },
  "/platform/multi-campus": { title: "Multi-Campus School ERP for Trusts (Planned)", keywords: ["multi-campus school ERP", "school chain management software", "school trust software"] },

  // solutions
  "/solutions/principals": { title: "School Software for Principals", keywords: ["software for school principals", "principal dashboard India"] },
  "/solutions/administrators": { title: "School Administration Software for Office Staff", keywords: ["school administration software", "school office management"] },
  "/solutions/teachers": { title: "Teacher App: Attendance, Homework & Marks", keywords: ["teacher app India", "teacher attendance and marks app", "homework app for teachers"] },
  "/solutions/accounts-teams": { title: "School Accounts Software: Fees, Tally & Audits", keywords: ["school accounts software", "school fee accounting", "school audit software"] },
  "/solutions/parents": { title: "Parent App for Schools: Fees, Attendance, Results", keywords: ["parent app for school", "school parent communication app", "pay school fees online app"] },
  "/solutions/students": { title: "Student App: Timetable, Homework & Results", keywords: ["student app school", "student portal India", "homework and results app"] },
  "/solutions/school-trusts": { title: "School ERP for Trusts & Management Boards", keywords: ["school trust management software", "school governance software"] },

  // integrations
  "/integrations/whatsapp": { title: "WhatsApp Business for Schools: Fees & Alerts", keywords: ["WhatsApp for schools", "WhatsApp fee reminders", "school WhatsApp API"] },
  "/integrations/tallyprime": { title: "TallyPrime Integration for Schools", keywords: ["Tally for schools", "TallyPrime school ERP integration"] },
  "/integrations/payment-gateways": { title: "UPI, Razorpay & Cashfree Fee Payments for Schools", keywords: ["online fee payment gateway school", "UPI school fees", "Razorpay for schools"] },
  "/integrations/biometric": { title: "eSSL & ZKTeco Biometric Attendance for Schools", keywords: ["eSSL biometric school", "ZKTeco attendance integration", "biometric attendance ERP"] },
  "/integrations/vehicle-tracking": { title: "School Bus GPS & Vehicle Compliance", keywords: ["school bus GPS tracking", "school vehicle compliance"] },
  "/integrations/sms-and-email": { title: "TRAI DLT SMS & Email Broadcasts for Schools", keywords: ["school SMS service DLT", "bulk SMS for schools", "school email broadcast"] },
  "/integrations/online-examinations": { title: "Online Examinations for Schools", keywords: ["online exam software for schools", "online test platform school"] },

  // websites
  "/websites/school-website-builder": { title: "School Website Builder with Admissions CMS", keywords: ["school website builder", "school website design India", "school website CMS", "CBSE school website"] },
  "/websites/themes": { title: "School Website Themes: Aurora & 5 Classic Designs", keywords: ["school website templates", "school website themes", "school website design"] },
  "/websites/live-demos": { title: "Live School Website Demos", keywords: ["school website demo", "school website examples India"] },
  "/websites/cbse-disclosure-websites": { title: "CBSE Mandatory Disclosure Website for Schools", keywords: ["CBSE mandatory disclosure website", "CBSE Appendix IX website", "CBSE school website requirements"] },

  // resources, company, philosophy
  "/resources/guides": { title: "Guides for School Leaders", keywords: ["school management guide", "school leadership resources"] },
  "/resources/cbse-disclosure-guide": { title: "CBSE Mandatory Public Disclosure: Appendix IX 2026", description: "The revised CBSE Appendix IX format: all five parts, the eight self-attested documents, the 15 February 2026 deadline and a routine that keeps it current.", keywords: ["CBSE mandatory public disclosure", "CBSE Appendix IX format 2026", "CBSE Appendix IX documents list", "CBSE circular 1/2026 mandatory disclosure", "CBSE disclosure checklist"] },
  "/resources/dpdp-privacy-guide": { title: "DPDP Act for Schools: Rules 2025 and Student Data", description: "What the DPDP Act and DPDP Rules 2025 mean for schools: verifiable parental consent, the school exemption and its limits, the May 2027 date and penalties.", keywords: ["DPDP Act for schools", "DPDP Rules 2025 schools", "verifiable parental consent DPDP", "student data privacy India", "school data protection"] },
  "/resources/school-fee-collection-upi": { title: "School Fee Collection by UPI: Guide for Schools", description: "How Indian schools move fee collection to UPI without losing track of instalments, concessions, partial payments, receipts or refunds.", keywords: ["school fee collection UPI", "online school fee payment India", "school fee collection system", "school fee receipt", "fee management for schools"] },
  "/resources/cbse-affiliation-checklist": { title: "CBSE Affiliation Checklist: Documents and Norms", description: "The certificates, staffing norms and website items a CBSE school is checked against for affiliation, upgradation and extension, from the Bye-Laws.", keywords: ["CBSE affiliation checklist", "CBSE affiliation documents", "CBSE affiliation renewal documents", "CBSE pupil teacher ratio", "CBSE affiliation bye-laws"] },
  "/resources/help-centre": { title: "Help Centre", keywords: ["DronaIQ help centre", "school ERP support"] },
  "/company/about": { title: "About DronaIQ", keywords: ["about DronaIQ", "Indian school software company"] },
  "/company/why-dronaiq": { title: "Why Choose DronaIQ School ERP", keywords: ["best school ERP India", "why DronaIQ", "school ERP comparison"] },
  "/company/our-approach": { title: "Our Approach", keywords: ["DronaIQ approach"] },
  "/company/security": { title: "Security & Data Privacy at DronaIQ", keywords: ["school ERP security", "school data isolation", "secure school software"] },
  "/company/partners": { title: "Partner with DronaIQ", keywords: ["school ERP partner program", "education reseller India"] },
  "/company/contact": { title: "Contact DronaIQ: Book a School ERP Demo", keywords: ["school ERP demo request", "contact DronaIQ", "school software sales"] },
  "/philosophy/indian-educational-heritage": { title: "Indian Educational Heritage", keywords: ["Indian education heritage", "gurukul tradition"] },
  "/philosophy/guru-shishya-tradition": { title: "The Guru-Shishya Tradition", keywords: ["guru shishya parampara", "teacher student tradition India"] },
  "/philosophy/the-future-of-education": { title: "The Future of School Education in India", keywords: ["future of education India", "AI in Indian schools"] },
};

/** SEO entry for a path, always including the core brand keywords (deduplicated, at most 12). */
export function seoFor(path: string): PageSeo {
  const e = PAGE_SEO[path] ?? { keywords: [] };
  return { ...e, keywords: [...new Set([...e.keywords, ...CORE])].slice(0, 12) };
}

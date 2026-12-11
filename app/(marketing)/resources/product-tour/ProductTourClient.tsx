"use client";

import { useState, type KeyboardEvent } from "react";
import Link from "@/components/marketing/MLink";
import {
  ArrowRight,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  ClipboardList,
  Database,
  DoorOpen,
  FileCheck,
  FileText,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Lock,
  Radar,
  Receipt,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import styles from "./ProductTour.module.css";

type RoleId = "principal" | "teacher" | "student" | "parent";
type LangMode = "en" | "hi";

type RoleWorkspace = {
  id: RoleId;
  label: string;
  title: string;
  subtitle: string;
  portalNote: string;
  solutionHref: string;
  moduleHref: string;
  highlights: string[];
  metrics: { label: string; value: string; note: string }[];
  feedTitle: string;
  feedItems: { primary: string; secondary: string; badge: string }[];
};

const ROLE_WORKSPACES: RoleWorkspace[] = [
  {
    id: "principal",
    label: "Principal",
    title: "Principal Command & Institutional Oversight",
    subtitle: "Spot academic dips, fee arrears, compliance renewals, and staffing cover needs before they grow.",
    portalNote: "Dedicated Principal Command Workspace",
    solutionHref: "/solutions/principals",
    moduleHref: "/platform/principal-command-centre",
    highlights: [
      "Ask plain English or Hindi questions about school figures with clear source references",
      "Daily 7-area early-warning scans paired with calm morning Executive Briefs",
      "Fee collection progress, admissions pipeline, and senior approval queues in one place",
      "Honest data-freshness checks so missing history is marked clearly rather than guessed",
    ],
    metrics: [
      { label: "Campus Health", value: "91 / 100", note: "Sample index" },
      { label: "Daily Attendance", value: "94.2%", note: "All classes logged" },
      { label: "Compliance Alerts", value: "2 due", note: "60/30/7d window" },
    ],
    feedTitle: "Operational Intelligence Queue",
    feedItems: [
      { primary: "Class VII-B attendance dipped below 82% across 3 days", secondary: "Attendance & Welfare Check", badge: "Attention" },
      { primary: "Fire Safety Certificate renews in 7 days", secondary: "CBSE Appendix IX Tracker", badge: "Due Soon" },
      { primary: "92% Term II invoices settled or on schedule", secondary: "ClearPay Finance Sweep", badge: "Healthy" },
    ],
  },
  {
    id: "teacher",
    label: "Teacher",
    title: "Teacher Workspace & Daily Classroom Flow",
    subtitle: "Submit class attendance in under a minute, assign homework, and enter marks without duplicate paper registers.",
    portalNote: "Classroom Teacher Workspace",
    solutionHref: "/solutions/teachers",
    moduleHref: "/platform/homework-and-academic-intel",
    highlights: [
      "Class-scoped roll-call with present, absent, late, and half-day statuses",
      "Homework creation, due dates, and student submission tracking in one screen",
      "Structured mark entry feeding term moderation and printable A4 report cards",
      "Today's period timetable, learning-gap follow-up, and leave requests together",
    ],
    metrics: [
      { label: "Today's Classes", value: "5 periods", note: "Timetable synced" },
      { label: "Roll-Call Logged", value: "38 / 40", note: "Class VIII-A" },
      { label: "Homework Checked", value: "31 / 40", note: "Maths Ch. 6" },
    ],
    feedTitle: "Today's Classroom Checklist",
    feedItems: [
      { primary: "Period 2 · Class VIII-A Mathematics", secondary: "Attendance submitted · 8:42 AM", badge: "Done" },
      { primary: "Unit Test II Mark Entry · Science IX-B", secondary: "34 of 38 scores validated", badge: "In Progress" },
      { primary: "Class X-A Physics Practical Worksheet", secondary: "Due Friday · 14 submissions received", badge: "Active" },
    ],
  },
  {
    id: "student",
    label: "Student",
    title: "Student Portal & Daily Study Companion",
    subtitle: "Keep daily timetables, assignments, exam schedules, house standings, and report cards clear for every learner.",
    portalNote: "Dedicated Student Workspace",
    solutionHref: "/solutions/students",
    moduleHref: "/platform/role-portals",
    highlights: [
      "Daily class timetable and upcoming homework deadlines clearly organised",
      "Verified exam schedules, published grades, and printable A4 report cards",
      "Issued library books, inter-house points, and club participation records",
      "School-named AI Companion grounded strictly in approved school documents",
    ],
    metrics: [
      { label: "Attendance", value: "96.4%", note: "Term to date" },
      { label: "Pending Tasks", value: "2 due", note: "This week" },
      { label: "House Standing", value: "Tagore · 420", note: "Inter-house" },
    ],
    feedTitle: "Student Daily Snapshot",
    feedItems: [
      { primary: "English Literature · Character Sketch Submission", secondary: "Assigned by Ms. Nair · Due tomorrow", badge: "Upcoming" },
      { primary: "Term I Scholastic Report Card", secondary: "Signed A4 copy ready to download", badge: "Verified" },
      { primary: "Library · Wings of Fire due in 4 days", secondary: "Issued from Senior Library Desk", badge: "On Loan" },
    ],
  },
  {
    id: "parent",
    label: "Parent",
    title: "Parent ClearPay, Attendance & AI Support",
    subtitle: "Switch smoothly between children, understand every rupee of fee dues, download receipts, and track attendance in one place.",
    portalNote: "Dedicated Family Parent Portal",
    solutionHref: "/solutions/parents",
    moduleHref: "/platform/fee-management",
    highlights: [
      "ClearPay child-by-child dues, concessions, late fees, and instant A4 fee receipts",
      "Monthly attendance calendar and official school circular updates",
      "DPDP photo, health, and outreach permissions controlled directly by parents",
      "Bilingual School AI Companion answering timing, fee, and calendar questions from verified circulars",
    ],
    metrics: [
      { label: "Children Linked", value: "2 Profiles", note: "Unified family view" },
      { label: "Term II Balance", value: "₹12,500", note: "UPI / Card ready" },
      { label: "Monthly Attendance", value: "21 / 22 d", note: "Class V-B" },
    ],
    feedTitle: "Family Account Activity",
    feedItems: [
      { primary: "Tuition Receipt #DQ-2026-1048 confirmed", secondary: "₹12,500 paid via UPI · Receipt downloadable", badge: "Paid" },
      { primary: "Winter Uniform & Bus Stop Circular published", secondary: "Verified notice · Bilingual summary available", badge: "Notice" },
      { primary: "Parent Photo & Media Consent", secondary: "Approved for annual magazine · Editable anytime", badge: "DPDP" },
    ],
  },
];

const ROLE_WORKSPACE_BY_ID: Record<RoleId, RoleWorkspace> = {
  principal: ROLE_WORKSPACES[0]!,
  teacher: ROLE_WORKSPACES[1]!,
  student: ROLE_WORKSPACES[2]!,
  parent: ROLE_WORKSPACES[3]!,
};

const OVERVIEW_CARDS: {
  icon: LucideIcon;
  title: string;
  summary: string;
  href: string;
  badge: string;
}[] = [
  { icon: LayoutDashboard, title: "4 Dedicated Role Portals", summary: "Principal, Teacher, Parent, and Student logins protected by strict per-school isolation.", href: "/platform/role-portals", badge: "Available" },
  { icon: UserPlus, title: "Admissions & One-Click Enrolment", summary: "Website enquiries, review stages, campus visits, and direct class placement.", href: "/platform/admission-management", badge: "Available" },
  { icon: Users, title: "Unified Student & Family Records", summary: "One verified student profile linking parents, siblings, spreadsheet import, and history.", href: "/platform/student-management", badge: "Available" },
  { icon: GraduationCap, title: "Academics, Homework & Exams", summary: "Timetables, attendance, homework tracking, marks, and A4 report cards.", href: "/platform/homework-and-academic-intel", badge: "Available" },
  { icon: Wallet, title: "ClearPay Fees & Accounting", summary: "UPI collections, concessions, double-entry ledgers, budgets, and TallyPrime sync.", href: "/platform/fee-management", badge: "Available" },
  { icon: UserCheck, title: "HR, Leave & Payroll", summary: "Staff records, leave approvals, PF/ESI/PT salary runs, and A4 payslips.", href: "/platform/hr-and-payroll", badge: "Available" },
  { icon: Bot, title: "School AI & Plain Q&A", summary: "Bilingual EN / हिन्दी grounded answers, knowledge studio, and monthly usage controls.", href: "/platform/school-ai-companion", badge: "AI" },
  { icon: Radar, title: "Campus Health Early Warnings", summary: "Daily 7-area checks catching staffing, stock, library, and compliance risks early.", href: "/platform/ops-intelligence", badge: "AI" },
];

const SCHOOL_DAY_STEPS = [
  { step: "01", title: "Admissions & Enrolment", desc: "Prospects submit enquiries on your Aurora or classic site and enrol in one click." },
  { step: "02", title: "Student & Family Directory", desc: "Student, parent, and sibling records sync across classes, fees, and portal permissions." },
  { step: "03", title: "Attendance & Timetable", desc: "Teachers submit roll-call; optional biometric terminals and substitute plans align cleanly." },
  { step: "04", title: "Teaching, Homework & Exams", desc: "Assignments, assessments, and term marks feed verified A4 report cards automatically." },
  { step: "05", title: "Parent & School AI Updates", desc: "Verified notices, portal updates, and EN/हिन्दी circular answers cut desk calls." },
  { step: "06", title: "ClearPay Fees & Accounting", desc: "Parents pay online via UPI; confirmed receipts post into ledgers and TallyPrime." },
  { step: "07", title: "Principal & Early Warnings", desc: "Daily 7-area checks and plain English or Hindi answers give leadership morning clarity." },
];

const PLAIN_QA_SAMPLE: Record<
  LangMode,
  {
    promptLabel: string;
    query: string;
    answerHeading: string;
    answerBody: string;
    citations: string[];
    guardLabel: string;
  }
> = {
  en: {
    promptLabel: "Principal Question (English)",
    query: "Show fee arrears above ₹15,000 for over 30 days and sections with attendance under 82% this week.",
    answerHeading: "Verified School Summary",
    answerBody:
      "6 families cross ₹15,000 overdue by 30+ days (total ₹1,18,400 across Classes VIII & X). Separately, Class VII-B logged 79.4% attendance over Monday–Wednesday and has been flagged for coordinator review.",
    citations: ["ClearPay Fee Ledger", "Daily Attendance Register", "Daily Campus Health Check"],
    guardLabel: "Monthly school AI cap protected · Read strictly from live verified school records",
  },
  hi: {
    promptLabel: "प्रधानाचार्य प्रश्न (हिन्दी)",
    query: "पिछले 30 दिनों से ₹15,000 से अधिक बकाया फीस वाले परिवार और 82% से कम उपस्थिति वाली कक्षाएँ दिखाएँ।",
    answerHeading: "सत्यापित विद्यालय सारांश",
    answerBody:
      "6 परिवारों की फीस ₹15,000 से अधिक 30+ दिनों से बकाया है (कुल ₹1,18,400, कक्षा VIII और X)। कक्षा VII-B की साप्ताहिक उपस्थिति 79.4% रही, जिसके लिए समन्वयक समीक्षा फ्लैग की गई है।",
    citations: ["ClearPay शुल्क खाता", "दैनिक उपस्थिति पंजिका", "दैनिक कैंपस स्वास्थ्य जांच"],
    guardLabel: "मासिक AI सीमा सुरक्षित · केवल सत्यापित विद्यालय रिकॉर्ड से उत्तर",
  },
};

export function ProductTourClient() {
  const [activeRole, setActiveRole] = useState<RoleId>("principal");
  const [lang, setLang] = useState<LangMode>("en");

  const currentRole = ROLE_WORKSPACE_BY_ID[activeRole];
  const qaSample = PLAIN_QA_SAMPLE[lang];

  const handleRoleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % ROLE_WORKSPACES.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + ROLE_WORKSPACES.length) % ROLE_WORKSPACES.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = ROLE_WORKSPACES.length - 1;

    if (nextIdx !== null) {
      const targetRole = ROLE_WORKSPACES[nextIdx];
      if (!targetRole) return;
      event.preventDefault();
      setActiveRole(targetRole.id);
      const nextBtn = document.getElementById(`tour-role-tab-${targetRole.id}`);
      nextBtn?.focus();
    }
  };

  return (
    <>
      {/* 00 Split Hero */}
      <section className="dq-sec-ivory relative overflow-hidden border-b border-dq-navy/10">
        <div className="mx-auto grid max-w-[84rem] items-center gap-12 px-5 py-16 md:py-24 lg:grid-cols-[1.02fr_1.18fr]">
          <div>
            <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-2 text-xs font-medium text-dq-charcoal/70">
              <Link href="/" className="hover:text-dq-navy hover:underline">Home</Link>
              <span aria-hidden>/</span>
              <Link href="/resources/guides" className="hover:text-dq-navy hover:underline">Resources</Link>
              <span aria-hidden>/</span>
              <span className="font-semibold text-dq-navy">Product Tour</span>
            </nav>
            <p className="dq-eyebrow text-dq-saffron-hover">DronaIQ Product Tour</p>
            <h1 className="dq-display mt-3 text-dq-navy">
              The AI-Native Operating System Built for Indian K-12 Schools.
            </h1>
            <p className="dq-lead mt-5 text-dq-charcoal/80">
              Unite admissions, academics, four role portals, ClearPay fee collection, accounting, HR &amp; payroll, campus operations, and bilingual school AI inside one calm institutional workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm">
                Start Free Trial
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/demo/school"
                className="inline-flex items-center gap-2 rounded-xl border border-dq-navy/25 bg-white px-5 py-3 text-sm font-semibold text-dq-navy transition-colors hover:bg-dq-sand/60"
              >
                Open Aurora Demo
              </Link>
              <Link
                href="/company/contact"
                className="inline-flex items-center gap-1.5 px-3 py-3 text-sm font-semibold text-dq-navy underline decoration-dq-saffron decoration-2 underline-offset-4"
              >
                Book a Walkthrough
              </Link>
            </div>
            <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-dq-charcoal/70">
              <span>4 Role Portals</span>
              <span aria-hidden>·</span>
              <span>Strict Per-School Data Isolation</span>
              <span aria-hidden>·</span>
              <span>EN / हिन्दी AI Companion</span>
              <span aria-hidden>·</span>
              <span>DPDP Consent Vault</span>
            </p>
          </div>

          {/* Right Layered Product UI Showcase */}
          <div className="relative pb-6">
            <div className="rounded-3xl border border-dq-navy/15 bg-dq-navy p-5 text-white shadow-2xl md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
                <div className="flex items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-dq-gold-soft">
                    <LayoutDashboard className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-white">Principal Command · Nalanda Public School</p>
                    <p className="text-[11px] text-white/65">Sample walkthrough preview · Illustrative school figures</p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                  Health Index 91 / 100
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {[
                  ["Attendance", "94.2%", "+0.8% vs Tue"],
                  ["Fee Received", "₹14.8L", "ClearPay Term II"],
                  ["Enquiries", "28 active", "7 visits booked"],
                ].map(([k, v, sub]) => (
                  <div key={k} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                    <p className="text-[11px] text-white/65">{k}</p>
                    <p className="tabular font-brand mt-1 text-lg font-bold text-white md:text-xl">{v}</p>
                    <p className="mt-0.5 text-[10px] text-dq-gold-soft">{sub}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3.5">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-dq-gold-soft">
                    <Radar className="h-3.5 w-3.5" />
                    Campus Health · 7-Area Check
                  </p>
                  <span className="text-[10px] text-white/60">Auto-checked</span>
                </div>
                <ul className="mt-2.5 space-y-2 text-xs">
                  <li className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2">
                    <span className="truncate text-white/90">Class VII-B 3-day attendance dip flagged</span>
                    <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                      Review
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2">
                    <span className="truncate text-white/90">Fire Safety Appendix IX NOC expires in 7 days</span>
                    <span className="shrink-0 rounded-full bg-rose-400/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                      7 days
                    </span>
                  </li>
                </ul>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-dq-ivory p-3.5 text-dq-navy shadow-md">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-dq-saffron-hover">
                    <Bot className="h-3.5 w-3.5" />
                    Nalanda Sahayak · EN / हिन्दी
                  </p>
                  <p className="mt-1.5 text-xs font-semibold leading-snug">
                    “PTM starts Saturday 9:30 AM for Classes I–VIII.”
                  </p>
                  <p className="mt-1 text-[10px] text-dq-charcoal/70">Source: Term Calendar · Circular #14</p>
                </div>
                <div className="rounded-2xl bg-white p-3.5 text-dq-navy shadow-md">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-dq-green">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    ClearPay + A4 Print Ready
                  </p>
                  <p className="mt-1.5 text-xs font-semibold leading-snug">
                    UPI ₹12,500 posted to TallyPrime &amp; A4 Receipt
                  </p>
                  <p className="mt-1 text-[10px] text-dq-charcoal/70">Official A4 Receipt · Verified</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 01 Overview Bento */}
      <section id="overview" className="dq-sec-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="max-w-3xl">
            <p className="dq-eyebrow text-dq-saffron-hover">01 · Platform Architecture</p>
            <h2 className="dq-h2 mt-2 text-dq-navy">Everything your school runs. In one connected system.</h2>
            <p className="dq-lead mt-3 text-dq-charcoal/80">
              Instead of stitching admissions sheets, accounting software, classroom apps, and a separate website together, every campus workflow shares one verified school core.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {OVERVIEW_CARDS.map(({ icon: Icon, title, summary, href, badge }) => (
              <Link
                key={href}
                href={href}
                className="dq-glass-light group flex flex-col justify-between rounded-2xl p-5 transition-shadow hover:shadow-lg"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-navy text-dq-gold-soft">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full bg-dq-sand px-2.5 py-0.5 text-[11px] font-semibold text-dq-navy">
                      {badge}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-dq-navy group-hover:underline">{title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">{summary}</p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-dq-saffron-hover">
                  Inspect capability
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 02 Interactive Role Workspaces */}
      <section id="workspaces" className="border-y border-dq-navy/10 bg-dq-sand/45">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="grid items-end gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <p className="dq-eyebrow text-dq-saffron-hover">02 · Interactive Role Switcher</p>
              <h2 className="dq-h2 mt-2 text-dq-navy">One platform. Every school role connected.</h2>
            </div>
            <p className="text-sm leading-relaxed text-dq-charcoal/80">
              Select a school role below (keyboard arrow keys supported) to see how dashboards, permissions, and daily tasks adapt for each member of your community.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="School role workspaces"
            className="mt-8 inline-flex flex-wrap gap-2 rounded-2xl border border-dq-navy/10 bg-white p-2 shadow-sm"
          >
            {ROLE_WORKSPACES.map((role, idx) => {
              const selected = role.id === activeRole;
              return (
                <button
                  key={role.id}
                  id={`tour-role-tab-${role.id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`tour-role-panel-${role.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveRole(role.id)}
                  onKeyDown={(e) => handleRoleKeyDown(e, idx)}
                  className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dq-navy ${
                    selected
                      ? "bg-dq-navy text-dq-gold-soft shadow-sm"
                      : "text-dq-navy hover:bg-dq-sand/60"
                  }`}
                >
                  {role.label}
                </button>
              );
            })}
          </div>

          <div
            key={currentRole.id}
            id={`tour-role-panel-${currentRole.id}`}
            role="tabpanel"
            aria-labelledby={`tour-role-tab-${currentRole.id}`}
            className={`mt-6 grid gap-6 rounded-3xl border border-dq-navy/10 bg-white p-6 shadow-md lg:grid-cols-[1.05fr_1.15fr] md:p-8 ${styles.panelReveal}`}
          >
            <div className="flex flex-col justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-dq-saffron-hover">
                  {currentRole.portalNote}
                </p>
                <h3 className="dq-h3 mt-2 text-dq-navy">{currentRole.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-dq-charcoal/80">{currentRole.subtitle}</p>
                <ul className="mt-5 space-y-2.5 text-sm text-dq-charcoal">
                  {currentRole.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-dq-green" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-6 flex flex-wrap gap-3 border-t border-dq-navy/10 pt-4">
                <Link
                  href={currentRole.solutionHref}
                  className="dq-btn-saffron inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs"
                >
                  Explore {currentRole.label} Solution
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href={currentRole.moduleHref}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-dq-navy/20 px-4 py-2.5 text-xs font-semibold text-dq-navy hover:bg-dq-sand/50"
                >
                  View Capability Details
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-dq-navy/10 bg-dq-ivory p-5">
              <div className="flex items-center justify-between border-b border-dq-navy/10 pb-3">
                <span className="text-xs font-bold text-dq-navy">{currentRole.feedTitle}</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-dq-charcoal/70 ring-1 ring-dq-navy/10">
                  Sample role preview
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {currentRole.metrics.map((m) => (
                  <div key={m.label} className="rounded-xl bg-white p-3 ring-1 ring-dq-navy/10">
                    <p className="text-[11px] text-dq-charcoal/70">{m.label}</p>
                    <p className="tabular font-brand mt-1 text-base font-bold text-dq-navy">{m.value}</p>
                    <p className="text-[10px] text-dq-saffron-hover">{m.note}</p>
                  </div>
                ))}
              </div>
              <ul className="mt-4 space-y-2.5">
                {currentRole.feedItems.map((row) => (
                  <li
                    key={row.primary}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-dq-navy/10"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-dq-navy">{row.primary}</p>
                      <p className="text-[11px] text-dq-charcoal/70">{row.secondary}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-dq-sand px-2.5 py-0.5 text-[10px] font-bold text-dq-navy">
                      {row.badge}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 03 School Day Connected Flow */}
      <section id="school-day" className="bg-white">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="max-w-3xl">
            <p className="dq-eyebrow text-dq-saffron-hover">03 · Connected Daily Lifecycle</p>
            <h2 className="dq-h2 mt-2 text-dq-navy">From the first school bell to the final report.</h2>
            <p className="dq-lead mt-3 text-dq-charcoal/80">
              Every daily action reinforces downstream records automatically—zero re-typing across the front office, classroom, accounts desk, and principal review.
            </p>
          </div>
          <div className="relative mt-12">
            <div className={`hidden h-1 w-full rounded-full lg:block ${styles.connectorLine}`} aria-hidden />
            <ol className="grid gap-4 sm:grid-cols-2 lg:mt-[-1.15rem] lg:grid-cols-7">
              {SCHOOL_DAY_STEPS.map((item) => (
                <li key={item.step} className="rounded-2xl border border-dq-navy/10 bg-dq-ivory p-4">
                  <span className="inline-grid h-8 w-8 place-items-center rounded-full bg-dq-navy text-xs font-bold text-dq-gold-soft">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-sm font-bold text-dq-navy">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">{item.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* 04 Intelligence Built Into the School */}
      <section id="intelligence" className="dq-sec-teal text-white">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="grid items-start gap-10 lg:grid-cols-[1.05fr_1.15fr]">
            <div>
              <p className="dq-eyebrow text-dq-gold-soft">04 · Grounded School AI &amp; Early Warning</p>
              <h2 className="dq-h2 mt-2 text-white">Intelligence built into the school — grounded, bilingual, honest.</h2>
              <p className="mt-4 text-sm leading-relaxed text-white/80">
                DronaIQ keeps AI safe and predictable: a school-named Companion answers families and staff strictly from your school&apos;s own approved circulars, while the Principal AI Workspace lets leaders ask plain English or Hindi questions, review morning briefs, and monitor daily campus health checks.
              </p>

              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {[
                  { icon: Bot, title: "School AI Companion", desc: "Bilingual EN / हिन्दी assistant with exact circular citations and honest refusals when out of scope.", href: "/platform/school-ai-companion" },
                  { icon: Brain, title: "Plain-Language School Q&A", desc: "Ask plain English or Hindi questions about fees, attendance, and exams within monthly caps.", href: "/platform/institutional-ai" },
                  { icon: Radar, title: "7-Area Campus Scans", desc: "Daily sweeps across fee arrears, attendance dips, admissions follow-ups, safety certs, and staffing cover.", href: "/platform/ops-intelligence" },
                  { icon: ShieldCheck, title: "Honest Missing-Data Guard", desc: "Areas lacking recent records clearly show as waiting for data rather than guessing green.", href: "/platform/ops-intelligence" },
                ].map(({ icon: Icon, title, desc, href }) => (
                  <Link
                    key={title}
                    href={href}
                    className="rounded-2xl border border-white/15 bg-white/5 p-4 transition-colors hover:bg-white/10"
                  >
                    <Icon className="h-5 w-5 text-dq-gold-soft" />
                    <h3 className="mt-2.5 text-sm font-bold text-white">{title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-white/75">{desc}</p>
                  </Link>
                ))}
              </div>
            </div>

            {/* Interactive EN / HI Leadership Q&A Preview */}
            <div className="rounded-3xl border border-white/15 bg-white/5 p-6 backdrop-blur">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-dq-gold-soft" />
                  <span className="text-xs font-bold uppercase tracking-wider text-dq-gold-soft">
                    Interactive Bilingual Preview
                  </span>
                </div>
                <div className="inline-flex rounded-xl border border-white/15 bg-black/20 p-1" role="group" aria-label="AI preview language">
                  <button
                    type="button"
                    onClick={() => setLang("en")}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                      lang === "en" ? "bg-dq-saffron text-dq-navy" : "text-white/80 hover:text-white"
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang("hi")}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                      lang === "hi" ? "bg-dq-saffron text-dq-navy" : "text-white/80 hover:text-white"
                    }`}
                  >
                    हिन्दी
                  </button>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold text-white/65">{qaSample.promptLabel}</p>
                  <div className="mt-1.5 rounded-2xl border border-white/15 bg-black/20 p-4 text-sm text-white">
                    “{qaSample.query}”
                  </div>
                </div>
                <div className="rounded-2xl border border-dq-gold/30 bg-white/10 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-dq-gold-soft">{qaSample.answerHeading}</p>
                    <span className="text-[10px] text-white/65">Sample data</span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-white/95">{qaSample.answerBody}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {qaSample.citations.map((c) => (
                      <span
                        key={c}
                        className="rounded-full border border-white/20 bg-black/20 px-2.5 py-0.5 text-[11px] text-dq-gold-soft"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-white/65">{qaSample.guardLabel}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 05 Finance, HR, Campus Ops & A4 Print Suite */}
      <section id="operations" className="dq-sec-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="max-w-3xl">
            <p className="dq-eyebrow text-dq-saffron-hover">05 · Deep School Operations &amp; Print Craft</p>
            <h2 className="dq-h2 mt-2 text-dq-navy">The operations behind a well-run school.</h2>
            <p className="dq-lead mt-3 text-dq-charcoal/80">
              Built around Indian statutory accounting, HR payroll structures, campus logistics, and four print-ready A4 institutional documents.
            </p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Receipt,
                title: "Accounting, Budgets & Vendors",
                body: "Double-entry ledger, vendor bills, purchase orders, school budgets, and optional TallyPrime voucher sync.",
                href: "/platform/accounting-and-procurement",
              },
              {
                icon: ClipboardList,
                title: "HR, Leave & PF/ESI/PT Payroll",
                body: "Staff directory, leave requests, substitute planning, salary runs, and bank transfer sheets.",
                href: "/platform/hr-and-payroll",
              },
              {
                icon: DoorOpen,
                title: "Gate, Assets, Library & Health",
                body: "Visitor passes, equipment register, library circulation, student infirmary, and house points.",
                href: "/platform/gate-and-assets",
              },
              {
                icon: FileText,
                title: "4 A4 Institutional Print Docs",
                body: "Print-ready Fee Receipts, Report Cards, Transfer Certificates, and Monthly Staff Payslips.",
                href: "/platform/report-cards",
              },
            ].map(({ icon: Icon, title, body, href }) => (
              <Link
                key={title}
                href={href}
                className="dq-glass-light group rounded-2xl p-6 transition-shadow hover:shadow-lg"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-navy text-dq-gold-soft">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-bold text-dq-navy group-hover:underline">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">{body}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 06 Trust, Governance, Integrations & Honest Roadmap */}
      <section id="trust" className="border-t border-dq-navy/10 bg-dq-sand/40">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-24">
          <div className="max-w-3xl">
            <p className="dq-eyebrow text-dq-saffron-hover">06 · Security, Compliance &amp; Ecosystem</p>
            <h2 className="dq-h2 mt-2 text-dq-navy">Built for the responsibilities of running a school.</h2>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            <div className="rounded-2xl border border-dq-navy/10 bg-white p-6">
              <Database className="h-5 w-5 text-dq-saffron-hover" />
              <h3 className="mt-3 text-base font-bold text-dq-navy">Strict Per-School Data Isolation</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">
                Every campus runs inside an isolated school boundary so no school can ever see another school&apos;s records, paired with audited role permissions.
              </p>
            </div>
            <div className="rounded-2xl border border-dq-navy/10 bg-white p-6">
              <Lock className="h-5 w-5 text-dq-saffron-hover" />
              <h3 className="mt-3 text-base font-bold text-dq-navy">DPDP Consent &amp; CBSE Appendix IX</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">
                Guardian consent verification for campus photographs alongside automated Appendix IX certificate expiry reminders at 60, 30, and 7 days.
              </p>
            </div>
            <div className="rounded-2xl border border-dq-navy/10 bg-white p-6">
              <Globe className="h-5 w-5 text-dq-saffron-hover" />
              <h3 className="mt-3 text-base font-bold text-dq-navy">Connected India Ecosystem</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-dq-charcoal/75">
                Works smoothly with Razorpay, Bharat UPI, TallyPrime, WhatsApp Business, eSSL/ZKTeco attendance terminals, and Aurora school websites.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-dq-navy/15 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-dq-navy">
                <FileCheck className="h-4 w-4 text-dq-saffron-hover" />
                Transparent Roadmap Boundary
              </p>
              <Link href="/platform" className="text-xs font-semibold text-dq-saffron-hover hover:underline">
                View full availability matrix <ArrowRight aria-hidden="true" className="ml-1 inline h-3 w-3" />
              </Link>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-dq-charcoal/80">
              While vehicle compliance tracking and GPS connectivity health work today, <strong>live bus route stops and student boarding events</strong> and <strong>TRAI DLT SMS bulk broadcast delivery</strong> are upcoming on our roadmap—DronaIQ never presents simulated bus locations or unverified SMS logs as live.
            </p>
          </div>
        </div>
      </section>

      {/* 07 Final Conversion CTA */}
      <section className="dq-sec-teal text-white">
        <div className="mx-auto flex max-w-[84rem] flex-col items-start justify-between gap-8 px-5 py-16 lg:flex-row lg:items-center md:py-20">
          <div className="max-w-2xl">
            <p className="dq-eyebrow text-dq-gold-soft">07 · Ready When Your Campus Is</p>
            <h2 className="dq-h2 mt-2 text-white">See what a connected school can become.</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              Explore the flagship Aurora school site live, review transparent pricing, or start a guided trial for your upcoming academic session.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm">
              Start Free Trial
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/company/contact"
              className="dq-btn-ghost inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
            >
              Book a Walkthrough
            </Link>
            <Link
              href="/demo/school"
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
            >
              <BookOpen className="h-4 w-4 text-dq-gold-soft" />
              Open Aurora Demo
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

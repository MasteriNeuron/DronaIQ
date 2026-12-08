import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  Bot,
  Check,
  FileCheck,
  Globe,
  GraduationCap,
  ImageOff,
  LayoutDashboard,
  Lock,
  MessageCircle,
  Radar,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Reveal } from "@/components/marketing/Reveal";

function Tile({
  icon: I,
  title,
  body,
  href,
  children,
  className = "",
  tag,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  href: string;
  children: React.ReactNode;
  className?: string;
  tag?: string;
}) {
  return (
    <Reveal className={`dq-glass-light dq-sheen group flex flex-col rounded-3xl p-6 md:p-7 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-navy text-dq-gold-soft">
          <I className="h-5 w-5" />
        </span>
        {tag ? (
          <span className="rounded-full border border-dq-saffron/50 bg-dq-saffron/10 px-2.5 py-1 text-[11px] font-semibold text-dq-saffron-hover">
            {tag}
          </span>
        ) : null}
      </div>
      <h3 className="dq-h3 mt-5 text-dq-navy">{title}</h3>
      <p className="mt-1.5 text-[15px] leading-relaxed text-dq-charcoal/75">{body}</p>
      <div className="mt-5 flex-1">{children}</div>
      <Link href={href} className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-navy">
        Learn more<span className="sr-only"> about {title}</span>
        <ArrowRight className="h-4 w-4 text-dq-saffron-hover transition-transform group-hover:translate-x-1" />
      </Link>
    </Reveal>
  );
}

const PIPE: [string, string][] = [
  ["New", "12"],
  ["Documents", "7"],
  ["Visit", "5"],
  ["Enrolled", "4"],
];

const EXPIRY: [string, string, string][] = [
  ["Fire safety certificate", "7 days", "bg-dq-terracotta text-white"],
  ["Water & sanitation NOC", "30 days", "bg-dq-saffron/25 text-dq-navy"],
  ["CBSE affiliation renewal", "60 days", "bg-dq-sand text-dq-navy"],
];

const PORTALS: [string, string, string][] = [
  ["Principal Command", "Morning briefs, health radar & approvals", "/solutions/principals"],
  ["Teacher Workspace", "Attendance, homework & marks", "/solutions/teachers"],
  ["Parent Portal", "ClearPay dues, notices & AI help", "/solutions/parents"],
  ["Student Portal", "Timetable, tasks & report cards", "/solutions/students"],
];

/** Eight core DronaIQ capabilities rendered from shipped product surfaces. Figures are sample data. */
export function PlatformBento() {
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <Tile
        icon={Globe}
        title="Aurora Microsite & 5 Website Themes"
        body="Editorial DronaIQ Aurora campus websites alongside five classic presets — wired directly to admissions CRM, notice boards, events and CBSE Appendix IX."
        href="/demo/school"
        className="lg:col-span-7"
        tag="Sample site"
      >
        <div data-theme="scholar-burgundy" className="relative pb-6 pr-0 md:pr-10">
          <div className="overflow-hidden rounded-2xl border border-dq-navy/10 bg-bg shadow-xl">
            <div className="flex items-center gap-1.5 border-b border-line bg-surface px-3 py-2">
              <span className="h-2 w-2 rounded-full bg-red-400/80" />
              <span className="h-2 w-2 rounded-full bg-amber-300" />
              <span className="h-2 w-2 rounded-full bg-emerald-500/70" />
              <span className="ml-2 flex-1 truncate rounded-md bg-bg px-2.5 py-0.5 text-[10px] text-muted ring-1 ring-line">
                dronaiq.in/demo/school
              </span>
            </div>
            <div className="flex items-center justify-between bg-primary px-4 py-2 text-[11px] text-on-primary">
              <span className="font-bold">Nalanda Public School · Aurora</span>
              <span className="hidden gap-4 opacity-85 sm:flex">
                <span>About</span>
                <span>Academics</span>
                <span>Admissions</span>
                <span>Gallery</span>
              </span>
              <span className="rounded-full bg-accent px-2.5 py-0.5 font-bold text-on-accent">Apply</span>
            </div>
            <div className="grid items-center gap-4 p-4 sm:grid-cols-[1.05fr_1fr]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                  Admissions open 2027–28
                </p>
                <p className="font-brand mt-1.5 text-xl font-extrabold leading-tight text-primary md:text-2xl">
                  A place where young minds discover their <span className="text-accent">potential.</span>
                </p>
                <div className="mt-3 flex gap-2">
                  <span className="rounded-full bg-accent px-3 py-1.5 text-[11px] font-bold text-on-accent">
                    Explore our school
                  </span>
                  <span className="rounded-full border border-primary/30 px-3 py-1.5 text-[11px] font-semibold text-primary">
                    Admissions
                  </span>
                </div>
              </div>
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl shadow-md ring-1 ring-line">
                <Image
                  src="/photos/school/students-campus.webp"
                  alt="Students on a school campus"
                  fill
                  quality={92}
                  sizes="(min-width:1024px) 22rem, 90vw"
                  className="object-cover"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-line bg-surface p-3">
              {[
                ["Notice board", "PTM on 5 Dec"],
                ["Events", "Sports Meet, 12 Dec"],
                ["Disclosure", "Appendix IX live"],
              ].map(([t, d]) => (
                <div key={t} className="rounded-lg border border-line bg-bg px-2.5 py-2">
                  <p className="text-[10px] font-bold text-primary">{t}</p>
                  <p className="text-[10px] text-muted">{d}</p>
                </div>
              ))}
            </div>
          </div>
          <div
            className="absolute -bottom-1 right-0 hidden w-[7.2rem] rounded-[1.4rem] border-[3px] border-dq-navy bg-bg p-1.5 shadow-2xl md:block"
            aria-hidden
          >
            <div className="rounded-xl bg-primary px-2 py-1.5 text-[8px] font-bold text-on-primary">Notice Board</div>
            <div className="mt-1.5 space-y-1">
              {["Admissions open", "Winter timings", "Sports Meet"].map((n) => (
                <div
                  key={n}
                  className="rounded-md border border-line bg-surface px-1.5 py-1 text-[8px] font-semibold text-primary"
                >
                  {n}
                  <span className="mt-0.5 block h-1 w-8 rounded-full bg-accent/60" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </Tile>

      <Tile
        icon={LayoutDashboard}
        title="Four Dedicated Role Portals"
        body="Principals, teachers, parents and students log into tailored daily workspaces governed by role permissions — switched cleanly from one companion drawer."
        href="/platform/role-portals"
        className="lg:col-span-5"
        tag="Shipped"
      >
        <div className="grid gap-2.5">
          {PORTALS.map(([role, desc, route]) => (
            <div
              key={role}
              className="flex items-center justify-between rounded-xl border border-dq-navy/10 bg-dq-ivory px-3.5 py-2.5"
            >
              <div>
                <p className="text-xs font-bold text-dq-navy">{role}</p>
                <p className="text-[11px] text-dq-charcoal/70">{desc}</p>
              </div>
              <Link
                href={route}
                className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-dq-navy ring-1 ring-dq-navy/15 hover:bg-dq-sand"
              >
                Explore
              </Link>
            </div>
          ))}
        </div>
        <p className="mt-2.5 text-[10px] text-dq-charcoal/70">Sample role structure · Strict per-school isolation</p>
      </Tile>

      <Tile
        icon={Bot}
        title="School AI Companion & Executive Q&A"
        body="A school-named bilingual assistant (EN / हिन्दी) grounded strictly in your school's approved circulars, plus plain English or Hindi leadership questions, morning briefs and usage controls."
        href="/platform/school-ai-companion"
        className="lg:col-span-6"
        tag="AI Workspace"
      >
        <div className="rounded-2xl border border-dq-navy/10 bg-dq-navy p-4 text-white">
          <div className="flex items-center justify-between text-[11px] text-white/75">
            <span className="inline-flex items-center gap-1.5 font-semibold text-dq-gold-soft">
              <Bot className="h-3.5 w-3.5" />
              Nalanda Sahayak · EN / हिन्दी
            </span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">School Handbook</span>
          </div>
          <div className="mt-3 space-y-2 text-xs">
            <div className="rounded-xl bg-white/10 px-3 py-2 text-white/90">
              “Which classes have fee dues pending over 30 days and attendance below 80%?”
            </div>
            <div className="rounded-xl border border-dq-gold/30 bg-white/5 px-3 py-2 text-white/85">
              Class VIII-B (3 students), Class X-A (2 students). Source: Fee Ledger &amp; Attendance Register · 11 Nov.
            </div>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-dq-charcoal/70">Sample query · Grounds every answer in verified records</p>
      </Tile>

      <Tile
        icon={Radar}
        title="Ops Intelligence & Early Warning"
        body="Seven operational risk scans across attendance, fee arrears, syllabus pace, admission leakage, staff absence, compliance deadlines and gate logs — flagging risks early."
        href="/platform/ops-intelligence"
        className="lg:col-span-6"
        tag="Principal Command"
      >
        <div className="rounded-2xl border border-dq-navy/10 bg-dq-ivory p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-dq-navy">Campus Health Index</span>
            <span className="rounded-full bg-dq-green-soft px-2.5 py-0.5 text-[11px] font-bold text-dq-green">
              91 / 100 · Normal
            </span>
          </div>
          <ul className="mt-3 space-y-1.5">
            {EXPIRY.map(([name, windowLabel, badgeClass]) => (
              <li
                key={name}
                className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs text-dq-charcoal ring-1 ring-dq-navy/10"
              >
                <span className="truncate font-medium">{name}</span>
                <span className={`tabular shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                  {windowLabel}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-2 text-[10px] text-dq-charcoal/70">Sample data · Missing history is marked waiting for records</p>
      </Tile>

      <Tile
        icon={Wallet}
        title="ClearPay Fees & Double-Entry Accounting"
        body="Parents pay instalments online by UPI with child-wise dues breakdowns, concessions, confirmed receipts and TallyPrime / double-entry ledger sync."
        href="/platform/fee-management"
        className="lg:col-span-5"
      >
        <div className="rounded-xl border border-dq-navy/10 bg-dq-ivory p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-dq-charcoal/70">Term II Fee Received</span>
            <span className="tabular font-brand font-bold text-dq-navy">₹12,500 of ₹25,000</span>
          </div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-dq-navy/10">
            <div className="dq-grow h-2 w-1/2 rounded-full bg-dq-green" />
          </div>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-dq-green-soft px-2.5 py-1 text-[11px] font-semibold text-dq-green">
            <Check className="h-3 w-3" />
            Verified · A4 Fee Receipt + Tally Voucher
          </p>
        </div>
        <ul className="mt-3 divide-y divide-dq-navy/10 rounded-xl border border-dq-navy/10 bg-white text-xs">
          {[
            ["Aarav, Class V", "₹12,500", "Tuition · UPI"],
            ["Meera, Class X", "₹4,200", "Transport · Receipt"],
          ].map(([n, a, h]) => (
            <li key={n} className="flex items-center justify-between gap-3 px-3 py-2">
              <span>
                <span className="block font-semibold text-dq-navy">{n}</span>
                <span className="text-dq-charcoal/70">{h}</span>
              </span>
              <span className="tabular font-brand font-bold text-dq-navy">{a}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] text-dq-charcoal/70">Sample data</p>
      </Tile>

      <Tile
        icon={GraduationCap}
        title="Academics, Homework & A4 Print Docs"
        body="Timetables, homework diaries, exam grading, CCE assessments and print-ready institutional PDFs for Report Cards, Fee Receipts, Transfer Certificates and Payslips."
        href="/platform/homework-and-academic-intel"
        className="lg:col-span-4"
      >
        <div className="grid grid-cols-2 gap-2">
          {[
            ["Report Card", "CBSE scholastic A4"],
            ["Transfer Cert.", "Verified TC number"],
            ["Fee Receipt", "GST/UPI breakdown"],
            ["Staff Payslip", "PF / ESI / PT ready"],
          ].map(([doc, meta]) => (
            <div key={doc} className="rounded-xl border border-dq-navy/10 bg-dq-ivory p-2.5">
              <p className="text-xs font-bold text-dq-navy">{doc}</p>
              <p className="mt-0.5 text-[10px] text-dq-charcoal/70">{meta}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[10px] text-dq-charcoal/70">Sample institutional print suite</p>
      </Tile>

      <Tile
        icon={UserPlus}
        title="Admissions & One-Click Enrolment"
        body="Public inquiries flow straight into stage tracking, visit scheduling, fee collection and one-click conversion into student, parent and family records."
        href="/platform/admission-management"
        className="lg:col-span-3"
      >
        <div className="rounded-xl border border-dq-navy/10 bg-dq-ivory p-3.5">
          <ul className="grid grid-cols-2 gap-2 text-center">
            {PIPE.map(([s, n]) => (
              <li key={s} className="rounded-lg bg-white py-2 ring-1 ring-dq-navy/10">
                <p className="tabular font-brand text-base font-bold text-dq-navy">{n}</p>
                <p className="text-[10px] text-dq-charcoal/70">{s}</p>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-white px-2.5 py-2 ring-1 ring-dq-navy/10">
            <span className="truncate text-[11px] text-dq-charcoal">Aarav · Class V</span>
            <span className="inline-flex items-center gap-1 rounded-md bg-dq-navy px-2 py-1 text-[10px] font-semibold text-white">
              <MessageCircle className="h-3 w-3" />
              Follow up
            </span>
          </div>
        </div>
      </Tile>

      <Tile
        icon={Users}
        title="HR, Payroll, Campus Ops & Safety"
        body="PF/ESI/PT payroll runs, leave approvals, visitor gate passes, asset registers, library circulation, infirmary records and house competitions in one place."
        href="/platform/hr-and-payroll"
        className="lg:col-span-4"
      >
        <ul className="space-y-1.5 text-xs text-dq-charcoal">
          {[
            "PF / ESI / PT payroll & A4 payslips",
            "Visitor gate passes & asset registers",
            "Library catalog, infirmary & houses",
          ].map((x) => (
            <li key={x} className="flex items-center gap-2 rounded-lg bg-dq-ivory px-3 py-2">
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-dq-green" />
              {x}
            </li>
          ))}
        </ul>
      </Tile>

      <Tile
        icon={FileCheck}
        title="CBSE Appendix IX Compliance"
        body="Auto-published mandatory public disclosure pages with 60, 30 and 7-day expiry alerts on institutional certificates."
        href="/platform/cbse-disclosure"
        className="lg:col-span-4"
      >
        <ul className="space-y-1.5 text-xs text-dq-charcoal">
          {[
            "General & affiliation details",
            "Fire, building & water certificates",
            "Staff & infrastructure disclosures",
          ].map((x) => (
            <li key={x} className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 shrink-0 text-dq-green" />
              {x}
            </li>
          ))}
        </ul>
      </Tile>

      <Tile
        icon={ShieldCheck}
        title="DPDP Consent Vault"
        body="Granular guardian consent records for photos, health data and messages — blocking public display wherever consent is absent."
        href="/platform/dpdp-consent-vault"
        className="lg:col-span-4"
      >
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-dq-sand p-2.5 text-center">
            <span className="mx-auto grid h-8 w-8 place-items-center rounded-full bg-white text-dq-green">
              <Check className="h-4 w-4" />
            </span>
            <p className="mt-1.5 text-[10px] font-semibold text-dq-navy">Consent on file</p>
            <p className="text-[10px] text-dq-charcoal/70">Can publish</p>
          </div>
          <div className="rounded-lg bg-dq-sand p-2.5 text-center">
            <span className="mx-auto grid h-8 w-8 place-items-center rounded-full bg-white text-dq-terracotta">
              <ImageOff className="h-4 w-4" />
            </span>
            <p className="mt-1.5 text-[10px] font-semibold text-dq-navy">No consent</p>
            <p className="inline-flex items-center gap-1 text-[10px] text-dq-charcoal/70">
              <Lock className="h-2.5 w-2.5" />
              Blocked
            </p>
          </div>
        </div>
      </Tile>
    </div>
  );
}

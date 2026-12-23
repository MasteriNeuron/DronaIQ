"use client";

import Link from "next/link";
import type { Child, FamilyCategory } from "./types";

const ACCESS_LABELS: ReadonlyArray<{ key: FamilyCategory; label: string; scope: string }> = [
  { key: "basic", label: "Student Profile", scope: "Identity & class placement" },
  { key: "attendance", label: "Attendance", scope: "Daily register & monthly summary" },
  { key: "timetable", label: "Timetable", scope: "Weekly schedule & substitutions" },
  { key: "homework", label: "Homework", scope: "Assignments & learning links" },
  { key: "results", label: "Examinations", scope: "Schedules & assessment marks" },
  { key: "report_cards", label: "Report Cards", scope: "Published term results" },
  { key: "fees", label: "Fees & Receipts", scope: "Dues, payments & receipts" },
  { key: "transport", label: "Transport", scope: "Routes & authorized tracking" },
  { key: "communications", label: "Communications", scope: "Notices, circulars & messages" },
];

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function FamilyStatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="fam-stat">
      <p className="fam-stat-label">{label}</p>
      <p className="fam-stat-value">{value}</p>
      {sub ? <p className="fam-stat-sub">{sub}</p> : null}
    </div>
  );
}

export function FamilySectionNav({
  role,
  activeSection,
  childId,
}: {
  role: "parent" | "student";
  activeSection: string;
  childId?: string | null;
}) {
  const q = childId ? `?child=${encodeURIComponent(childId)}` : "";
  const items: Array<{ key: string; label: string; href: string }> = [
    { key: "overview", label: "Overview", href: `/portal/${role}/overview${q}` },
    { key: "attendance", label: "Attendance", href: `/portal/${role}/attendance${q}` },
    { key: "timetable", label: "Timetable", href: `/portal/${role}/timetable${q}` },
    { key: "exams", label: "Exams & Results", href: `/portal/${role}/exams${q}` },
    { key: "homework", label: "Homework", href: `/portal/${role}/homework${q}` },
    { key: "leave", label: "Leave", href: `/portal/${role}/leave${q}` },
    { key: "requests", label: "Requests", href: `/portal/${role}/requests${q}` },
    { key: "library", label: "Library", href: "/portal/library" },
    { key: "documents", label: "Documents", href: "/portal/documents" },
    ...(role === "parent"
      ? [
          { key: "fees", label: "Fees", href: `/portal/parent/fees${q}` },
          { key: "transport", label: "Transport", href: `/portal/parent/transport${q}` },
        ]
      : []),
    { key: "profile", label: "Profile", href: `/portal/${role}/profile${q}` },
  ];

  return (
    <nav className="fam-ribbon" aria-label="Portal sections">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className="fam-ribbon-link"
          data-active={activeSection === item.key ? "true" : "false"}
        >
          <span className="fam-ribbon-dot" aria-hidden="true" />
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Pure SVG radial attendance ring using SVG presentation attributes (zero inline style=).
 * Driven exclusively by real API attendance summary data.
 */
export function FamilyAttendanceRing({
  pct,
  present,
  absent,
  late,
  excused,
}: {
  pct: number | null;
  present: number;
  absent: number;
  late: number;
  excused: number;
}) {
  const safePct = pct === null || !Number.isFinite(pct) ? 0 : Math.max(0, Math.min(100, pct));
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const filled = (safePct / 100) * circumference;
  const ringStroke = safePct >= 85 ? "#0f766e" : safePct >= 75 ? "#d2a64a" : "#be123c";

  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg
        width="112"
        height="112"
        viewBox="0 0 112 112"
        role="img"
        aria-label={pct === null ? "No attendance data yet" : `Attendance ${safePct.toFixed(1)} percent`}
        className="shrink-0"
      >
        <circle cx="56" cy="56" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="10" />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          stroke={ringStroke}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${filled.toFixed(2)} ${circumference.toFixed(2)}`}
          transform="rotate(-90 56 56)"
        />
        <text
          x="56"
          y="53"
          textAnchor="middle"
          fill="#0A2142"
          fontSize="18"
          fontWeight="700"
        >
          {pct === null ? "—" : `${Math.round(safePct)}%`}
        </text>
        <text x="56" y="70" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
          ATTENDANCE
        </text>
      </svg>

      <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F766E]">Present</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0A2142]">{present}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#BE123C]">Absent</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0A2142]">{absent}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309]">Late</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0A2142]">{late}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">Excused</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0A2142]">{excused}</p>
        </div>
      </div>
    </div>
  );
}

/** Displays real Module 4 guardian category permissions granted by the server for the chosen child. */
export function FamilyPermissionGrid({ child }: { child: Child }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {ACCESS_LABELS.map((item) => {
        const granted = Boolean(child.access[item.key]);
        return (
          <div
            key={item.key}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0A2142]">{item.label}</p>
              <p className="truncate text-xs text-[#64748B]">{item.scope}</p>
            </div>
            <span className={granted ? "fam-pill fam-pill-success" : "fam-pill fam-pill-neutral"}>
              {granted ? "Granted" : "Restricted"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

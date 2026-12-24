"use client";

import React from "react";
import { formatLabel, type MyDuty, type SuppressedCount } from "../_lib/api";

export function SupportHero({
  eyebrow = "Module 34 · Student Support",
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="sup-hero">
      <div>
        <div className="sup-hero-eyebrow">{eyebrow}</div>
        <h1 className="sup-hero-title">{title}</h1>
        <p className="sup-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="sup-hero-actions">{actions}</div> : null}
    </header>
  );
}

export function GlassCard({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="sup-card">
      <div className="sup-card-header">
        <div>
          <h2 className="sup-card-title">{title}</h2>
          {subtitle ? <p className="sup-card-sub">{subtitle}</p> : null}
        </div>
        {actions ? <div className="sup-row-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function KpiTile({
  label,
  value,
  note,
}: {
  label: string;
  value: SuppressedCount | string | number | null | undefined;
  note?: string;
}) {
  return (
    <div className="sup-kpi">
      <div className="sup-kpi-label">{label}</div>
      <div className="sup-kpi-value">{value === null || value === undefined ? "—" : String(value)}</div>
      {note ? <div className="sup-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone =
    s === "active" || s === "approved" || s === "completed" || s === "held" || s === "done" || s === "accepted"
      ? "sup-badge-green"
      : s === "pending_approval" || s === "requested" || s === "submitted" || s === "scheduled" || s === "urgent"
        ? "sup-badge-amber"
        : s === "rejected" || s === "withdrawn" || s === "cancelled" || s === "expired"
          ? "sup-badge-red"
          : s === "draft" || s === "paused" || s === "open"
            ? "sup-badge-gold"
            : "sup-badge-slate";
  return <span className={`sup-badge ${tone}`}>{formatLabel(status)}</span>;
}

export function DutyChipBar({ duties }: { duties: MyDuty[] }) {
  const supportDuties = duties.filter(
    (d) =>
      d.role === "support_coordinator" ||
      d.role === "special_educator" ||
      d.role === "counsellor" ||
      d.role === "support_auditor",
  );
  return (
    <div className="sup-banner sup-banner-info">
      <strong>Authorised Support Duties: </strong>
      {supportDuties.length > 0 ? (
        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.35rem", marginLeft: "0.35rem" }}>
          {supportDuties.map((d, i) => (
            <span key={`${d.role}-${d.campus_id ?? "all"}-${i}`} className="sup-badge sup-badge-navy">
              {formatLabel(d.role)} · {d.campus_id ? `Campus ${d.campus_id.slice(0, 8)}` : "All Campuses"}
            </span>
          ))}
        </span>
      ) : (
        <span>
          No explicit Student Support duty assigned. School roles (principal, admin, teacher) grant no implicit support access; participating teachers see only reduced classroom instructions for students on their team.
        </span>
      )}
    </div>
  );
}

export function SupportBoundaryBanner({ showExamNotice = false }: { showExamNotice?: boolean }) {
  return (
    <div className="sup-banner sup-banner-gold">
      <strong>Support Governance Boundaries:</strong> Support needs use school-configured categories only (never clinical labels).{" "}
      {showExamNotice
        ? "Examination accommodations are recorded for operational reference only — M34 has no automated contract with M5, M9, or M10 examination engines. "
        : ""}
      Student users have no M34 support write path. M25 document downloads remain subject to M34 parent-record authorization.
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="sup-banner sup-banner-error">
      {message}
    </div>
  );
}

export function NoticeBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="sup-banner sup-banner-success">
      {message}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="sup-empty">{message}</div>;
}

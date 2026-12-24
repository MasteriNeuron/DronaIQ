"use client";

import React from "react";
import {
  formatLabel,
  type CaseAccessLevel,
  type MyDuty,
  type SuppressedCount,
} from "../../student-support/_lib/api";

export function SgPanel({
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
    <section className="sg-panel">
      <div className="sg-panel-header">
        <div>
          <h2 className="sg-panel-title">{title}</h2>
          {subtitle ? <p className="sg-panel-sub">{subtitle}</p> : null}
        </div>
        {actions ? <div className="sg-row-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SgKpi({
  label,
  value,
}: {
  label: string;
  value: SuppressedCount | string | number | null | undefined;
}) {
  return (
    <div className="sg-kpi">
      <div className="sg-kpi-label">{label}</div>
      <div className="sg-kpi-value">{value === null || value === undefined ? "—" : String(value)}</div>
    </div>
  );
}

export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls =
    urgency === "immediate"
      ? "sg-badge-immediate"
      : urgency === "urgent"
        ? "sg-badge-urgent"
        : "sg-badge-deep";
  return <span className={`sg-badge ${cls}`}>{formatLabel(urgency)}</span>;
}

export function CaseStatusBadge({ status }: { status: string }) {
  const cls =
    status === "escalated"
      ? "sg-badge-immediate"
      : status === "closed"
        ? "sg-badge-closed"
        : status === "open" || status === "triaged"
          ? "sg-badge-green"
          : "sg-badge-urgent";
  return <span className={`sg-badge ${cls}`}>{formatLabel(status)}</span>;
}

export function AccessLevelBadge({ level }: { level: CaseAccessLevel }) {
  const labels: Record<CaseAccessLevel, string> = {
    lead: "Safeguarding Lead",
    work: "Assigned / Investigator",
    read: "Read-Only Reviewer",
    glass: "Break-Glass (Read-Only)",
  };
  return (
    <span className={`sg-badge ${level === "glass" ? "sg-badge-glass" : "sg-badge-deep"}`}>
      {labels[level]}
    </span>
  );
}

export function SgDutyStrip({ duties }: { duties: MyDuty[] }) {
  const sgDuties = duties.filter(
    (d) =>
      d.role === "safeguarding_lead" ||
      d.role === "safeguarding_officer" ||
      d.role === "safeguarding_auditor",
  );
  return (
    <div className="sg-banner sg-banner-neutral">
      <strong>Safeguarding Duty Scope: </strong>
      {sgDuties.length > 0 ? (
        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.35rem", marginLeft: "0.35rem" }}>
          {sgDuties.map((d, i) => (
            <span key={`${d.role}-${d.campus_id ?? "all"}-${i}`} className="sg-badge sg-badge-deep">
              {formatLabel(d.role)} · {d.campus_id ? `Campus ${d.campus_id.slice(0, 8)}` : "All Campuses"}
            </span>
          ))}
        </span>
      ) : (
        <span>
          No safeguarding duty held. School roles (principal, super admin, admin staff, teacher) confer zero implicit safeguarding access. Authorised principals/super admins may request single-case read-only break-glass access (1–4 hours).
        </span>
      )}
    </div>
  );
}

export function BreakGlassReadOnlyBanner() {
  return (
    <div role="status" className="sg-banner sg-banner-glass">
      <strong>Break-Glass Read-Only Session Active:</strong> You are viewing this single case under temporary emergency access (maximum 4 hours). All write actions are disabled, every read is recorded in the immutable safeguarding audit log, and a different safeguarding lead must review this access.
    </div>
  );
}

export function SgErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="sg-banner sg-banner-error">
      {message}
    </div>
  );
}

export function SgNoticeBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="sg-banner sg-banner-success">
      {message}
    </div>
  );
}

export function SgEmptyState({ message }: { message: string }) {
  return <div className="sg-empty">{message}</div>;
}

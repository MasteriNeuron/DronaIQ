"use client";

import type { ReactNode } from "react";
import { formatLabel } from "../_lib/api";

export function InternalBasisBanner() {
  return (
    <div className="cmp-basis-strip" role="note">
      <span className="cmp-basis-badge">Internal Self-Assessment · Regulator Certified: No</span>
      <span>
        All scores, statuses, and reports reflect the school&apos;s internal records and reviews. External submissions
        and outcomes are recorded manually and remain awaiting external verification.
      </span>
    </div>
  );
}

export function PageHero({
  eyebrow = "Module 37 · Accreditation & Compliance",
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <header className="cmp-hero">
      <div>
        <div className="cmp-hero-eyebrow">{eyebrow}</div>
        <h1 className="cmp-hero-title">{title}</h1>
        <p className="cmp-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="cmp-actions">{actions}</div> : null}
    </header>
  );
}

export function KpiCard({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string | number;
  note?: string;
  accent?: "default" | "danger" | "gold" | "success";
}) {
  const borderColor =
    accent === "danger"
      ? "rgba(180, 35, 24, 0.35)"
      : accent === "gold"
        ? "rgba(210, 166, 74, 0.55)"
        : accent === "success"
          ? "rgba(15, 118, 110, 0.35)"
          : undefined;
  return (
    <div className="cmp-kpi-card" style={borderColor ? { borderColor } : undefined}>
      <div className="cmp-kpi-label">{label}</div>
      <div className="cmp-kpi-value cmp-tabular">{value}</div>
      {note ? <div className="cmp-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  const s = (status ?? "").toLowerCase();
  let cls = "cmp-pill-neutral";
  if (
    [
      "active",
      "published",
      "adopted",
      "compliant",
      "approved",
      "accepted",
      "verified",
      "closed",
      "effective",
      "covered",
      "available",
      "low",
    ].includes(s)
  ) {
    cls = "cmp-pill-success";
  } else if (
    [
      "draft",
      "submitted",
      "open",
      "applicable",
      "pending_evidence",
      "under_review",
      "partially_compliant",
      "renewal_due",
      "in_progress",
      "planned",
      "completed",
      "verification",
      "mitigating",
      "partial",
      "medium",
      "preparing",
      "ready_to_submit",
      "partially_effective",
    ].includes(s)
  ) {
    cls = "cmp-pill-warn";
  } else if (
    [
      "non_compliant",
      "expired",
      "overdue",
      "rejected",
      "returned",
      "lapsed",
      "ineffective",
      "gap",
      "high",
      "critical",
      "non_conformity",
      "excluded",
    ].includes(s)
  ) {
    cls = "cmp-pill-danger";
  } else if (["superseded", "retired", "archived", "replaced", "withdrawn", "cancelled", "not_applicable"].includes(s)) {
    cls = "cmp-pill-gold";
  }
  return <span className={`cmp-pill ${cls}`}>{formatLabel(status)}</span>;
}

export function Banner({
  kind,
  message,
  onDismiss,
}: {
  kind: "error" | "success" | "warn" | "info";
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div className={`cmp-banner cmp-banner-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function GlassCard({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="cmp-card">
      <div className="cmp-card-header">
        <h2 className="cmp-card-title">{title}</h2>
        {actions ? <div className="cmp-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="cmp-empty">{message}</div>;
}

export function IntegrationBoundaryNote({ message }: { message: string }) {
  return <Banner kind="info" message={message} />;
}

"use client";

import type { ReactNode } from "react";
import { formatLabel } from "../_lib/api";

export function PageHero({
  eyebrow = "Module 36 · IT Assets & Classroom Devices",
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
    <header className="itm-hero">
      <div>
        <div className="itm-hero-eyebrow">{eyebrow}</div>
        <h1 className="itm-hero-title">{title}</h1>
        <p className="itm-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="itm-actions">{actions}</div> : null}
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
    <div className="itm-kpi-card" style={borderColor ? { borderColor } : undefined}>
      <div className="itm-kpi-label">{label}</div>
      <div className="itm-kpi-value itm-tabular">{value}</div>
      {note ? <div className="itm-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  const s = (status ?? "").toLowerCase();
  let cls = "itm-pill-neutral";
  if (
    [
      "available",
      "operational",
      "active",
      "compliant",
      "verified",
      "approved",
      "closed",
      "ready",
      "provider_reported",
      "confirmed",
      "recovered",
      "actioned",
      "good",
      "new",
    ].includes(s)
  ) {
    cls = "itm-pill-success";
  } else if (
    [
      "assigned",
      "in_service",
      "configured",
      "registered",
      "received",
      "open",
      "diagnosing",
      "awaiting_vendor",
      "repaired",
      "submitted",
      "draft",
      "expiring",
      "fair",
      "degraded",
      "manual_unverified",
      "not_confirmed",
      "requested",
      "reported",
    ].includes(s)
  ) {
    cls = "itm-pill-warn";
  } else if (
    [
      "restricted",
      "under_repair",
      "unavailable",
      "down",
      "damaged",
      "poor",
      "lost",
      "stolen",
      "compromised",
      "over_licensed",
      "expired",
      "cancelled",
      "missing",
      "serial_mismatch",
      "location_mismatch",
      "condition_issue",
      "non_compliant",
      "critical",
      "urgent",
      "high",
    ].includes(s)
  ) {
    cls = "itm-pill-danger";
  } else if (["retired", "disposed", "returned", "transferred"].includes(s)) {
    cls = "itm-pill-gold";
  }
  return <span className={`itm-pill ${cls}`}>{formatLabel(status)}</span>;
}

/**
 * Wipe status is never misrepresented: "not_confirmed" is visibly amber/warn, never a green tick.
 */
export function WipeStatusBadge({ status, wipeRef }: { status: string | null | undefined; wipeRef?: string | null }) {
  if (!status) return <span className="itm-pill itm-pill-neutral">No Wipe Recorded</span>;
  if (status === "confirmed") {
    return (
      <span className="itm-pill itm-pill-success">
        Wipe Confirmed{wipeRef ? ` (${wipeRef})` : ""}
      </span>
    );
  }
  if (status === "not_confirmed") {
    return <span className="itm-pill itm-pill-danger">Wipe Not Confirmed</span>;
  }
  return <span className="itm-pill itm-pill-neutral">Wipe Not Applicable</span>;
}

export function Banner({
  kind,
  message,
  onDismiss,
}: {
  kind: "error" | "success" | "safety" | "warn" | "info";
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={`itm-banner itm-banner-${kind}`}
      role={kind === "error" || kind === "safety" ? "alert" : "status"}
    >
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={onDismiss}>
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
    <section className="itm-card">
      <div className="itm-card-header">
        <h2 className="itm-card-title">{title}</h2>
        {actions ? <div className="itm-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="itm-empty">{message}</div>;
}

export function IntegrationBoundaryNote({ message }: { message: string }) {
  return <Banner kind="info" message={message} />;
}

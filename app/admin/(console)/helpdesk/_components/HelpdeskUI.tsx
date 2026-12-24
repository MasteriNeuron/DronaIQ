"use client";

import type { ReactNode } from "react";
import { formatLabel } from "../_lib/api";

export function ChannelBoundaryBanner({ mode = "admin" }: { mode?: "admin" | "portal" }) {
  return (
    <div className="hdk-boundary-strip" role="note">
      <span className="hdk-boundary-badge">
        {mode === "portal" ? "Self-Service Support · In-App Only" : "Module 38 · Service Desk Governance"}
      </span>
      <span>
        {mode === "portal"
          ? "Tickets are private to your account. Do not enter medical (M22) or safeguarding (M34) disclosures here—use the dedicated school channels. Notices are queued in-app only."
          : "Access is governed strictly by assigned M38 helpdesk duties. No inbound email ingestion exists, in-app notices are queued (not guaranteed delivered), and M22 medical / M34 safeguarding records are refused by design."}
      </span>
    </div>
  );
}

export function PageHero({
  eyebrow = "Module 38 · Campus Helpdesk & Service Desk",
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
    <header className="hdk-hero">
      <div>
        <div className="hdk-hero-eyebrow">{eyebrow}</div>
        <h1 className="hdk-hero-title">{title}</h1>
        <p className="hdk-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="hdk-actions">{actions}</div> : null}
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
    <div className="hdk-kpi-card" style={borderColor ? { borderColor } : undefined}>
      <div className="hdk-kpi-label">{label}</div>
      <div className="hdk-kpi-value hdk-tabular">{value}</div>
      {note ? <div className="hdk-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  const s = (status ?? "").toLowerCase();
  let cls = "hdk-pill-neutral";
  if (["active", "published", "resolved", "closed", "approved", "met", "on_track", "matches"].includes(s)) {
    cls = "hdk-pill-success";
  } else if (
    [
      "new",
      "submitted",
      "acknowledged",
      "triaged",
      "assigned",
      "in_progress",
      "awaiting_requester",
      "awaiting_third_party",
      "reopened",
      "pending",
      "in_review",
      "draft",
      "at_risk",
      "paused",
      "not_set",
    ].includes(s)
  ) {
    cls = "hdk-pill-warn";
  } else if (["breached", "rejected", "cancelled", "urgent", "high", "other_ticket", "refused"].includes(s)) {
    cls = "hdk-pill-danger";
  } else if (["retired", "archived"].includes(s)) {
    cls = "hdk-pill-gold";
  }
  return <span className={`hdk-pill ${cls}`}>{formatLabel(status)}</span>;
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  const p = (priority ?? "").toLowerCase();
  const cls =
    p === "urgent"
      ? "hdk-pill-danger"
      : p === "high"
        ? "hdk-pill-warn"
        : p === "normal"
          ? "hdk-pill-info"
          : "hdk-pill-neutral";
  return <span className={`hdk-pill ${cls}`}>{formatLabel(priority)}</span>;
}

export function SlaBadge({ state, label }: { state: string | null | undefined; label?: string }) {
  const s = (state ?? "").toLowerCase();
  const cls =
    s === "breached"
      ? "hdk-pill-danger"
      : s === "at_risk"
        ? "hdk-pill-warn"
        : s === "paused"
          ? "hdk-pill-gold"
          : s === "met" || s === "on_track"
            ? "hdk-pill-success"
            : "hdk-pill-neutral";
  return (
    <span className={`hdk-pill ${cls}`}>
      {label ? `${label}: ` : ""}
      {formatLabel(state ?? "none")}
    </span>
  );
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
    <div className={`hdk-banner hdk-banner-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="hdk-btn hdk-btn-secondary hdk-btn-sm" onClick={onDismiss}>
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
    <section className="hdk-card">
      <div className="hdk-card-header">
        <h2 className="hdk-card-title">{title}</h2>
        {actions ? <div className="hdk-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="hdk-empty">{message}</div>;
}

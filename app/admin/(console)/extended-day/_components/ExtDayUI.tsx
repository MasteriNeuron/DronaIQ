"use client";

import type { ReactNode } from "react";
import { formatLabel } from "../_lib/api";

export function PageHero({
  eyebrow = "Module 35 · Extended Day & Clubs",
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
    <header className="ext-hero">
      <div>
        <div className="ext-hero-eyebrow">{eyebrow}</div>
        <h1 className="ext-hero-title">{title}</h1>
        <p className="ext-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="ext-actions">{actions}</div> : null}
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
  accent?: "default" | "danger" | "gold";
}) {
  const borderColor =
    accent === "danger"
      ? "rgba(180, 35, 24, 0.35)"
      : accent === "gold"
        ? "rgba(210, 166, 74, 0.55)"
        : undefined;
  return (
    <div className="ext-kpi-card" style={borderColor ? { borderColor } : undefined}>
      <div className="ext-kpi-label">{label}</div>
      <div className="ext-kpi-value ext-tabular">{value}</div>
      {note ? <div className="ext-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  const s = (status ?? "").toLowerCase();
  let cls = "ext-pill-neutral";
  if (["published", "active", "present", "checked_out", "completed", "invoiced", "paid"].includes(s)) {
    cls = "ext-pill-success";
  } else if (["waitlisted", "pending_approval", "late", "paused", "in_progress", "refund_requested", "queued"].includes(s)) {
    cls = "ext-pill-warn";
  } else if (["restricted", "cancelled", "rejected", "absent", "revoked", "refund_rejected"].includes(s)) {
    cls = "ext-pill-danger";
  } else if (["refund_approved", "early_departure"].includes(s)) {
    cls = "ext-pill-gold";
  }
  return <span className={`ext-pill ${cls}`}>{formatLabel(status)}</span>;
}

export function Banner({
  kind,
  message,
  onDismiss,
}: {
  kind: "error" | "success" | "safety" | "info";
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div className={`ext-banner ext-banner-${kind}`} role={kind === "error" || kind === "safety" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={onDismiss}>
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
    <section className="ext-card">
      <div className="ext-card-header">
        <h2 className="ext-card-title">{title}</h2>
        {actions ? <div className="ext-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="ext-empty">{message}</div>;
}

"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { EventsApiError } from "../_lib/api";

export type EvTone = "neutral" | "navy" | "gold" | "teal" | "amber" | "coral" | "blue" | "plum";

export function EvBadge({ tone = "neutral", children }: { tone?: EvTone; children: ReactNode }) {
  return <span className={`ev-badge ev-badge-${tone}`}>{children}</span>;
}

export function statusTone(value: string | null | undefined): EvTone {
  switch ((value ?? "").toLowerCase()) {
    case "cancelled":
    case "rejected":
    case "revoked":
    case "not_delivered":
      return "coral";
    case "pending":
    case "needs_review":
    case "waitlisted":
    case "pending_payment":
    case "submitted":
    case "requested":
      return "amber";
    case "planned":
    case "registered":
    case "draft":
    case "eligible":
      return "blue";
    case "approved":
    case "registration_open":
    case "completed":
    case "checked_in":
    case "confirmed":
    case "delivered":
    case "created":
    case "granted":
    case "active":
      return "teal";
    case "staff":
      return "plum";
    default:
      return "neutral";
  }
}

export function categoryTone(category: string | null | undefined): EvTone {
  switch ((category ?? "").toLowerCase()) {
    case "academic":
    case "stem":
      return "blue";
    case "sports":
      return "teal";
    case "cultural":
    case "arts":
    case "music":
      return "plum";
    case "ceremony":
    case "competition":
      return "gold";
    case "field_trip":
    case "workshop":
      return "amber";
    default:
      return "navy";
  }
}

export function formatEvDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function formatEvDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export function formatEvTimeRange(startsAt?: string | null, endsAt?: string | null): string {
  if (!startsAt && !endsAt) return "All day (IST)";
  const s = startsAt ? startsAt.slice(0, 5) : "00:00";
  const e = endsAt ? endsAt.slice(0, 5) : "23:59";
  return `${s} – ${e} IST`;
}

export function EvBanner({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "warn" | "danger";
  title?: string;
  children: ReactNode;
}) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warn"
        ? AlertTriangle
        : tone === "danger"
          ? ShieldAlert
          : Info;
  return (
    <div className={`ev-banner ev-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
      <div style={{ minWidth: 0, flex: 1 }}>
        {title ? <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function EvErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const isApi = error instanceof EventsApiError;
  const tone = isApi && (error.status === 403 || error.status === 404 || error.status === 503) ? "warn" : "danger";
  const title = isApi
    ? error.status === 403
      ? "Role-scoped events access"
      : error.status === 404
        ? "Not found in your campus or visibility scope"
        : error.status === 409
          ? "Schedule, capacity, consent, or version conflict"
          : error.status === 503
            ? "Companion module not configured"
            : "Request could not be completed"
    : "Unable to complete events request";
  const msg = error instanceof Error ? error.message : "An unexpected error occurred.";

  return (
    <EvBanner tone={tone} title={title}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <span>{msg}</span>
        {onRetry ? (
          <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    </EvBanner>
  );
}

export function EvEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ev-empty">
      {icon ? <div style={{ color: "var(--ev-navy)", opacity: 0.7 }}>{icon}</div> : null}
      <div className="ev-display" style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--ev-navy)" }}>
        {title}
      </div>
      <div style={{ maxWidth: "34rem", fontSize: "0.84rem", lineHeight: 1.5 }}>{description}</div>
      {action ? <div style={{ marginTop: "0.35rem" }}>{action}</div> : null}
    </div>
  );
}

export function EvKpiCard({
  label,
  value,
  hint,
  icon,
  tone = "navy",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: "navy" | "teal" | "amber" | "coral" | "blue" | "gold";
}) {
  const accent: Record<typeof tone, string> = {
    navy: "var(--ev-navy)",
    teal: "var(--ev-teal)",
    amber: "var(--ev-amber)",
    coral: "var(--ev-coral)",
    blue: "var(--ev-blue)",
    gold: "var(--ev-gold)",
  };
  return (
    <div className="ev-kpi-card" style={{ borderTop: `3px solid ${accent[tone]}` }}>
      <div className="ev-kpi-label">
        <span>{label}</span>
        {icon ? <span style={{ color: accent[tone] }}>{icon}</span> : null}
      </div>
      <div className="ev-kpi-value ev-display ev-tabular">{value}</div>
      {hint ? <div className="ev-kpi-hint">{hint}</div> : null}
    </div>
  );
}

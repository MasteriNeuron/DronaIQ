"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { FacilitiesApiError } from "../_lib/api";

export type FacTone = "neutral" | "navy" | "gold" | "teal" | "amber" | "coral" | "blue";

export function FacBadge({ tone = "neutral", children }: { tone?: FacTone; children: ReactNode }) {
  return <span className={`fac-badge fac-badge-${tone}`}>{children}</span>;
}

export function statusTone(value: string | null | undefined): FacTone {
  switch ((value ?? "").toLowerCase()) {
    case "urgent":
    case "unsafe":
    case "emergency":
    case "failed":
    case "fail":
    case "rejected":
    case "revoked":
    case "unavailable":
      return "coral";
    case "high":
    case "poor":
    case "pending_approval":
    case "on_hold":
    case "submitted":
    case "requested":
    case "recorded":
    case "degraded":
      return "amber";
    case "in_progress":
    case "assigned":
    case "scheduled":
    case "fair":
    case "normal":
      return "blue";
    case "good":
    case "active":
    case "approved":
    case "completed":
    case "closed":
    case "posted":
    case "issued":
    case "pass":
    case "passed":
      return "teal";
    default:
      return "neutral";
  }
}

export function formatFacDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatFacDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FacBanner({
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
    <div className={`fac-banner fac-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
      <div style={{ minWidth: 0, flex: 1 }}>
        {title ? <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function FacErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const isApi = error instanceof FacilitiesApiError;
  const tone = isApi && (error.status === 403 || error.status === 404) ? "warn" : "danger";
  const title = isApi
    ? error.status === 403
      ? "Role-scoped facilities access"
      : error.status === 404
        ? "Not found in your authorized scope"
        : error.status === 409
          ? "Conflict or separation-of-duties rule"
          : "Request could not be completed"
    : "Unable to complete facilities request";
  const msg = error instanceof Error ? error.message : "An unexpected error occurred.";

  return (
    <FacBanner tone={tone} title={title}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <span>{msg}</span>
        {onRetry ? (
          <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    </FacBanner>
  );
}

export function FacEmptyState({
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
    <div className="fac-empty">
      {icon ? <div style={{ color: "var(--fac-navy)", opacity: 0.7 }}>{icon}</div> : null}
      <div className="fac-display" style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--fac-navy)" }}>
        {title}
      </div>
      <div style={{ maxWidth: "34rem", fontSize: "0.84rem", lineHeight: 1.5 }}>{description}</div>
      {action ? <div style={{ marginTop: "0.35rem" }}>{action}</div> : null}
    </div>
  );
}

export function FacKpiCard({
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
  tone?: "navy" | "teal" | "amber" | "coral" | "blue";
}) {
  const accent: Record<typeof tone, string> = {
    navy: "var(--fac-navy)",
    teal: "var(--fac-teal)",
    amber: "var(--fac-amber)",
    coral: "var(--fac-coral)",
    blue: "var(--fac-blue)",
  };
  return (
    <div className="fac-kpi-card" style={{ borderTop: `3px solid ${accent[tone]}` }}>
      <div className="fac-kpi-label">
        <span>{label}</span>
        {icon ? <span style={{ color: accent[tone] }}>{icon}</span> : null}
      </div>
      <div className="fac-kpi-value fac-display fac-tabular">{value}</div>
      {hint ? <div className="fac-kpi-hint">{hint}</div> : null}
    </div>
  );
}

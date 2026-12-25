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
      <Icon size={18} className="fac-u-41" aria-hidden />
      <div className="fac-u-81">
        {title ? <div className="fac-u-82">{title}</div> : null}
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
      <div className="fac-u-31">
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
      {icon ? <div className="fac-u-83">{icon}</div> : null}
      <div className="fac-display fac-u-84">
        {title}
      </div>
      <div className="fac-u-85">{description}</div>
      {action ? <div className="fac-u-86">{action}</div> : null}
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
  return (
    <div className={`fac-kpi-card fac-kpi-tone-${tone}`}>
      <div className="fac-kpi-label">
        <span>{label}</span>
        {icon ? <span className={`fac-tone-${tone}`}>{icon}</span> : null}
      </div>
      <div className="fac-kpi-value fac-display fac-tabular">{value}</div>
      {hint ? <div className="fac-kpi-hint">{hint}</div> : null}
    </div>
  );
}

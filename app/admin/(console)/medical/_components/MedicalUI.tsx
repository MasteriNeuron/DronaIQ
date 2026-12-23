"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Lock, ShieldAlert } from "lucide-react";
import { MedicalApiError } from "../_lib/api";

export type BadgeTone = "neutral" | "navy" | "gold" | "teal" | "amber" | "coral" | "blue";

export function MedBadge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`med-badge med-badge-${tone}`}>{children}</span>;
}

export function severityTone(severity: string | null | undefined): BadgeTone {
  switch ((severity ?? "").toLowerCase()) {
    case "life_threatening":
    case "critical":
    case "urgent":
      return "coral";
    case "severe":
    case "serious":
    case "high":
    case "overdue":
      return "amber";
    case "moderate":
    case "soon":
    case "follow_up":
    case "referred":
      return "blue";
    case "mild":
    case "low":
    case "normal":
    case "given":
    case "active":
    case "closed":
    case "done":
    case "acknowledged":
      return "teal";
    default:
      return "neutral";
  }
}

export function formatMedicalDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatMedicalDateTime(iso: string | null | undefined): string {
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

export function MedBanner({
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
    <div className={`med-banner med-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
      <div style={{ minWidth: 0, flex: 1 }}>
        {title ? <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function MedErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const isApi = error instanceof MedicalApiError;
  const tone = isApi && (error.status === 403 || error.status === 404) ? "warn" : "danger";
  const title = isApi
    ? error.status === 403
      ? "Restricted clinical / welfare scope"
      : error.status === 404
        ? "Not found in your authorized scope"
        : error.status === 409
          ? "Record conflict — reload required"
          : error.status === 429
            ? "Emergency access rate limit reached"
            : "Request could not be completed"
    : "Unable to load medical records";
  const msg = error instanceof Error ? error.message : "An unexpected error occurred.";

  return (
    <MedBanner tone={tone} title={title}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <span>{msg}</span>
        {onRetry ? (
          <button type="button" className="med-btn med-btn-secondary med-btn-sm" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    </MedBanner>
  );
}

export function MedEmptyState({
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
    <div className="med-empty">
      {icon ? <div style={{ color: "var(--med-navy)", opacity: 0.72 }}>{icon}</div> : null}
      <div className="med-display" style={{ fontWeight: 700, fontSize: "0.96rem", color: "var(--med-navy)" }}>
        {title}
      </div>
      <div style={{ maxWidth: "34rem", fontSize: "0.84rem", lineHeight: 1.5 }}>{description}</div>
      {action ? <div style={{ marginTop: "0.4rem" }}>{action}</div> : null}
    </div>
  );
}

export function MedPrivacyPill({ label = "Confidential · Access Audited" }: { label?: string }) {
  return (
    <span className="med-privacy-pill">
      <Lock size={13} aria-hidden />
      {label}
    </span>
  );
}

export function MedKpiCard({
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
  const accentMap: Record<typeof tone, string> = {
    navy: "var(--med-navy)",
    teal: "var(--med-teal)",
    amber: "var(--med-amber)",
    coral: "var(--med-coral)",
    blue: "var(--med-blue)",
  };
  return (
    <div className="med-kpi-card" style={{ borderTop: `3px solid ${accentMap[tone]}` }}>
      <div className="med-kpi-label">
        <span>{label}</span>
        {icon ? <span style={{ color: accentMap[tone] }}>{icon}</span> : null}
      </div>
      <div className="med-kpi-value med-display med-tabular">{value}</div>
      {hint ? <div className="med-kpi-hint">{hint}</div> : null}
    </div>
  );
}

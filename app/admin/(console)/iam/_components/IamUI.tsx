"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Lock, ShieldAlert } from "lucide-react";
import { IamApiError } from "../_lib/api";

export type PillTone = "navy" | "gold" | "teal" | "amber" | "coral" | "blue" | "neutral";

export function IamPill({ tone = "neutral", children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`iam-pill iam-pill-${tone}`}>{children}</span>;
}

export function statusTone(status: string | null | undefined): PillTone {
  switch ((status ?? "").toLowerCase()) {
    case "active":
    case "approved":
    case "keep":
    case "closed":
      return "teal";
    case "pending":
    case "invited":
    case "open":
      return "amber";
    case "suspended":
    case "rejected":
    case "suspend":
    case "expired":
      return "coral";
    case "cancelled":
      return "neutral";
    default:
      return "blue";
  }
}

export function formatIamDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatIamDateTime(iso: string | null | undefined): string {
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

export function IamKpi({
  label,
  value,
  hint,
  tone = "navy",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "navy" | "gold" | "teal" | "coral" | "blue";
}) {
  return (
    <div className={`iam-kpi iam-kpi-${tone}`}>
      <div className="iam-kpi-label">{label}</div>
      <div className="iam-kpi-val">{value}</div>
      {hint ? <div className="iam-kpi-hint">{hint}</div> : null}
    </div>
  );
}

export function IamBanner({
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
    <div className={`iam-banner iam-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon size={18} aria-hidden />
      <div>
        {title ? <div className="iam-banner-title">{title}</div> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function IamErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const isApi = error instanceof IamApiError;
  const tone = isApi && (error.status === 403 || error.status === 404) ? "warn" : "danger";
  const title = isApi
    ? error.code === "mfa_required"
      ? "MFA verification required"
      : error.status === 403
        ? "Access denied by backend authority"
        : error.status === 404
          ? "Not found in your authorized scope"
          : error.status === 409
            ? "State conflict — reload required"
            : "IAM request failed"
    : "Unable to complete IAM operation";
  const msg = error instanceof Error ? error.message : "An unexpected error occurred.";
  return (
    <IamBanner tone={tone} title={title}>
      <div className="iam-between">
        <span>{msg}</span>
        {onRetry ? (
          <button type="button" className="iam-btn iam-btn-secondary iam-btn-sm" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </IamBanner>
  );
}

export function IamPermissionDenied({
  area,
  detail,
}: {
  area: string;
  detail?: string;
}) {
  return (
    <section className="iam-card" aria-label="Permission denied">
      <div className="iam-banner iam-banner-warn" role="status">
        <Lock size={18} aria-hidden />
        <div>
          <div className="iam-banner-title">Restricted: {area}</div>
          <div>
            {detail ??
              "Your current school role, designation, or campus scope does not permit viewing or modifying this IAM resource."}
          </div>
        </div>
      </div>
    </section>
  );
}

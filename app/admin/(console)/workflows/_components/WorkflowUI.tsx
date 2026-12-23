"use client";

import type { ReactNode } from "react";

export type WfTone = "ok" | "warn" | "danger" | "info" | "gold" | "neutral";

export function statusTone(status?: string | null): WfTone {
  switch (status) {
    case "active":
    case "published":
    case "completed":
    case "approved":
    case "done":
    case "ok":
      return "ok";
    case "submitted":
    case "pending":
    case "waiting":
    case "in_progress":
    case "at_risk":
    case "suspended":
      return "warn";
    case "failed":
    case "dead":
    case "rejected":
    case "expired":
    case "breached":
    case "urgent":
      return "danger";
    case "draft":
    case "high":
      return "gold";
    case "open":
    case "workflow":
      return "info";
    default:
      return "neutral";
  }
}

export function WfBadge({ tone = "neutral", children }: { tone?: WfTone; children: ReactNode }) {
  return (
    <span className="wf-badge" data-tone={tone}>
      {children}
    </span>
  );
}

export function WfPageHeader({
  kicker,
  title,
  description,
  actions,
}: {
  kicker: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="wf-header">
      <div className="wf-header-content">
        <div className="wf-kicker">{kicker}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="wf-header-actions wf-no-print">{actions}</div> : null}
    </header>
  );
}

export function WfKpiCard({
  label,
  value,
  sub,
  accent = "navy",
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: "gold" | "navy" | "ok" | "warn" | "danger";
}) {
  return (
    <div className="wf-kpi-card" data-accent={accent}>
      <span className="wf-kpi-label">{label}</span>
      <span className="wf-kpi-value">{value}</span>
      {sub ? <span className="wf-kpi-sub">{sub}</span> : null}
    </div>
  );
}

export function WfPanel({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="wf-panel">
      <div className="wf-panel-head">
        <div>
          <h2 className="wf-panel-title">{title}</h2>
          {subtitle ? <p className="wf-panel-subtitle">{subtitle}</p> : null}
        </div>
        {actions ? <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>{actions}</div> : null}
      </div>
      <div className="wf-panel-body">{children}</div>
    </section>
  );
}

export function WfAlert({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "ok" | "warn" | "danger";
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="wf-alert" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      {title ? <div className="wf-alert-title">{title}</div> : null}
      <div>{children}</div>
    </div>
  );
}

export function WfEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="wf-empty">
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div style={{ marginTop: "0.85rem" }}>{action}</div> : null}
    </div>
  );
}

export function WfLoadingBlock({ label = "Loading workflow governance data..." }: { label?: string }) {
  return (
    <div className="wf-empty" aria-live="polite">
      <p>{label}</p>
    </div>
  );
}

export function WfModal({
  open,
  title,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="wf-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="wf-modal">
        <div className="wf-modal-head">
          <h3 className="wf-panel-title">{title}</h3>
          <button type="button" className="wf-btn wf-btn-outline wf-btn-sm" onClick={onClose} aria-label="Close modal">
            Close
          </button>
        </div>
        <div className="wf-modal-body">{children}</div>
        {footer ? <div className="wf-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

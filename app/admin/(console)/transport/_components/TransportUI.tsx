"use client";

import type { ReactNode } from "react";
import type { GpsProviderStatus } from "../_lib/api";

export type TrnTone = "neutral" | "success" | "warning" | "danger" | "info";

export function TrnBadge({ tone = "neutral", children }: { tone?: TrnTone; children: ReactNode }) {
  return <span className={`trn-badge trn-badge-${tone}`}>{children}</span>;
}

export function TrnKpi({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string | number;
  note?: string;
  tone?: TrnTone;
}) {
  return (
    <div className="trn-kpi">
      <div className="trn-kpi-label">{label}</div>
      <div className="trn-kpi-value">{value}</div>
      {note ? (
        <div className="trn-kpi-note">
          {tone ? <TrnBadge tone={tone}>{note}</TrnBadge> : note}
        </div>
      ) : null}
    </div>
  );
}

export function TrnCard({
  title,
  subtitle,
  action,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="trn-card">
      {title || action ? (
        <div className="trn-card-header">
          <div>
            {title ? <h2 className="trn-card-title">{title}</h2> : null}
            {subtitle ? <p className="trn-card-subtitle">{subtitle}</p> : null}
          </div>
          {action ? <div className="trn-actions">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function TrnBanner({
  tone = "info",
  children,
  onDismiss,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className={`trn-banner trn-banner-${tone}`} role="status">
      <div>{children}</div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="trn-btn trn-btn-secondary trn-btn-sm"
          aria-label="Dismiss message"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function TrnEmpty({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="trn-empty">
      <div style={{ fontWeight: 600, color: "var(--trn-ink)" }}>{title}</div>
      {detail ? <div style={{ marginTop: "0.25rem" }}>{detail}</div> : null}
    </div>
  );
}

export function TrnModal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="trn-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="trn-modal">
        <div className="trn-card-header">
          <div>
            <h3 className="trn-card-title">{title}</h3>
            {subtitle ? <p className="trn-card-subtitle">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="trn-btn trn-btn-secondary trn-btn-sm">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function TrnGpsStatusBadge({ status }: { status: GpsProviderStatus | null }) {
  if (!status) return <TrnBadge tone="neutral">GPS: Checking…</TrnBadge>;
  if (status.enabled && status.mode === "live") {
    return <TrnBadge tone="success">GPS Live ({status.provider})</TrnBadge>;
  }
  return <TrnBadge tone="warning">GPS Unconfigured (Fail-Safe)</TrnBadge>;
}

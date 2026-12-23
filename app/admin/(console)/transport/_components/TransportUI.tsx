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
      <div style={{ fontWeight: 650, color: "var(--trn-deep-navy)" }}>{title}</div>
      {detail ? <div style={{ marginTop: "0.3rem" }}>{detail}</div> : null}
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

/** Data-driven segmented compliance bar — renders real API counts only. */
export function TrnComplianceMeter({
  compliant,
  expiringSoon,
  expired,
}: {
  compliant: number;
  expiringSoon: number;
  expired: number;
}) {
  const total = compliant + expiringSoon + expired;
  if (total === 0) {
    return <TrnEmpty title="No compliance documents logged" detail="Add vehicle or crew compliance documents to monitor expiry." />;
  }
  const okPct = (compliant / total) * 100;
  const warnPct = (expiringSoon / total) * 100;
  const expPct = (expired / total) * 100;
  return (
    <div>
      <div className="trn-meter-track" role="img" aria-label={`${compliant} compliant, ${expiringSoon} expiring soon, ${expired} expired`}>
        <div className="trn-meter-fill" style={{ width: `${okPct}%`, background: "#0f766e" }} />
        <div className="trn-meter-fill" style={{ width: `${warnPct}%`, background: "#d2a64a" }} />
        <div className="trn-meter-fill" style={{ width: `${expPct}%`, background: "#be123c" }} />
      </div>
      <div className="trn-meter-legend">
        <span>
          <span className="trn-meter-dot" style={{ background: "#0f766e" }} />
          Compliant ({compliant})
        </span>
        <span>
          <span className="trn-meter-dot" style={{ background: "#d2a64a" }} />
          Expiring Soon ({expiringSoon})
        </span>
        <span>
          <span className="trn-meter-dot" style={{ background: "#be123c" }} />
          Expired ({expired})
        </span>
      </div>
    </div>
  );
}

/** Data-driven fleet utilization progress bar. */
export function TrnUtilizationMeter({
  assigned,
  capacity,
  utilizationPct,
}: {
  assigned: number;
  capacity: number;
  utilizationPct: number;
}) {
  const clamped = Math.max(0, Math.min(100, utilizationPct));
  const fillColor = clamped >= 95 ? "#be123c" : clamped >= 80 ? "#d2a64a" : "#10243d";
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "0.4rem" }}>
        <span style={{ fontWeight: 650, color: "var(--trn-deep-navy)" }}>Seat Utilization</span>
        <span className="trn-mono" style={{ fontWeight: 700 }}>
          {assigned} / {capacity} seats ({utilizationPct}%)
        </span>
      </div>
      <div className="trn-meter-track" role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
        <div className="trn-meter-fill" style={{ width: `${clamped}%`, background: fillColor }} />
      </div>
    </div>
  );
}

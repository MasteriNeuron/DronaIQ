"use client";

import React, { useEffect } from "react";
import { formatLabel, type MyDuty, type SuppressedCount } from "../_lib/api";

export interface JourneyStep {
  id: string;
  label: string;
  description: string;
  state: "done" | "current" | "upcoming";
}

export function SupportHero({
  eyebrow = "Module 34 · Student Support & Inclusion",
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="sup-hero">
      <div>
        <div className="sup-hero-eyebrow">{eyebrow}</div>
        <h1 className="sup-hero-title">{title}</h1>
        <p className="sup-hero-sub">{subtitle}</p>
      </div>
      {actions ? <div className="sup-hero-actions">{actions}</div> : null}
    </header>
  );
}

export function GlassCard({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="sup-card">
      <div className="sup-card-header">
        <div>
          <h2 className="sup-card-title">{title}</h2>
          {subtitle ? <p className="sup-card-sub">{subtitle}</p> : null}
        </div>
        {actions ? <div className="sup-row-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function KpiTile({
  label,
  value,
  note,
}: {
  label: string;
  value: SuppressedCount | string | number | null | undefined;
  note?: string;
}) {
  return (
    <div className="sup-kpi">
      <div className="sup-kpi-label">{label}</div>
      <div className="sup-kpi-value">{value === null || value === undefined ? "—" : String(value)}</div>
      {note ? <div className="sup-kpi-note">{note}</div> : null}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const isPositive =
    s === "active" || s === "approved" || s === "completed" || s === "held" || s === "done" || s === "accepted";
  const isPending =
    s === "pending_approval" || s === "requested" || s === "submitted" || s === "scheduled" || s === "urgent";
  const isNegative = s === "rejected" || s === "withdrawn" || s === "cancelled" || s === "expired";
  const isDraft = s === "draft" || s === "paused" || s === "open";

  const tone = isPositive
    ? "sup-badge-green"
    : isPending
      ? "sup-badge-amber"
      : isNegative
        ? "sup-badge-red"
        : isDraft
          ? "sup-badge-gold"
          : "sup-badge-slate";

  const glyph = isPositive ? "✓" : isPending ? "◷" : isNegative ? "✕" : isDraft ? "✎" : "●";

  return (
    <span className={`sup-badge ${tone}`}>
      <span aria-hidden="true">{glyph}</span>
      <span>{formatLabel(status)}</span>
    </span>
  );
}

export function DutyChipBar({ duties }: { duties: MyDuty[] }) {
  const supportDuties = duties.filter(
    (d) =>
      d.role === "support_coordinator" ||
      d.role === "special_educator" ||
      d.role === "counsellor" ||
      d.role === "support_auditor",
  );
  return (
    <div className="sup-banner sup-banner-info" role="region" aria-label="Authorised Student Support Duties">
      <strong>Authorised Support Duties (Server-Enforced): </strong>
      {supportDuties.length > 0 ? (
        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.35rem", marginLeft: "0.35rem" }}>
          {supportDuties.map((d, i) => (
            <span key={`${d.role}-${d.campus_id ?? "all"}-${i}`} className="sup-badge sup-badge-navy">
              <span aria-hidden="true">◆</span>
              <span>
                {formatLabel(d.role)} · {d.campus_id ? `Campus ${d.campus_id.slice(0, 8)}` : "All Campuses"}
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span>
          No explicit Student Support duty assigned. School roles (principal, admin, teacher) grant no implicit support access; participating teachers see only reduced classroom instructions for students on their team. UI controls never replace backend authorization.
        </span>
      )}
    </div>
  );
}

export function SupportBoundaryBanner({ showExamNotice = false }: { showExamNotice?: boolean }) {
  return (
    <div className="sup-banner sup-banner-gold" role="note">
      <strong>Support Governance Boundaries:</strong> Support needs use school-configured categories only (never clinical labels).{" "}
      {showExamNotice
        ? "Examination accommodations are recorded for operational reference only — M34 has no automated contract with M5, M9, or M10 examination engines. "
        : ""}
      Student users have no M34 support write path. M25 document downloads remain subject to M34 parent-record authorization.
    </div>
  );
}

export function JourneyStepper({ label, steps }: { label: string; steps: JourneyStep[] }) {
  return (
    <ol className="sup-stepper" aria-label={label}>
      {steps.map((step, idx) => {
        const cls =
          step.state === "done" ? "sup-step sup-step-done" : step.state === "current" ? "sup-step sup-step-current" : "sup-step";
        const glyph = step.state === "done" ? "✓" : step.state === "current" ? "●" : "○";
        return (
          <li key={step.id} className={cls} aria-current={step.state === "current" ? "step" : undefined}>
            <div className="sup-step-head">
              <span aria-hidden="true">{glyph}</span>
              <span>
                {idx + 1}. {step.label}
              </span>
            </div>
            <div className="sup-step-desc">{step.description}</div>
          </li>
        );
      })}
    </ol>
  );
}

export function MetricBarList({
  label,
  entries,
}: {
  label: string;
  entries: Array<[string, SuppressedCount]>;
}) {
  if (entries.length === 0) return <EmptyState message="No metrics recorded in current scope." />;
  const numericValues = entries.map(([, v]) => (v === "<5" ? 0 : Number(v))).filter((n) => Number.isFinite(n));
  const maxVal = Math.max(1, ...numericValues);

  return (
    <div className="sup-bar-list" role="list" aria-label={label}>
      {entries.map(([key, value]) => {
        const suppressed = value === "<5";
        const pct = suppressed ? 0 : Math.min(100, Math.max(4, Math.round((Number(value) / maxVal) * 100)));
        return (
          <div key={key} className="sup-bar-row" role="listitem">
            <div className="sup-bar-meta">
              <span>{formatLabel(key)}</span>
              <span className="sup-tabular">{suppressed ? "<5 (suppressed)" : String(value)}</span>
            </div>
            <div className="sup-bar-track" aria-hidden="true">
              {suppressed ? <div className="sup-bar-suppressed" /> : <div className="sup-bar-fill" style={{ width: `${pct}%` }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function RestrictedAccessNotice({
  onRetry,
  backHref = "/admin/student-support",
  backLabel = "Return to Student Support Dashboard",
}: {
  onRetry?: () => void;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="sup-restricted-box" role="alert">
      <strong>Access Restricted or Record Unavailable</strong>
      <p style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.5 }}>
        Authorization is enforced strictly by the server based on explicit support duties and team membership. This notice does not confirm whether a record exists or whether any individual is associated with it.
      </p>
      <div className="sup-row-actions">
        <a href={backHref} className="sup-btn sup-btn-outline sup-btn-sm">
          {backLabel}
        </a>
        {onRetry ? (
          <button type="button" className="sup-btn sup-btn-primary sup-btn-sm" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ConflictBanner({ message, onReload }: { message: string | null; onReload: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" aria-live="assertive" className="sup-banner sup-banner-error">
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
        <span>
          <strong>Version Conflict (409):</strong> {message}
        </span>
        <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" onClick={onReload}>
          Reload Latest Record
        </button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  busy = false,
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  busy?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="sup-modal-backdrop" role="presentation" onClick={() => (!busy ? onCancel() : undefined)}>
      <div
        className="sup-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sup-confirm-title"
        aria-describedby="sup-confirm-body"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="sup-confirm-title" className="sup-modal-title">
          {title}
        </h3>
        <p id="sup-confirm-body" className="sup-modal-body">
          {body}
        </p>
        <div className="sup-row-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`sup-btn sup-btn-sm ${danger ? "sup-btn-danger" : "sup-btn-primary"}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" aria-live="assertive" className="sup-banner sup-banner-error">
      {message}
    </div>
  );
}

export function NoticeBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" aria-live="polite" className="sup-banner sup-banner-success">
      {message}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="sup-empty">{message}</div>;
}

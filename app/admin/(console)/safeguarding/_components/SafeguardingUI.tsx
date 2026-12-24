"use client";

import React, { useEffect } from "react";
import {
  formatLabel,
  type CaseAccessLevel,
  type MyDuty,
  type SuppressedCount,
} from "../../student-support/_lib/api";

export interface SgJourneyStep {
  id: string;
  label: string;
  description: string;
  state: "done" | "current" | "upcoming";
}

export function SgPanel({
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
    <section className="sg-panel">
      <div className="sg-panel-header">
        <div>
          <h2 className="sg-panel-title">{title}</h2>
          {subtitle ? <p className="sg-panel-sub">{subtitle}</p> : null}
        </div>
        {actions ? <div className="sg-row-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SgKpi({
  label,
  value,
}: {
  label: string;
  value: SuppressedCount | string | number | null | undefined;
}) {
  return (
    <div className="sg-kpi">
      <div className="sg-kpi-label">{label}</div>
      <div className="sg-kpi-value">{value === null || value === undefined ? "—" : String(value)}</div>
    </div>
  );
}

export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls =
    urgency === "immediate"
      ? "sg-badge-immediate"
      : urgency === "urgent"
        ? "sg-badge-urgent"
        : "sg-badge-deep";
  const glyph = urgency === "immediate" ? "▲" : urgency === "urgent" ? "◆" : "●";
  return (
    <span className={`sg-badge ${cls}`}>
      <span aria-hidden="true">{glyph}</span>
      <span>{formatLabel(urgency)}</span>
    </span>
  );
}

export function CaseStatusBadge({ status }: { status: string }) {
  const cls =
    status === "escalated"
      ? "sg-badge-immediate"
      : status === "closed"
        ? "sg-badge-closed"
        : status === "open" || status === "triaged"
          ? "sg-badge-green"
          : "sg-badge-urgent";
  const glyph =
    status === "escalated" ? "▲" : status === "closed" ? "■" : status === "new" ? "○" : "●";
  return (
    <span className={`sg-badge ${cls}`}>
      <span aria-hidden="true">{glyph}</span>
      <span>{formatLabel(status)}</span>
    </span>
  );
}

export function AccessLevelBadge({ level }: { level: CaseAccessLevel }) {
  const meta: Record<CaseAccessLevel, { glyph: string; label: string }> = {
    lead: { glyph: "★", label: "Safeguarding Lead" },
    work: { glyph: "◆", label: "Assigned / Investigator" },
    read: { glyph: "◎", label: "Read-Only Reviewer" },
    glass: { glyph: "⏱", label: "Break-Glass (Read-Only)" },
  };
  return (
    <span className={`sg-badge ${level === "glass" ? "sg-badge-glass" : "sg-badge-deep"}`}>
      <span aria-hidden="true">{meta[level].glyph}</span>
      <span>{meta[level].label}</span>
    </span>
  );
}

export function SgDutyStrip({ duties }: { duties: MyDuty[] }) {
  const sgDuties = duties.filter(
    (d) =>
      d.role === "safeguarding_lead" ||
      d.role === "safeguarding_officer" ||
      d.role === "safeguarding_auditor",
  );
  return (
    <div className="sg-banner sg-banner-neutral" role="region" aria-label="Safeguarding Duty Scope">
      <strong>Safeguarding Duty Scope (Server-Enforced): </strong>
      {sgDuties.length > 0 ? (
        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.35rem", marginLeft: "0.35rem" }}>
          {sgDuties.map((d, i) => (
            <span key={`${d.role}-${d.campus_id ?? "all"}-${i}`} className="sg-badge sg-badge-deep">
              <span aria-hidden="true">★</span>
              <span>
                {formatLabel(d.role)} · {d.campus_id ? `Campus ${d.campus_id.slice(0, 8)}` : "All Campuses"}
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span>
          No safeguarding duty held. School roles (principal, super admin, admin staff, teacher) confer zero implicit safeguarding access. Authorised principals/super admins may request single-case read-only break-glass access (1–4 hours). Frontend views never replace backend authorization.
        </span>
      )}
    </div>
  );
}

export function SgJourneyStepper({ label, steps }: { label: string; steps: SgJourneyStep[] }) {
  return (
    <ol className="sg-stepper" aria-label={label}>
      {steps.map((step, idx) => {
        const cls =
          step.state === "done" ? "sg-step sg-step-done" : step.state === "current" ? "sg-step sg-step-current" : "sg-step";
        const glyph = step.state === "done" ? "✓" : step.state === "current" ? "●" : "○";
        return (
          <li key={step.id} className={cls} aria-current={step.state === "current" ? "step" : undefined}>
            <div className="sg-step-head">
              <span aria-hidden="true">{glyph}</span>
              <span>
                {idx + 1}. {step.label}
              </span>
            </div>
            <div className="sg-step-desc">{step.description}</div>
          </li>
        );
      })}
    </ol>
  );
}

export function SgMetricBarList({
  label,
  entries,
}: {
  label: string;
  entries: Array<[string, SuppressedCount]>;
}) {
  if (entries.length === 0) return <SgEmptyState message="No aggregate counts in scope." />;
  const numericValues = entries.map(([, v]) => (v === "<5" ? 0 : Number(v))).filter((n) => Number.isFinite(n));
  const maxVal = Math.max(1, ...numericValues);

  return (
    <div className="sg-bar-list" role="list" aria-label={label}>
      {entries.map(([key, value]) => {
        const suppressed = value === "<5";
        const pct = suppressed ? 0 : Math.min(100, Math.max(4, Math.round((Number(value) / maxVal) * 100)));
        return (
          <div key={key} className="sg-bar-row" role="listitem">
            <div className="sg-bar-meta">
              <span>{formatLabel(key)}</span>
              <span className="sg-tabular">{suppressed ? "<5 (suppressed)" : String(value)}</span>
            </div>
            <div className="sg-bar-track" aria-hidden="true">
              {suppressed ? <div className="sg-bar-suppressed" /> : <div className="sg-bar-fill" style={{ width: `${pct}%` }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SgRestrictedAccessNotice({
  backHref = "/admin/safeguarding",
  backLabel = "Return to Restricted Case Queue",
}: {
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="sg-restricted-box" role="alert">
      <strong>Access Restricted or Case Unavailable</strong>
      <p style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.5, color: "#334155" }}>
        Safeguarding authorization is enforced strictly by the server and every denied read is recorded in the immutable audit log. This notice does not confirm whether a case exists or whether any person is named in or associated with a case.
      </p>
      <div className="sg-row-actions">
        <a href={backHref} className="sg-btn sg-btn-outline sg-btn-sm">
          {backLabel}
        </a>
      </div>
    </div>
  );
}

export function SgConflictBanner({ message, onReload }: { message: string | null; onReload: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" aria-live="assertive" className="sg-banner sg-banner-error">
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
        <span>
          <strong>Version Conflict (409):</strong> {message}
        </span>
        <button type="button" className="sg-btn sg-btn-outline sg-btn-sm" onClick={onReload}>
          Reload Latest Case
        </button>
      </div>
    </div>
  );
}

export function SgConfirmDialog({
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
    <div className="sg-modal-backdrop" role="presentation" onClick={() => (!busy ? onCancel() : undefined)}>
      <div
        className="sg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sg-confirm-title"
        aria-describedby="sg-confirm-body"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="sg-confirm-title" className="sg-modal-title">
          {title}
        </h3>
        <p id="sg-confirm-body" className="sg-modal-body">
          {body}
        </p>
        <div className="sg-row-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="sg-btn sg-btn-outline sg-btn-sm" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`sg-btn sg-btn-sm ${danger ? "sg-btn-danger" : "sg-btn-primary"}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Recording…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function BreakGlassReadOnlyBanner() {
  return (
    <div role="status" aria-live="polite" className="sg-banner sg-banner-glass">
      <strong>⏱ Break-Glass Read-Only Session Active:</strong> You are viewing this single case under temporary emergency access (maximum 4 hours). All write actions are disabled, every read is recorded in the immutable safeguarding audit log, and a different safeguarding lead must review this access.
    </div>
  );
}

export function SgErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" aria-live="assertive" className="sg-banner sg-banner-error">
      {message}
    </div>
  );
}

export function SgNoticeBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" aria-live="polite" className="sg-banner sg-banner-success">
      {message}
    </div>
  );
}

export function SgEmptyState({ message }: { message: string }) {
  return <div className="sg-empty">{message}</div>;
}

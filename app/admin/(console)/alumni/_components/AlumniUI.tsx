"use client";

import React from "react";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <section className="alu-hero">
      <div>
        <div className="alu-hero-eyebrow">{eyebrow}</div>
        <h1 className="alu-hero-title">{title}</h1>
        <p className="alu-hero-subtitle">{subtitle}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 alu-no-print">{actions}</div> : null}
    </section>
  );
}

export function MetricCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "gold" | "success" | "warning" | "danger";
}) {
  const toneClass =
    tone === "danger"
      ? "text-[#b91c1c]"
      : tone === "warning"
        ? "text-[#b45309]"
        : tone === "success"
          ? "text-[#0f766e]"
          : tone === "gold"
            ? "text-[#8a6416]"
            : "text-[#10243d]";

  return (
    <div className="alu-kpi-card">
      <div className="alu-kpi-label">{label}</div>
      <div className={`alu-kpi-value ${toneClass}`}>
        {value}
      </div>
      {hint ? <div className="alu-kpi-hint">{hint}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`alu-panel ${className}`.trim()}>
      <div className="alu-panel-header">
        <div>
          <h2 className="alu-heading text-base font-bold text-[#10243D] m-0">{title}</h2>
          {subtitle ? <p className="text-xs text-[#52647C] mt-0.5 mb-0">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2 alu-no-print">{actions}</div> : null}
      </div>
      <div className="alu-panel-body">{children}</div>
    </section>
  );
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = (status ?? "unknown").toLowerCase();
  let cls = "alu-badge-neutral";
  if (
    ["verified", "active", "approved", "published", "open", "going", "completed", "achieved"].includes(s)
  ) {
    cls = "alu-badge-success";
  } else if (
    ["pending", "pending_approval", "draft", "proposed", "requested", "reported", "waitlist", "pledged", "queued", "maybe"].includes(s)
  ) {
    cls = "alu-badge-warning";
  } else if (
    ["rejected", "cancelled", "declined", "reversed", "archived", "merged", "expired", "withdrawn", "closed", "inactive"].includes(s)
  ) {
    cls = "alu-badge-danger";
  } else if (["named", "class_only", "anonymous", "restricted", "unrestricted"].includes(s)) {
    cls = "alu-badge-info";
  }
  return <span className={`alu-badge ${cls}`}>{s.replace(/_/g, " ")}</span>;
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="alu-alert alu-alert-danger" role="alert">
      <div>
        <strong>Action blocked:</strong> {message}
      </div>
      {onDismiss ? (
        <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function SuccessBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="alu-alert alu-alert-success" role="status">
      <div>{message}</div>
      {onDismiss ? (
        <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function BoundaryDisclosure({
  title,
  text,
}: {
  title: string;
  text: string;
}) {
  return (
    <div className="alu-alert alu-alert-warning">
      <div>
        <strong>{title}:</strong> {text}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center py-8 px-4 border border-dashed border-[#10243D]/20 rounded-xl bg-white/60">
      <div className="alu-heading text-sm font-bold text-[#10243D]">{title}</div>
      <p className="text-xs text-[#52647C] mt-1 max-w-md mx-auto">{description}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading alumni records..." }: { label?: string }) {
  return (
    <div className="py-10 text-center text-sm text-[#52647C]" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function ModalShell({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="alu-modal-backdrop alu-no-print" role="dialog" aria-modal="true" aria-label={title}>
      <div className="alu-modal">
        <div className="alu-panel-header">
          <h3 className="alu-heading text-base font-bold text-[#10243D] m-0">{title}</h3>
          <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="alu-panel-body">{children}</div>
      </div>
    </div>
  );
}

"use client";

import React from "react";
import type { CafeteriaFacility } from "../_lib/api";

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
    <section className="caf-hero">
      <div>
        <div className="caf-hero-eyebrow">{eyebrow}</div>
        <h1 className="caf-hero-title">{title}</h1>
        <p className="caf-hero-subtitle">{subtitle}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 caf-no-print">{actions}</div> : null}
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
  const toneColor =
    tone === "danger"
      ? "#b91c1c"
      : tone === "warning"
        ? "#b45309"
        : tone === "success"
          ? "#0f766e"
          : tone === "gold"
            ? "#8a6416"
            : "#10243d";

  return (
    <div className="caf-kpi-card">
      <div className="caf-kpi-label">{label}</div>
      <div className="caf-kpi-value" style={{ color: toneColor }}>
        {value}
      </div>
      {hint ? <div className="caf-kpi-hint">{hint}</div> : null}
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
    <section className={`caf-panel ${className}`.trim()}>
      <div className="caf-panel-header">
        <div>
          <h2 className="caf-heading text-base font-bold text-[#10243D] m-0">{title}</h2>
          {subtitle ? <p className="text-xs text-[#52647C] mt-0.5 mb-0">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2 caf-no-print">{actions}</div> : null}
      </div>
      <div className="caf-panel-body">{children}</div>
    </section>
  );
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = (status ?? "unknown").toLowerCase();
  let cls = "caf-badge-neutral";
  if (
    [
      "active",
      "paid",
      "completed",
      "approved",
      "available",
      "ready",
      "serving",
      "closed",
      "settled",
      "issued",
      "eligible",
    ].includes(s)
  ) {
    cls = "caf-badge-success";
  } else if (
    ["open", "in_preparation", "planned", "requested", "draft", "confirmed", "pending", "not_posted"].includes(s)
  ) {
    cls = "caf-badge-warning";
  } else if (
    ["suspended", "cancelled", "voided", "rejected", "sold_out", "expired", "retired", "disabled", "away"].includes(s)
  ) {
    cls = "caf-badge-danger";
  } else if (["entitlement", "exception", "cash", "upi_manual", "student_charge"].includes(s)) {
    cls = "caf-badge-info";
  }
  return <span className={`caf-badge ${cls}`}>{s.replace(/_/g, " ")}</span>;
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
    <div className="caf-alert caf-alert-danger" role="alert">
      <div>
        <strong>Action blocked:</strong> {message}
      </div>
      {onDismiss ? (
        <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={onDismiss}>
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
    <div className="caf-alert caf-alert-success" role="status">
      <div>{message}</div>
      {onDismiss ? (
        <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={onDismiss}>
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
    <div className="caf-alert caf-alert-warning">
      <div>
        <strong>{title}:</strong> {text}
      </div>
    </div>
  );
}

export function AllergenNoticeBanner({ notice }: { notice?: string | null }) {
  const text =
    notice ||
    "Allergen tags are unverified kitchen declarations. DronaIQ Cafeteria does not read M22 medical or dietary records; verify severe allergies directly with parents/guardians and kitchen staff.";
  return (
    <div className="caf-alert caf-alert-info">
      <div>
        <strong>Allergen Notice:</strong> {text}
      </div>
    </div>
  );
}

export function CapabilityNotice({ required }: { required: string }) {
  return (
    <div className="caf-alert caf-alert-info">
      <div>
        <strong>Read-only for your role:</strong> This action requires <code>{required}</code> capability at the
        selected facility.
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
      <div className="caf-heading text-sm font-bold text-[#10243D]">{title}</div>
      <p className="text-xs text-[#52647C] mt-1 max-w-md mx-auto">{description}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading cafeteria data..." }: { label?: string }) {
  return (
    <div className="py-10 text-center text-sm text-[#52647C]" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function FacilitySelector({
  facilities,
  selectedId,
  onChange,
  includeAll = false,
}: {
  facilities: readonly CafeteriaFacility[];
  selectedId: string;
  onChange: (id: string) => void;
  includeAll?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="caf-facility-select" className="text-xs font-semibold text-white/90 whitespace-nowrap">
        Facility
      </label>
      <select
        id="caf-facility-select"
        className="caf-select"
        style={{ minWidth: "220px", maxWidth: "300px" }}
        value={selectedId}
        onChange={(e) => onChange(e.target.value)}
      >
        {includeAll ? <option value="">All Accessible Facilities</option> : null}
        {facilities.length === 0 ? <option value="">No facilities found</option> : null}
        {facilities.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name} ({f.code}) — {f.kind}
          </option>
        ))}
      </select>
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
    <div className="caf-modal-backdrop caf-no-print" role="dialog" aria-modal="true" aria-label={title}>
      <div className="caf-modal">
        <div className="caf-panel-header">
          <h3 className="caf-heading text-base font-bold text-[#10243D] m-0">{title}</h3>
          <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="caf-panel-body">{children}</div>
      </div>
    </div>
  );
}

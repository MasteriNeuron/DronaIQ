"use client";

import type { ReactNode } from "react";
import { computeBudgetVariancePct, formatInrFromPaise } from "../_lib/api";

export function FinCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`fin-glass ${className}`}>{children}</section>;
}

export function KpiTile({
  label,
  value,
  hint,
  tone = "navy",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "navy" | "gold" | "emerald" | "rose" | "amber";
}) {
  const accent =
    tone === "gold"
      ? "text-[#9c7216]"
      : tone === "emerald"
        ? "text-emerald-700"
        : tone === "rose"
          ? "text-rose-700"
          : tone === "amber"
            ? "text-amber-700"
            : "text-[#0f1e3c]";

  return (
    <div className="fin-glass fin-kpi-card">
      <span className="fin-kpi-label">{label}</span>
      <span className={`fin-kpi-value ${accent}`}>{value}</span>
      {hint ? <span className="fin-kpi-hint">{hint}</span> : null}
    </div>
  );
}

export function StatusBadge({
  tone = "navy",
  children,
}: {
  tone?: "navy" | "gold" | "emerald" | "rose" | "amber" | "sky" | "slate";
  children: ReactNode;
}) {
  return <span className={`fin-badge fin-badge-${tone}`}>{children}</span>;
}

export function InlineBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: "error" | "success" | "info" | "warning";
  message: string;
  onDismiss?: () => void;
}) {
  const palette =
    tone === "error"
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
        : tone === "warning"
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-slate-200 bg-slate-50 text-slate-800";

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${palette}`}
    >
      <span>{message}</span>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-semibold underline underline-offset-2 opacity-80 hover:opacity-100"
        >
          Dismiss
        </button>
      ) : null}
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
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
      <h3 className="text-base font-semibold text-[#0f1e3c]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ModalDialog({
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
    <div className="fin-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="fin-modal">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-[#0f1e3c]">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function VarianceBar({
  label,
  budgetPaise,
  actualPaise,
}: {
  label: string;
  budgetPaise: number;
  actualPaise: number;
}) {
  const v = computeBudgetVariancePct(budgetPaise, actualPaise);
  const pctWidth = Math.min(v.utilizationPct ?? 0, 100);
  const barColor =
    v.status === "over_budget"
      ? "bg-rose-600"
      : v.status === "watch"
        ? "bg-amber-500"
        : "bg-emerald-600";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-[#0f1e3c]">{label}</span>
        <span className="font-mono text-slate-700">
          {formatInrFromPaise(actualPaise)} / {formatInrFromPaise(budgetPaise)} (
          {v.utilizationPct != null ? `${v.utilizationPct}%` : "—"})
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pctWidth}%` }}
        />
      </div>
    </div>
  );
}

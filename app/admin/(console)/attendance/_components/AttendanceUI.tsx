"use client";

import type { ReactNode } from "react";

export function AttendanceCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`att-glass ${className}`}>{children}</section>;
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
    <div className="att-glass att-kpi-card">
      <span className="att-kpi-label">{label}</span>
      <span className={`att-kpi-value ${accent}`}>{value}</span>
      {hint ? <span className="att-kpi-hint">{hint}</span> : null}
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
  return <span className={`att-badge att-badge-${tone}`}>{children}</span>;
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

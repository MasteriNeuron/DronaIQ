"use client";

import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export const m5Input =
  "w-full rounded-xl border border-slate-200/90 bg-white/95 px-3.5 py-2 text-sm text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:border-[#0B1B3B] focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30";

export const m5BtnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1B3B] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#162A52] disabled:cursor-not-allowed disabled:opacity-50";

export const m5BtnGold =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#C89B3C] px-4 py-2 text-sm font-semibold text-[#0B1B3B] shadow-sm transition hover:bg-[#b88c2f] disabled:cursor-not-allowed disabled:opacity-50";

export const m5BtnGhost =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-[#0B1B3B] disabled:cursor-not-allowed disabled:opacity-50";

export const m5BtnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50";

export type AcadTone = "ok" | "warn" | "bad" | "neutral" | "gold" | "navy";

const PILL_STYLES: Record<AcadTone, string> = {
  ok: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80",
  warn: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80",
  bad: "bg-rose-50 text-rose-800 ring-1 ring-rose-200/80",
  neutral: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80",
  gold: "bg-[#F6EBD1] text-[#6E4F0E] ring-1 ring-[#C89B3C]/40",
  navy: "bg-[#0B1B3B]/10 text-[#0B1B3B] ring-1 ring-[#0B1B3B]/20",
};

export function AcadPill({ tone = "neutral", children }: { tone?: AcadTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL_STYLES[tone]}`}>
      {children}
    </span>
  );
}

export function AcadHero({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <section className="m5-hero rounded-2xl p-6 text-white sm:p-7">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-[#E8C97A] uppercase">{eyebrow}</p>
          <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-200/90">{subtitle}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </section>
  );
}

export function AcadKpi({
  label,
  value,
  hint,
  icon,
  tone = "navy",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: AcadTone;
}) {
  return (
    <div className="m5-kpi-card rounded-2xl p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
        {icon ? (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${PILL_STYLES[tone]}`}>
            {icon}
          </span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-2xl font-semibold text-[#0B1B3B] sm:text-3xl">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function AcadCard({
  title,
  subtitle,
  actions,
  children,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="m5-glass-card rounded-2xl p-5 sm:p-6">
      {title || subtitle || actions ? (
        <div className="mb-4 flex flex-col gap-3 border-b border-slate-200/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title ? <h2 className="font-display text-lg font-semibold text-[#0B1B3B]">{title}</h2> : null}
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function AcadAlert({
  tone,
  text,
  onDismiss,
}: {
  tone: "ok" | "bad" | "info";
  text: string;
  onDismiss?: () => void;
}) {
  const styles =
    tone === "ok"
      ? "border-emerald-200 bg-emerald-50/95 text-emerald-900"
      : tone === "bad"
        ? "border-rose-200 bg-rose-50/95 text-rose-900"
        : "border-sky-200 bg-sky-50/95 text-sky-900";
  const Icon = tone === "ok" ? CheckCircle2 : tone === "bad" ? AlertCircle : Info;
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${styles}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{text}</span>
      </div>
      {onDismiss ? (
        <button type="button" onClick={onDismiss} className="rounded-md p-1 opacity-70 hover:opacity-100" aria-label="Dismiss">
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

export function AcadField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold text-slate-700">{label}</span>
      {children}
      {hint ? <span className="block text-[11px] text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function AcadTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white/80">
      <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
        <thead className="bg-slate-50/90 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-3 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/60">{children}</tbody>
      </table>
    </div>
  );
}

export function AcadTd({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`px-4 py-3 align-top text-slate-700 ${className}`}>{children}</td>;
}

export function AcadEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/80 bg-slate-50/60 px-6 py-10 text-center">
      {icon ? <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0B1B3B]/5 text-[#0B1B3B]">{icon}</div> : null}
      <p className="text-sm font-semibold text-[#0B1B3B]">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function AcadSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="h-11 animate-pulse rounded-xl bg-slate-200/70" />
      ))}
    </div>
  );
}

export function AcadModal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="m5-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-200/80 pb-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-[#0B1B3B]">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

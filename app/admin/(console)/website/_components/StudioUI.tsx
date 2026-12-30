"use client";

import { useEffect, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

/* ── Consistent Button & Input Classes (module-local) ── */

export const m1Input =
  "w-full rounded-xl border border-slate-200/90 bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] placeholder:text-slate-400 transition-all focus:border-adm-navy focus:bg-white focus:outline-none focus:ring-2 focus:ring-adm-navy/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";

export const m1BtnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-adm-navy px-4 py-2.5 text-sm font-medium text-white shadow-[0_1px_2px_rgba(10,33,66,0.22)] transition-all hover:bg-adm-navy-2 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-gold disabled:cursor-not-allowed disabled:opacity-55";

export const m1BtnGold =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#DFAA37] to-[#C89322] px-4 py-2 text-sm font-semibold text-adm-navy shadow-[0_1px_2px_rgba(200,147,34,0.28)] transition-all hover:brightness-[1.03] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55";

export const m1BtnGhost =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-2 text-sm font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:border-slate-300 hover:bg-slate-50 hover:text-adm-navy active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50";

export const m1BtnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-700 transition-all hover:border-rose-300 hover:bg-rose-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50";

export const m1BtnDangerSolid =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-rose-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50";

/* ── Studio Hero Header ── */

export function StudioHero({
  eyebrow = "Website Studio",
  title,
  subtitle,
  icon,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="m1-hero mb-6 rounded-2xl px-5 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-adm-navy text-adm-gold shadow-sm">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-700/90">
              {eyebrow}
            </div>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-adm-navy sm:text-[1.75rem]">
              {title}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{subtitle}</p>
          </div>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </header>
  );
}

/* ── Studio Card ── */

export function StudioCard({
  title,
  subtitle,
  icon,
  action,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`m1-card rounded-2xl p-5 sm:p-6 ${className}`}>
      {title || action ? (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-start gap-2.5">
            {icon ? (
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/90 text-adm-navy">
                {icon}
              </span>
            ) : null}
            <div>
              {title ? (
                <h2 className="font-sans text-[15px] font-semibold tracking-tight text-adm-navy">
                  {title}
                </h2>
              ) : null}
              {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
            </div>
          </div>
          {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

/* ── KPI Stat Card ── */

const STAT_TONE = {
  default: { icon: "bg-slate-100 text-adm-navy", val: "text-adm-navy" },
  ok: { icon: "bg-emerald-50 text-emerald-700", val: "text-emerald-700" },
  warn: { icon: "bg-amber-50 text-amber-700", val: "text-amber-700" },
  bad: { icon: "bg-rose-50 text-rose-700", val: "text-rose-700" },
  gold: { icon: "bg-amber-50 text-amber-800", val: "text-adm-navy" },
} as const;

export function StudioStat({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: keyof typeof STAT_TONE;
}) {
  const t = STAT_TONE[tone];
  return (
    <div className="m1-kpi rounded-2xl p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            {label}
          </div>
          <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${t.val}`}>
            {value}
          </div>
        </div>
        {icon ? (
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${t.icon}`}>
            {icon}
          </div>
        ) : null}
      </div>
      {hint ? <div className="mt-2 truncate text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

/* ── Status Pill ── */

const PILL_STYLES = {
  neutral: { wrap: "border-slate-200/90 bg-slate-50 text-slate-700", dot: "bg-slate-400" },
  ok: { wrap: "border-emerald-200/90 bg-emerald-50/90 text-emerald-800", dot: "bg-emerald-500" },
  warn: { wrap: "border-amber-200/90 bg-amber-50/90 text-amber-900", dot: "bg-amber-500" },
  bad: { wrap: "border-rose-200/90 bg-rose-50/90 text-rose-800", dot: "bg-rose-500" },
  gold: { wrap: "border-amber-300/80 bg-amber-50 text-amber-950", dot: "bg-adm-gold" },
  navy: { wrap: "border-adm-navy/20 bg-adm-navy text-white", dot: "bg-adm-gold" },
} as const;

export type PillTone = keyof typeof PILL_STYLES;

export function StatusPill({
  children,
  tone = "neutral",
  dot = true,
}: {
  children: ReactNode;
  tone?: PillTone;
  dot?: boolean;
}) {
  const s = PILL_STYLES[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${s.wrap}`}>
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden /> : null}
      {children}
    </span>
  );
}

/* ── Segmented Tabs ── */

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: Array<{ id: T; label: string; icon?: ReactNode; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="m1-segmented m1-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl p-1"
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
              active
                ? "bg-white text-adm-navy shadow-[0_1px_3px_rgba(10,33,66,0.12)]"
                : "text-slate-600 hover:text-adm-navy"
            }`}
          >
            {item.icon ? <span className={active ? "text-adm-navy" : "text-slate-400"}>{item.icon}</span> : null}
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  active ? "bg-adm-navy/10 text-adm-navy" : "bg-slate-200/80 text-slate-600"
                }`}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ── Responsive Table ── */

export function StudioTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="m1-scrollbar -mx-5 overflow-x-auto border-y border-slate-100 sm:mx-0 sm:rounded-xl sm:border">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-slate-50/90 text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-500">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white/70">{children}</tbody>
      </table>
    </div>
  );
}

export function StudioTd({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`px-4 py-3.5 align-top ${className}`}>{children}</td>;
}

/* ── Empty State ── */

export function StudioEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200/90 bg-slate-50/60 px-6 py-10 text-center">
      {icon ? (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200/70">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-semibold text-adm-navy">{title}</p>
      {description ? <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ── Inline Alert Banner ── */

const ALERT_STYLES = {
  info: { wrap: "border-sky-200/80 bg-sky-50/85 text-sky-950", Icon: Info, iconCls: "text-sky-600" },
  success: { wrap: "border-emerald-200/80 bg-emerald-50/85 text-emerald-950", Icon: CheckCircle2, iconCls: "text-emerald-600" },
  warn: { wrap: "border-amber-200/90 bg-amber-50/90 text-amber-950", Icon: AlertCircle, iconCls: "text-amber-600" },
  error: { wrap: "border-rose-200/90 bg-rose-50/90 text-rose-900", Icon: AlertCircle, iconCls: "text-rose-600" },
} as const;

export function StudioAlert({
  tone = "info",
  children,
  onDismiss,
}: {
  tone?: keyof typeof ALERT_STYLES;
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const s = ALERT_STYLES[tone];
  const Icon = s.Icon;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${s.wrap}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.iconCls}`} aria-hidden />
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="rounded-lg p-1 opacity-65 transition-opacity hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/* ── Field Label Wrapper ── */

export function StudioField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-700">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

/* ── Slide-Over Drawer ── */

export function StudioDrawer({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="m1-overlay fixed inset-0 z-50 flex items-stretch justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="m1-panel m1-scrollbar flex h-full w-full max-w-xl flex-col overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white/95 px-6 py-4 backdrop-blur">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold text-adm-navy">{title}</h3>
            {subtitle ? <div className="mt-0.5 text-xs text-slate-500">{subtitle}</div> : null}
          </div>
          <button type="button" onClick={onClose} className={m1BtnGhost} aria-label="Close panel">
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
        <div className="flex-1 space-y-5 p-6">{children}</div>
      </div>
    </div>
  );
}

/* ── Modal Dialog ── */

export function StudioModal({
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="m1-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="m1-panel w-full max-w-md rounded-2xl p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-adm-navy">{title}</h3>
            {subtitle ? <p className="mt-1 text-xs leading-relaxed text-slate-500">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/* ── Skeleton Loader ── */

export function StudioSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100/90" />
      ))}
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import type { ApaarStatus, CertificateType, StudentStatus } from "../_lib/api";

export type BadgeTone = "navy" | "gold" | "emerald" | "amber" | "rose" | "sky" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  navy: "bg-[#0A2142]/10 text-[#0A2142] border-[#0A2142]/20",
  gold: "bg-amber-100/90 text-amber-900 border-amber-300/70",
  emerald: "bg-emerald-50 text-emerald-800 border-emerald-200/80",
  amber: "bg-amber-50 text-amber-800 border-amber-200/80",
  rose: "bg-rose-50 text-rose-800 border-rose-200/80",
  sky: "bg-sky-50 text-sky-800 border-sky-200/80",
  slate: "bg-slate-100 text-slate-700 border-slate-200/90",
};

export function StatusPill({ label, tone = "slate" }: { label: string; tone?: BadgeTone }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${TONE_CLASSES[tone]}`}>
      {label}
    </span>
  );
}

export function StudentStatusPill({ status }: { status: StudentStatus | string }) {
  const map: Record<string, { label: string; tone: BadgeTone }> = {
    active: { label: "Active", tone: "emerald" },
    alumni: { label: "Alumni", tone: "navy" },
    graduated: { label: "Graduated", tone: "sky" },
    transferred: { label: "Transferred", tone: "amber" },
    withdrawn: { label: "Withdrawn", tone: "rose" },
    left: { label: "Left", tone: "slate" },
  };
  const cfg = map[status] ?? { label: status.replace(/_/g, " "), tone: "slate" };
  return <StatusPill label={cfg.label} tone={cfg.tone} />;
}

export function ApaarBadge({ status }: { status: ApaarStatus | string }) {
  const map: Record<string, { label: string; tone: BadgeTone }> = {
    verified: { label: "APAAR Verified", tone: "emerald" },
    generated: { label: "APAAR Generated", tone: "sky" },
    consented: { label: "Consented", tone: "gold" },
    not_attempted: { label: "Not Started", tone: "slate" },
    refused: { label: "Opted Out", tone: "amber" },
  };
  const cfg = map[status] ?? { label: status.replace(/_/g, " "), tone: "slate" };
  return <StatusPill label={cfg.label} tone={cfg.tone} />;
}

export function CertificateTypePill({ type }: { type: CertificateType | string }) {
  const labels: Record<string, string> = {
    tc: "Transfer Certificate",
    bonafide: "Bonafide",
    character: "Character",
    study: "Study Certificate",
    achievement: "Achievement",
    migration: "Migration",
  };
  return <StatusPill label={labels[type] ?? type.toUpperCase()} tone={type === "tc" ? "navy" : "gold"} />;
}

const KPI_ACCENT_CLASS: Record<string, string> = {
  "#0A2142": "m3-kpi-accent-navy",
  "#D49B27": "m3-kpi-accent-gold",
  "#0284C7": "m3-kpi-accent-sky",
  "#059669": "m3-kpi-accent-emerald",
};

export function KpiTile({
  label,
  value,
  hint,
  accent = "#0A2142",
}: {
  label: string;
  value: string | number;
  hint?: string;
  accent?: string;
}) {
  const accentClass = KPI_ACCENT_CLASS[accent.toUpperCase()] ?? "m3-kpi-accent-navy";
  return (
    <div className="m3-kpi">
      <span className={`m3-kpi-accent ${accentClass}`} aria-hidden />
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#0A2142]">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function GlassPanel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`m3-glass p-5 ${className}`}>
      {title || subtitle || action ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <h2 className="font-display text-base font-bold text-[#0A2142]">{title}</h2> : null}
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function FeedbackBanner({ tone, text, onClose }: { tone: "ok" | "error" | "info"; text: string; onClose?: () => void }) {
  const cls =
    tone === "ok"
      ? "border-emerald-200 bg-emerald-50/90 text-emerald-900"
      : tone === "error"
        ? "border-rose-200 bg-rose-50/95 text-rose-900"
        : "border-sky-200 bg-sky-50/90 text-sky-900";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      <span>{text}</span>
      {onClose ? (
        <button type="button" onClick={onClose} className="text-xs font-semibold underline opacity-80 hover:opacity-100">
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function RoleScopeNotice({ isTeacherScoped, isReadOnly, role }: { isTeacherScoped: boolean; isReadOnly: boolean; role: string }) {
  if (!isTeacherScoped && !isReadOnly) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-950">
      <div className="flex items-center gap-2">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-200/80 font-bold text-amber-900">i</span>
        <span>
          {isTeacherScoped
            ? "Teacher Scope Active: You are viewing students from your assigned class sections in read-only mode. Student profile edits, promotions, and certificates require office or principal access."
            : `Read-Only Access (${role.replace(/_/g, " ")}): You can browse student records, academic history, and audit trails, while admission, lifecycle, and allocation changes are restricted to Principal and Admin Staff.`}
        </span>
      </div>
    </div>
  );
}

export function EmptyBox({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300/90 bg-white/60 px-6 py-10 text-center">
      <p className="font-display text-sm font-bold text-[#0A2142]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-700">
      <span>
        {label}
        {required ? <span className="ml-0.5 text-rose-600">*</span> : null}
      </span>
      <span className="mt-1 block">{children}</span>
      {hint ? <span className="mt-1 block text-[11px] font-normal text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function ModalShell({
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
    <div className="m3-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="m3-modal-panel">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-6 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0A2142]">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="m3-btn m3-btn-ghost px-2.5 py-1 text-xs" aria-label="Close modal">
            ✕
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

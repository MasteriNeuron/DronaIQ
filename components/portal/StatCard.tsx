import type { ReactNode } from "react";
import { StatusBadge, type StatusBadgeVariant } from "./StatusBadge";

export type StatCardAccent = "teal" | "navy" | "amber" | "green" | "red";

const ACCENT_TOP_BORDER: Record<StatCardAccent, string> = {
  teal: "border-t-[#167C80]",
  navy: "border-t-[#14283F]",
  amber: "border-t-[#D89A36]",
  green: "border-t-[#15803D]",
  red: "border-t-[#DC2626]",
};

const ICON_TONE: Record<StatCardAccent, string> = {
  teal: "bg-[#167C80]/10 text-[#167C80]",
  navy: "bg-[#14283F]/10 text-[#14283F]",
  amber: "bg-[#D89A36]/15 text-[#92600A]",
  green: "bg-[#15803D]/10 text-[#15803D]",
  red: "bg-[#DC2626]/10 text-[#DC2626]",
};

export interface StatCardProps {
  label: string;
  value: string | null | undefined;
  valueTitle?: string;
  subtitle?: ReactNode;
  status?: {
    label: string;
    variant: StatusBadgeVariant;
  };
  trendLabel?: string;
  icon?: ReactNode;
  accent?: StatCardAccent;
  loading?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  valueTitle,
  subtitle,
  status,
  trendLabel,
  icon,
  accent = "teal",
  loading = false,
  className = "",
}: StatCardProps) {
  if (loading) {
    return (
      <div
        className={`rounded-xl border border-[#E2E8F0] border-t-2 ${ACCENT_TOP_BORDER[accent]} bg-white p-5 shadow-xs ${className}`}
        aria-busy="true"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
          <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
        </div>
        <div className="mt-4 h-8 w-24 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-3.5 w-36 animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  const displayValue = value && value.trim().length > 0 ? value : "—";

  return (
    <article
      className={`flex flex-col justify-between rounded-xl border border-[#E2E8F0] border-t-2 ${ACCENT_TOP_BORDER[accent]} bg-white p-5 shadow-xs ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-[#64748B]">{label}</p>
        </div>
        {icon ? (
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${ICON_TONE[accent]}`}
            aria-hidden="true"
          >
            {icon}
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
        <span
          className="font-sans text-2xl font-semibold tracking-tight text-[#14283F] tabular-nums sm:text-[1.75rem]"
          title={valueTitle}
        >
          {displayValue}
        </span>
        {status ? (
          <StatusBadge variant={status.variant}>{status.label}</StatusBadge>
        ) : null}
      </div>

      {subtitle || trendLabel ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-[#64748B]">
          <div className="min-w-0 leading-relaxed">{subtitle}</div>
          {trendLabel ? (
            <span className="shrink-0 font-medium text-[#167C80]">{trendLabel}</span>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

import type { ReactNode } from "react";

export type StatusBadgeVariant = "success" | "warning" | "danger" | "neutral" | "info";

const VARIANT_CLASSES: Record<StatusBadgeVariant, string> = {
  success: "border-emerald-200 bg-emerald-50 text-[#15803D]",
  warning: "border-amber-200 bg-amber-50 text-[#92600A]",
  danger: "border-red-200 bg-red-50 text-[#DC2626]",
  neutral: "border-[#E2E8F0] bg-slate-50 text-[#475569]",
  info: "border-teal-200 bg-teal-50 text-[#167C80]",
};

const DOT_CLASSES: Record<StatusBadgeVariant, string> = {
  success: "bg-[#15803D]",
  warning: "bg-[#D89A36]",
  danger: "bg-[#DC2626]",
  neutral: "bg-[#64748B]",
  info: "bg-[#167C80]",
};

export interface StatusBadgeProps {
  variant?: StatusBadgeVariant;
  children: ReactNode;
  showDot?: boolean;
  className?: string;
}

export function StatusBadge({
  variant = "neutral",
  children,
  showDot = true,
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium leading-5 ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {showDot ? (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[variant]}`}
          aria-hidden="true"
        />
      ) : null}
      <span>{children}</span>
    </span>
  );
}

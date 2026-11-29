import type { ReactNode } from "react";

export interface DocumentTitleProps {
  title: string;
  subtitle?: string | null;
  badge?: ReactNode;
  accent?: "royal" | "navy" | "pastel";
  compact?: boolean;
  className?: string;
}

const ACCENT_SURFACE: Record<"royal" | "navy" | "pastel", string> = {
  royal: "border-[#DDF0F7] bg-[#EAF4FC]/80",
  navy: "border-[#CBD5E1] bg-white",
  pastel: "border-[#DDF0F7] bg-gradient-to-r from-[#EAF4FC]/80 via-white to-[#F4EFFB]/60",
};

/**
 * Clean institutional document banner separating letterhead from content panels.
 */
export function DocumentTitle({
  title,
  subtitle,
  badge,
  accent = "royal",
  compact = false,
  className = "",
}: DocumentTitleProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 ${
        compact ? "py-2.5" : "py-3"
      } ${ACCENT_SURFACE[accent]} ${className}`}
    >
      <div className="min-w-0">
        <h2
          className={`font-sans font-bold tracking-wide text-[#14283F] ${
            compact ? "text-sm" : "text-base"
          }`}
        >
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-0.5 text-xs text-[#64748B]">{subtitle}</p>
        ) : null}
      </div>
      {badge ? <div className="flex shrink-0 items-center gap-2">{badge}</div> : null}
    </div>
  );
}

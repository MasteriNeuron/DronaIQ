import { formatInrFromPaise } from "@/lib/portal/format";
import styles from "./PrintDocumentShell.module.css";
import { inrPaiseToWords } from "./formatWords";

export interface AmountSummaryProps {
  label: string;
  amountPaise: number;
  tone?: "blue" | "mint";
  caption?: string | null;
  compact?: boolean;
  className?: string;
}

/**
 * Exact integer-paise financial summary box showing both INR figures and Indian English words.
 */
export function AmountSummary({
  label,
  amountPaise,
  tone = "blue",
  caption,
  compact = false,
  className = "",
}: AmountSummaryProps) {
  const safePaise = Number.isSafeInteger(amountPaise) ? amountPaise : null;
  const formattedFigures = safePaise !== null ? formatInrFromPaise(safePaise) : "Invalid Amount";
  const formattedWords = inrPaiseToWords(amountPaise);

  const surfaceCls =
    tone === "mint"
      ? "border-[#15803D]/35 bg-[#DDF1E8]/55"
      : "border-[#1648C7]/35 bg-[#EAF4FC]/70";

  return (
    <section
      aria-label={label}
      className={`${styles.avoidBreak} rounded-xl border ${surfaceCls} ${
        compact ? "p-3" : "p-4"
      } ${className}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#14283F] uppercase">
            {label}
          </p>
          {caption ? <p className="mt-0.5 text-[11px] text-[#64748B]">{caption}</p> : null}
        </div>
        <p className="font-sans text-xl font-bold tracking-tight text-[#14283F] tabular-nums sm:text-2xl">
          {formattedFigures}
        </p>
      </div>

      <p className="mt-2 border-t border-[#CBD5E1]/70 pt-2 text-xs font-medium text-[#111827]">
        In words: <span className="font-semibold text-[#14283F]">{formattedWords}</span>
      </p>
    </section>
  );
}

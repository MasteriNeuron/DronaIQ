import type { MetaFieldItem } from "./types";

export interface DocumentMetaGridProps {
  title?: string;
  items: readonly MetaFieldItem[];
  columns?: 2 | 3 | 4;
  variant?: "pale-blue" | "plain";
  compact?: boolean;
  className?: string;
}

const GRID_COLS: Record<2 | 3 | 4, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
};

const VALUE_TONE: Record<NonNullable<MetaFieldItem["tone"]>, string> = {
  default: "text-[#111827]",
  blue: "text-[#1648C7]",
  mint: "text-[#15803D]",
  yellow: "text-[#92600A]",
  coral: "text-[#9A3412]",
};

/**
 * Structured information grid filtering out empty items and preserving tabular alignment.
 */
export function DocumentMetaGrid({
  title,
  items,
  columns = 3,
  variant = "pale-blue",
  compact = false,
  className = "",
}: DocumentMetaGridProps) {
  const populated = items.filter(
    (item) => item.value !== null && item.value !== undefined && String(item.value).trim() !== "",
  );

  if (populated.length === 0) return null;

  return (
    <section
      className={`rounded-xl border border-[#CBD5E1] ${
        variant === "pale-blue" ? "bg-[#EAF4FC]/45" : "bg-white"
      } ${compact ? "p-3" : "p-4"} ${className}`}
    >
      {title ? (
        <h3 className="mb-2.5 text-[11px] font-bold tracking-wider text-[#1648C7] uppercase">
          {title}
        </h3>
      ) : null}

      <dl className={`grid gap-x-4 ${compact ? "gap-y-2" : "gap-y-2.5"} ${GRID_COLS[columns]}`}>
        {populated.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[11px] font-medium text-[#64748B]">{item.label}</dt>
            <dd
              className={`mt-0.5 truncate text-xs font-semibold tabular-nums ${
                item.mono ? "font-mono" : "font-sans"
              } ${VALUE_TONE[item.tone ?? "default"]}`}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

import { AlertTriangle, CheckCircle2, Database, Info, ShieldAlert } from "lucide-react";
import { formatIstDateTime } from "@/lib/portal/format";
import type {
  CoverageStatus,
  OpsDomain,
  OpsSummaryResponse,
  ScoredDomain,
} from "./types";

export interface OpsDomainGridProps {
  summary: OpsSummaryResponse;
  selectedDomain?: OpsDomain | "all";
  onSelectDomain?: (domain: OpsDomain | "all") => void;
}

const ORDERED_DOMAINS: readonly OpsDomain[] = [
  "staffing",
  "gate",
  "welfare",
  "inventory",
  "library",
  "assets",
  "data_quality",
];

const DOMAIN_META: Record<
  OpsDomain,
  { label: string; subtitle: string; weightLabel?: string }
> = {
  staffing: {
    label: "Staffing & Substitutes",
    subtitle: "Leave clusters & uncovered periods",
    weightLabel: "25% weight",
  },
  gate: {
    label: "Gate & Student Pickups",
    subtitle: "After-hours visitors & exit passes",
    weightLabel: "20% weight",
  },
  welfare: {
    label: "Student Welfare",
    subtitle: "Aggregate infirmary cohort signals",
    weightLabel: "15% weight",
  },
  inventory: {
    label: "Store Inventory",
    subtitle: "Reorder thresholds & usage spikes",
    weightLabel: "15% weight",
  },
  library: {
    label: "Library Loans",
    subtitle: "Overdue circulation & grace windows",
    weightLabel: "10% weight",
  },
  assets: {
    label: "Fixed Assets",
    subtitle: "Maintenance, AMC expiry & custody",
    weightLabel: "15% weight",
  },
  data_quality: {
    label: "Data Freshness & Coverage",
    subtitle: "Evaluates data readiness across areas",
  },
};

const COVERAGE_BADGE: Record<
  CoverageStatus,
  { label: string; className: string }
> = {
  assessed_clear: {
    label: "Assessed · 0 alerts",
    className: "border-[#16A085]/45 bg-[#DDF3E9] text-[#0F766E]",
  },
  assessed_with_alerts: {
    label: "Assessed · Review alerts",
    className: "border-[#E6A23C]/50 bg-[#FFF2DA] text-[#9A5B04]",
  },
  stale: {
    label: "Stale — Not Assessed",
    className: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
  no_data: {
    label: "No Data — Not Assessed",
    className: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
  failed: {
    label: "Feed Error — Not Assessed",
    className: "border-[#E56E70]/50 bg-[#FCE9E5] text-[#B91C1C]",
  },
};

function renderCoverageIcon(status: CoverageStatus) {
  if (status === "assessed_clear") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "assessed_with_alerts") {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "failed") {
    return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function OpsDomainGrid({
  summary,
  selectedDomain = "all",
  onSelectDomain,
}: OpsDomainGridProps) {
  const snapshot = summary.snapshot;

  return (
    <section aria-labelledby="ops-domains-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">
            Operational Areas
          </p>
          <h2
            id="ops-domains-heading"
            className="mt-1 text-xl font-bold tracking-tight text-[#202B45]"
          >
            Domain Readiness &amp; Coverage
          </h2>
        </div>
        {selectedDomain !== "all" && onSelectDomain ? (
          <button
            type="button"
            onClick={() => onSelectDomain("all")}
            className="rounded-full border border-[#E4E8F1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#4958C8] transition hover:bg-[#F3F5FB]"
          >
            Clear domain filter ({DOMAIN_META[selectedDomain].label})
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {ORDERED_DOMAINS.map((domain) => {
          const meta = DOMAIN_META[domain];
          const openCount = summary.open_alerts.by_domain[domain] ?? 0;
          const isSelected = selectedDomain === domain;

          if (domain === "data_quality") {
            return (
              <button
                key={domain}
                type="button"
                onClick={() =>
                  onSelectDomain?.(isSelected ? "all" : "data_quality")
                }
                aria-pressed={isSelected}
                className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8] ${
                  isSelected
                    ? "border-[#5867D9] bg-white ring-2 ring-[#5867D9]/25"
                    : "border-[#E4E8F1] bg-white hover:border-[#5867D9]/45"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF2F6] text-[#293B69]">
                      <Database className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        openCount > 0
                          ? "border-[#E6A23C]/50 bg-[#FFF2DA] text-[#9A5B04]"
                          : "border-[#16A085]/45 bg-[#DDF3E9] text-[#0F766E]"
                      }`}
                    >
                      {openCount > 0 ? `${openCount} data flags` : "All feeds verified"}
                    </span>
                  </div>
                  <h3 className="mt-3.5 text-sm font-bold text-[#202B45]">
                    {meta.label}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                    {meta.subtitle}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E4E8F1] pt-3 text-xs text-[#64748B]">
                  <span>Unscored Meta-Domain</span>
                  <span className="font-semibold text-[#202B45] tabular-nums">
                    {openCount} open
                  </span>
                </div>
              </button>
            );
          }

          const scoredDomain = domain as ScoredDomain;
          const score = snapshot ? (snapshot.domain_scores[scoredDomain] ?? null) : null;
          const cov = snapshot?.coverage[scoredDomain];
          const fresh = snapshot?.freshness[scoredDomain];

          const coverageStatus: CoverageStatus =
            cov?.status ?? (fresh?.status === "fresh" ? "assessed_clear" : "no_data");
          const badge = COVERAGE_BADGE[coverageStatus];

          return (
            <button
              key={domain}
              type="button"
              onClick={() => onSelectDomain?.(isSelected ? "all" : domain)}
              aria-pressed={isSelected}
              className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8] ${
                isSelected
                  ? "border-[#5867D9] bg-white ring-2 ring-[#5867D9]/25"
                  : "border-[#E4E8F1] bg-white hover:border-[#5867D9]/45"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                  >
                    {renderCoverageIcon(coverageStatus)}
                    <span>{badge.label}</span>
                  </span>
                  {meta.weightLabel ? (
                    <span className="text-[11px] font-medium text-[#64748B]">
                      {meta.weightLabel}
                    </span>
                  ) : null}
                </div>

                <div className="mt-3.5 flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-bold text-[#202B45]">{meta.label}</h3>
                  <span
                    className={`text-xl font-bold tabular-nums ${
                      score !== null ? "text-[#202B45]" : "text-[#64748B]"
                    }`}
                  >
                    {score !== null ? score : "—"}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                  {meta.subtitle}
                </p>
              </div>

              <div className="mt-4 space-y-1 border-t border-[#E4E8F1] pt-3 text-xs text-[#64748B]">
                <div className="flex items-center justify-between gap-2">
                  <span>Open alerts</span>
                  <span className="font-semibold text-[#202B45] tabular-nums">
                    {openCount}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Last activity</span>
                  <span className="truncate font-medium text-[#202B45]">
                    {fresh?.last_activity_at
                      ? formatIstDateTime(fresh.last_activity_at)
                      : "No records"}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

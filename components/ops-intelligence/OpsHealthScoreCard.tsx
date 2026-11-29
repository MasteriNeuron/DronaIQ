import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { formatIstDate, formatIstDateTime, formatPct } from "@/lib/portal/format";
import styles from "./OpsIntelligence.module.css";
import type {
  OpsHealthState,
  OpsSummaryResponse,
  ScoredDomain,
  SnapshotComparison,
} from "./types";

export interface OpsHealthScoreCardProps {
  summary: OpsSummaryResponse;
  scanning?: boolean;
}

const DOMAIN_LABELS: Record<ScoredDomain, string> = {
  staffing: "Staffing & Substitutes",
  gate: "Gate & Pickups",
  welfare: "Student Welfare",
  inventory: "Store Inventory",
  library: "Library Loans",
  assets: "Fixed Assets",
};

const STATE_META: Record<
  OpsHealthState,
  {
    label: string;
    ringStroke: string;
    pillClass: string;
  }
> = {
  healthy: {
    label: "Healthy Operational Posture",
    ringStroke: "#16A085",
    pillClass: "border-[#16A085]/50 bg-[#DDF3E9] text-[#0F766E]",
  },
  attention: {
    label: "Attention Recommended",
    ringStroke: "#E6A23C",
    pillClass: "border-[#E6A23C]/55 bg-[#FFF2DA] text-[#9A5B04]",
  },
  at_risk: {
    label: "High-Priority Review Needed",
    ringStroke: "#E56E70",
    pillClass: "border-[#E56E70]/55 bg-[#FCE9E5] text-[#B91C1C]",
  },
  insufficient_data: {
    label: "Insufficient Data — Not Assessed",
    ringStroke: "#64748B",
    pillClass: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
};

function renderStateIcon(state: OpsHealthState) {
  if (state === "healthy") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (state === "attention") {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (state === "at_risk") {
    return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function TrendTile({
  label,
  comparison,
}: {
  label: string;
  comparison?: SnapshotComparison | null;
}) {
  if (!comparison || !comparison.available) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          {label}
        </p>
        <p className="mt-1.5 text-sm font-medium text-slate-300">No baseline snapshot</p>
      </div>
    );
  }

  if (!comparison.comparable || comparison.delta === null) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          {label}
        </p>
        <p className="mt-1 text-sm font-semibold text-white">
          {comparison.coverage_changed ? "Coverage changed" : "Not comparable"}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">{comparison.note}</p>
      </div>
    );
  }

  const delta = comparison.delta;
  const deltaPrefix = delta > 0 ? `+${delta}` : String(delta);
  const deltaTone =
    delta > 0
      ? "text-[#35BDD0]"
      : delta < 0
        ? "text-[#FFB36F]"
        : "text-slate-200";

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
        {label}
      </p>
      <div className="mt-1 flex items-baseline gap-2">
        <span className={`text-lg font-bold tabular-nums ${deltaTone}`}>{deltaPrefix} pts</span>
        {comparison.previous_date ? (
          <span className="text-xs text-slate-300">
            vs {formatIstDate(comparison.previous_date)}
          </span>
        ) : null}
      </div>
      <p className="mt-0.5 text-[11px] text-slate-300">{comparison.note}</p>
    </div>
  );
}

export function OpsHealthScoreCard({ summary, scanning = false }: OpsHealthScoreCardProps) {
  const isInsufficient =
    summary.health_state === "insufficient_data" || summary.overall_score === null;

  const meta = STATE_META[summary.health_state];
  const scoreValue =
    !isInsufficient && typeof summary.overall_score === "number"
      ? Math.max(0, Math.min(100, summary.overall_score))
      : null;

  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset =
    scoreValue !== null
      ? circumference - (scoreValue / 100) * circumference
      : circumference;

  const snapshot = summary.snapshot;
  const unassessedDomains = snapshot
    ? (Object.keys(DOMAIN_LABELS) as ScoredDomain[])
        .map((domain) => {
          const cov = snapshot.coverage[domain];
          const fresh = snapshot.freshness[domain];
          if (!cov || !cov.assessed || (fresh && fresh.status !== "fresh")) {
            const reason =
              fresh?.status === "stale"
                ? `stale (${fresh.age_days ?? "?"}d old; limit ${fresh.stale_after_days}d)`
                : fresh?.status === "failed"
                  ? "feed failed"
                  : "no records yet";
            return {
              domain,
              label: DOMAIN_LABELS[domain],
              reason,
            };
          }
          return null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  return (
    <section
      aria-labelledby="ops-health-heading"
      className={`${styles.auroraHero} ${styles.cardEnter} relative overflow-hidden rounded-3xl border border-[#293B69] p-6 text-white shadow-xl shadow-[#101B36]/20 sm:p-8`}
    >
      <div className="relative grid gap-8 lg:grid-cols-12 lg:items-center">
        {/* Left: Accessible CSP-safe SVG ring or Neutral Insufficient Data Panel */}
        <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center lg:col-span-7">
          {isInsufficient ? (
            <div className="flex h-36 w-36 shrink-0 flex-col items-center justify-center rounded-full border-4 border-slate-500/50 bg-[#172442] px-3 text-center">
              <Info className="h-6 w-6 text-slate-300" aria-hidden="true" />
              <span className="mt-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
                Not Assessed
              </span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                {snapshot ? `${formatPct(snapshot.coverage_pct)} coverage` : "No scan"}
              </span>
            </div>
          ) : (
            <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 132 132"
                className="h-36 w-36 -rotate-90"
                role="img"
                aria-label={`Campus operational health score ${scoreValue} out of 100`}
              >
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="10"
                />
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke={meta.ringStroke}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={String(circumference)}
                  strokeDashoffset={String(strokeDashoffset)}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-4xl font-bold tracking-tight text-white tabular-nums">
                  {scoreValue}
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  out of 100
                </span>
              </div>
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.pillClass}`}
              >
                {renderStateIcon(summary.health_state)}
                <span>{meta.label}</span>
              </span>
              {scanning ? (
                <span
                  className={`${styles.scanPulseBar} inline-flex items-center rounded-full border border-[#35BDD0]/50 bg-[#35BDD0]/20 px-3 py-1 text-xs font-semibold text-[#E7F6FC]`}
                >
                  Scan Running
                </span>
              ) : null}
            </div>

            <h2
              id="ops-health-heading"
              className="mt-3 text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              {isInsufficient
                ? "Insufficient Data — Not Assessed"
                : "Campus Operational Readiness"}
            </h2>

            <p className="mt-2 text-sm leading-relaxed text-slate-200">
              {summary.message ??
                (snapshot
                  ? `Evaluated across ${formatPct(snapshot.coverage_pct)} of weighted campus operations (minimum required ${formatPct(snapshot.min_coverage_pct)}).`
                  : "Run a deterministic campus scan to evaluate live operational health.")}
            </p>

            {isInsufficient && unassessedDomains.length > 0 ? (
              <div className="mt-3 rounded-2xl border border-white/15 bg-white/5 p-3.5 text-xs text-slate-200">
                <p className="font-semibold text-white">
                  Missing or stale areas preventing an overall score:
                </p>
                <ul className="mt-1.5 space-y-1 text-slate-300">
                  {unassessedDomains.map((item) => (
                    <li key={item.domain}>
                      <span className="font-semibold text-white">{item.label}:</span>{" "}
                      {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-300">
              <span>
                As of: <strong className="text-white">{formatIstDate(summary.as_of)}</strong>
              </span>
              {summary.last_successful_scan ? (
                <span>
                  Last scan:{" "}
                  <strong className="text-white">
                    {formatIstDateTime(summary.last_successful_scan.completed_at)}
                  </strong>
                </span>
              ) : null}
              {snapshot?.ruleset_version ? (
                <span>
                  Ruleset: <code className="text-white">{snapshot.ruleset_version}</code>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Right: Active alert tallies + honest 7-day / 30-day trends */}
        <div className="space-y-3 lg:col-span-5">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-3">
              <p className="text-[11px] font-medium text-slate-300">Open Alerts</p>
              <p className="mt-1 text-xl font-bold text-white tabular-nums">
                {summary.open_alerts.total}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-3">
              <p className="text-[11px] font-medium text-slate-300">High Priority</p>
              <p className="mt-1 text-xl font-bold text-[#FFB36F] tabular-nums">
                {summary.open_alerts.by_severity.high ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-3">
              <p className="text-[11px] font-medium text-slate-300">Attention</p>
              <p className="mt-1 text-xl font-bold text-[#35BDD0] tabular-nums">
                {summary.open_alerts.by_severity.attention ?? 0}
              </p>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <TrendTile label="7-Day Change" comparison={summary.trend?.vs_7_days} />
            <TrendTile label="30-Day Change" comparison={summary.trend?.vs_30_days} />
          </div>
        </div>
      </div>
    </section>
  );
}

import { CheckCircle2, Clock, Database, ShieldAlert } from "lucide-react";
import { formatIstDateTime, formatPct } from "@/lib/portal/format";
import type { OpsSummaryResponse, ScoredDomain } from "./types";

export interface OpsDataHealthPanelProps {
  summary: OpsSummaryResponse;
}

const DOMAIN_NAME: Record<ScoredDomain, string> = {
  staffing: "Staffing",
  gate: "Gate",
  welfare: "Welfare",
  inventory: "Inventory",
  library: "Library",
  assets: "Assets",
};

export function OpsDataHealthPanel({ summary }: OpsDataHealthPanelProps) {
  const snapshot = summary.snapshot;
  const outcomes = summary.outcomes;

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left 7 cols: Data Health & Freshness Integrity */}
      <section
        aria-labelledby="ops-data-health-heading"
        className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E8F1] pb-3.5">
          <div>
            <h2
              id="ops-data-health-heading"
              className="flex items-center gap-2 text-base font-bold text-[#202B45]"
            >
              <Database className="h-4 w-4 text-[#4958C8]" aria-hidden="true" />
              <span>Feed Freshness &amp; Assessment Integrity</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Only areas with fresh records are scored. Missing, stale, or failed areas are
              marked Not Assessed — never zero alerts.
            </p>
          </div>
          {snapshot ? (
            <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3 py-1 text-xs font-semibold text-[#202B45] tabular-nums">
              {formatPct(snapshot.coverage_pct)} coverage (min{" "}
              {formatPct(snapshot.min_coverage_pct)})
            </span>
          ) : null}
        </div>

        {!snapshot ? (
          <div className="mt-4 rounded-xl border border-[#E4E8F1] bg-[#EEF2F6] p-4 text-xs text-[#475569]">
            No scan snapshot has been computed yet. Freshness metrics will appear once the
            first campus scan finishes.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F1] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="pb-2.5 pr-3">Domain</th>
                  <th className="pb-2.5 pr-3">Assessment State</th>
                  <th className="pb-2.5 pr-3">Records</th>
                  <th className="pb-2.5">Latest Activity (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F1]">
                {(Object.keys(DOMAIN_NAME) as ScoredDomain[]).map((domain) => {
                  const fresh = snapshot.freshness[domain];
                  const cov = snapshot.coverage[domain];
                  const status = fresh?.status ?? "no_data";

                  return (
                    <tr key={domain}>
                      <td className="py-2.5 pr-3 font-semibold text-[#202B45]">
                        {DOMAIN_NAME[domain]}
                      </td>
                      <td className="py-2.5 pr-3">
                        {status === "fresh" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#DDF3E9] px-2.5 py-0.5 font-semibold text-[#0F766E]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {cov?.status === "assessed_with_alerts"
                                ? "Fresh · Alerts open"
                                : "Fresh · Zero alerts"}
                            </span>
                          </span>
                        ) : status === "failed" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FCE9E5] px-2.5 py-0.5 font-semibold text-[#B91C1C]">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            <span>Failed — Not Assessed</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2F6] px-2.5 py-0.5 font-semibold text-[#475569]">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {status === "stale"
                                ? `Stale (${fresh?.age_days ?? "?"}d / ${fresh?.stale_after_days ?? "?"}d)`
                                : "No Data — Not Assessed"}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#202B45] tabular-nums">
                        {fresh?.record_count ?? 0}
                      </td>
                      <td className="py-2.5 text-[#64748B]">
                        {fresh?.last_activity_at
                          ? formatIstDateTime(fresh.last_activity_at)
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Right 5 cols: Operational Outcomes (90d Window) */}
      <section
        aria-labelledby="ops-outcomes-heading"
        className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs lg:col-span-5"
      >
        <div className="border-b border-[#E4E8F1] pb-3.5">
          <h2
            id="ops-outcomes-heading"
            className="text-base font-bold text-[#202B45]"
          >
            Resolution Outcomes ({outcomes.window_days} Days)
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Institutional responsiveness across review prompts and recurring conditions.
          </p>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">Alerts Raised</dt>
            <dd className="mt-1 text-lg font-bold text-[#202B45] tabular-nums">
              {outcomes.alerts_raised}
            </dd>
          </div>
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">Resolved by Staff</dt>
            <dd className="mt-1 text-lg font-bold text-[#0F766E] tabular-nums">
              {outcomes.resolved_by_people}
            </dd>
          </div>
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">Auto-Cleared</dt>
            <dd className="mt-1 text-lg font-bold text-[#202B45] tabular-nums">
              {outcomes.auto_cleared}
            </dd>
          </div>
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">Dismissed</dt>
            <dd className="mt-1 text-lg font-bold text-[#475569] tabular-nums">
              {outcomes.dismissed}
            </dd>
          </div>
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">
              Avg Acknowledge Time
            </dt>
            <dd className="mt-1 text-sm font-bold text-[#202B45] tabular-nums">
              {outcomes.avg_minutes_to_acknowledge !== null
                ? `${outcomes.avg_minutes_to_acknowledge} min`
                : "—"}
            </dd>
          </div>
          <div className="rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-3">
            <dt className="text-[11px] font-medium text-[#64748B]">
              Recurring Conditions
            </dt>
            <dd className="mt-1 text-sm font-bold text-[#202B45] tabular-nums">
              {outcomes.recurring_conditions}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

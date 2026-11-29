import { SCORED_DOMAINS, type RuleId, type ScoredDomain, type Severity } from "./rules";
import type { Detection, DomainFreshness } from "./scanners";

export const WEIGHTS_VERSION = "w1";
export const DOMAIN_WEIGHTS: Record<ScoredDomain, number> = { staffing: 0.25, gate: 0.2, welfare: 0.15, inventory: 0.15, assets: 0.15, library: 0.1 };
/** Per severity: points lost per alert, and the most that severity can cost one domain, so a long list cannot erase the others. */
export const PENALTY: Record<Severity, { each: number; cap: number }> = { high: { each: 25, cap: 50 }, attention: { each: 10, cap: 30 }, info: { each: 3, cap: 10 } };

export type CoverageStatus = "assessed_clear" | "assessed_with_alerts" | "stale" | "no_data" | "failed";
export interface DomainCoverage { status: CoverageStatus; assessed: boolean; weight: number }
export interface Health {
  health_state: "healthy" | "attention" | "at_risk" | "insufficient_data";
  overall_score: number | null;
  domain_scores: Record<ScoredDomain, number | null>;
  domain_coverage: Record<ScoredDomain, DomainCoverage>;
  coverage_pct: number;
  min_coverage_pct: number;
  weights_version: string;
  explanation: string[];
}

export const domainScore = (alerts: readonly { severity: Severity }[]): number =>
  Math.max(0, 100 - (Object.keys(PENALTY) as Severity[]).reduce((sum, s) => sum + Math.min(PENALTY[s].cap, PENALTY[s].each * alerts.filter((a) => a.severity === s).length), 0));

/**
 * The overall score is a weighted mean over domains that were actually assessed. If those domains carry less than the minimum share
 * of the total weight, there is no score at all: the state is insufficient_data and the number is NULL, never 100.
 * `active` are the detections still in play (an alert a person dismissed does not count against the score).
 */
export function computeHealth(fresh: Record<ScoredDomain, DomainFreshness>, active: readonly Pick<Detection, "domain" | "severity">[], minCoveragePct: number): Health {
  const scores = {} as Health["domain_scores"], coverage = {} as Health["domain_coverage"];
  const explanation: string[] = [];
  let weightSum = 0, acc = 0;
  for (const d of SCORED_DOMAINS) {
    const f = fresh[d], assessed = f.status === "fresh";
    const mine = active.filter((a) => a.domain === d);
    if (assessed) {
      scores[d] = domainScore(mine);
      coverage[d] = { status: mine.length ? "assessed_with_alerts" : "assessed_clear", assessed: true, weight: DOMAIN_WEIGHTS[d] };
      weightSum += DOMAIN_WEIGHTS[d]; acc += DOMAIN_WEIGHTS[d] * scores[d]!;
      explanation.push(mine.length ? `${d}: ${scores[d]} (${mine.length} open review prompt${mine.length === 1 ? "" : "s"})` : `${d}: ${scores[d]} (fresh data, nothing to review)`);
    } else {
      scores[d] = null;
      coverage[d] = { status: f.status as CoverageStatus, assessed: false, weight: DOMAIN_WEIGHTS[d] };
      explanation.push(`${d}: not assessed (${f.status.replace("_", " ")})`);
    }
  }
  const coveragePct = Math.round(weightSum * 100);
  if (coveragePct < minCoveragePct || weightSum === 0) {
    return { health_state: "insufficient_data", overall_score: null, domain_scores: scores, domain_coverage: coverage, coverage_pct: coveragePct, min_coverage_pct: minCoveragePct, weights_version: WEIGHTS_VERSION,
      explanation: [`Only ${coveragePct}% of the scoring weight could be assessed (minimum ${minCoveragePct}%), so no overall score is given.`, ...explanation] };
  }
  const overall = Math.round(acc / weightSum);
  return { health_state: overall >= 80 ? "healthy" : overall >= 60 ? "attention" : "at_risk", overall_score: overall, domain_scores: scores, domain_coverage: coverage, coverage_pct: coveragePct, min_coverage_pct: minCoveragePct, weights_version: WEIGHTS_VERSION, explanation };
}

export interface SnapshotLite { snapshot_date: string; health_state: string; overall_score: number | null; domain_coverage_json: Record<string, { assessed?: boolean }>; computed_at: string }
export interface Comparison { available: boolean; comparable: boolean; delta: number | null; previous_score: number | null; previous_date: string | null; coverage_changed: boolean; note: string }
const assessedSet = (s: SnapshotLite) => Object.entries(s.domain_coverage_json ?? {}).filter(([, v]) => v?.assessed).map(([k]) => k).sort().join(",");

/** A change in score is only a change in operations when the same areas were assessed both times; otherwise the coverage change is what is reported. */
export function compareSnapshots(latest: SnapshotLite, earlier: SnapshotLite | null): Comparison {
  if (!earlier) return { available: false, comparable: false, delta: null, previous_score: null, previous_date: null, coverage_changed: false, note: "No earlier snapshot to compare with." };
  const changed = assessedSet(latest) !== assessedSet(earlier);
  const base = { available: true, previous_score: earlier.overall_score, previous_date: earlier.snapshot_date, coverage_changed: changed };
  if (changed) return { ...base, comparable: false, delta: null, note: "The areas assessed are different from the earlier snapshot, so the scores are not compared. A score that rises because an area stopped being assessed is not an improvement." };
  if (latest.overall_score === null || earlier.overall_score === null) return { ...base, comparable: false, delta: null, note: "One of the snapshots had too little data to be scored." };
  return { ...base, comparable: true, delta: latest.overall_score - earlier.overall_score, note: "Same areas assessed both times." };
}
export type { RuleId };

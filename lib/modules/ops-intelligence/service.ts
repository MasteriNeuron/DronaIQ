import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import { assertPrivacySafe } from "./privacy";
import { buildRuleUpdate, DEFAULT_RULES, resolveRules, rulesetVersion, RULE_IDS, SCORED_DOMAINS, type EffectiveRule, type RuleId, type RuleOverride, type ScoredDomain } from "./rules";
import { assessFreshness, istParts, scanAssets, scanDataQuality, scanGate, scanInventory, scanLibrary, scanStaffing, scanWelfare, type Detection, type Rules } from "./scanners";
import { compareSnapshots, computeHealth, WEIGHTS_VERSION, type SnapshotLite } from "./scoring";

type Row = Record<string, unknown>;
export interface OpsActor { tenantId: string; userId: string; role: string }

export const alertsQuery = z.object({
  status: z.enum(["open", "acknowledged", "resolved", "dismissed"]).optional(),
  domain: z.enum(["staffing", "inventory", "assets", "library", "gate", "welfare", "data_quality"]).optional(),
  severity: z.enum(["info", "attention", "high"]).optional(),
  active: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0),
});
export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) });
export const alertAction = z.object({
  action: z.enum(["acknowledge", "resolve", "dismiss"]),
  expected_version: z.number().int().min(1),
  resolution_type: z.enum(["completed", "no_longer_applicable", "false_positive"]).optional(),
  note: z.string().trim().max(500).optional(),
}).strict();
const TO = { acknowledge: "acknowledged", resolve: "resolved", dismiss: "dismissed" } as const;

const FEED_WINDOW: Record<ScoredDomain, (r: Rules) => number> = {
  staffing: (r) => r["staffing.leave_cluster"].window_days, inventory: () => 63, library: () => 1, assets: () => 1,
  gate: (r) => Math.max(r["gate.late_pickup_pattern"].window_days, r["gate.visitors_after_closing"].window_days), welfare: (r) => r["welfare.visit_volume"].window_days,
};

export function createOpsIntelligenceService(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();

  async function loadRules(a: OpsActor): Promise<Rules> {
    return resolveRules(await call<RuleOverride[]>(db, "ops_rules_list", { p_tenant_id: a.tenantId, p_actor: a.userId }));
  }

  return {
    /** Built-in defaults merged with the school's own versions, so the screen always shows what a scan would actually use. */
    async listRules(a: OpsActor): Promise<{ ruleset_version: string; rules: EffectiveRule[] }> {
      const rules = await loadRules(a);
      return { ruleset_version: rulesetVersion(rules), rules: RULE_IDS.map((id) => rules[id]) };
    },

    async updateRule(a: OpsActor, ruleId: string, raw: unknown) {
      if (!(RULE_IDS as string[]).includes(ruleId)) throw new ApiError(404, "not_found");
      const rules = await loadRules(a);
      const next = buildRuleUpdate(rules[ruleId as RuleId], raw);
      return call<Row>(db, "ops_rule_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_now: now().toISOString(), p_data: next });
    },

    /**
     * One scan: read each area, decide which areas have data fresh enough to judge, run the deterministic checks on those only,
     * store the alerts, score what was assessed and save an immutable snapshot. A failure never leaves a "healthy" record behind.
     */
    async runScan(a: OpsActor) {
      const started = now(), asOf = istParts(started).date;
      const rules = await loadRules(a);
      const rv = rulesetVersion(rules);
      const run = await call<Row>(db, "ops_scan_begin", { p_tenant_id: a.tenantId, p_actor: a.userId, p_now: started.toISOString(), p_data: { scan_type: "full", trigger_type: "manual", ruleset_version: rv } });
      const runId = String(run.id);
      try {
        const feeds: Partial<Record<ScoredDomain, { feed?: Row; error?: string }>> = {};
        const errors: Row[] = [];
        for (const d of SCORED_DOMAINS) {
          try { feeds[d] = { feed: await call<Row>(db, "ops_feed", { p_tenant_id: a.tenantId, p_domain: d, p_as_of: asOf, p_window_days: FEED_WINDOW[d](rules), p_params: {} }) }; }
          catch (e) { feeds[d] = { error: "feed_unavailable" }; errors.push({ domain: d, code: "feed_unavailable", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }); }
        }
        if (SCORED_DOMAINS.every((d) => feeds[d]?.error)) throw new ApiError(502, "scan_failed", "no data source could be read");

        const fresh = assessFreshness(feeds, rules, { now: started });
        const detections: Detection[] = [];
        const f = (d: ScoredDomain) => feeds[d]!.feed as Row;
        const ok = (d: ScoredDomain) => fresh[d].status === "fresh";
        if (ok("staffing")) detections.push(...scanStaffing(f("staffing"), rules));
        if (ok("inventory")) detections.push(...scanInventory(f("inventory"), rules));
        if (ok("library")) detections.push(...scanLibrary(f("library"), rules));
        if (ok("assets")) detections.push(...scanAssets(f("assets"), rules));
        if (ok("gate")) detections.push(...scanGate(f("gate"), rules, { now: started }));
        if (ok("welfare")) detections.push(...scanWelfare(f("welfare"), rules));
        detections.push(...scanDataQuality(fresh, rules));
        for (const d of detections) assertPrivacySafe({ domain: d.domain, title: d.title, summary: d.summary, evidence: d.evidence });

        const dq = rules["data_quality.freshness"];
        const assessedDomains = [...SCORED_DOMAINS.filter(ok), ...(dq.enabled ? ["data_quality"] : [])];
        const applied = await call<{ created: number; updated: number; auto_cleared: number; alerts: Array<{ dedupe_key: string; status: string }> }>(db, "ops_alerts_apply", {
          p_tenant_id: a.tenantId, p_run_id: runId, p_now: started.toISOString(), p_detections: detections, p_assessed_domains: assessedDomains, p_suppress_days: Number(dq.threshold.suppress_dismissed_days ?? 30),
        });
        const status = new Map(applied.alerts.map((x) => [x.dedupe_key, x.status]));
        const live = detections.filter((d) => status.get(d.dedupe_key) !== "dismissed");

        const health = computeHealth(fresh, live.filter((d) => d.domain !== "data_quality"), Number(dq.threshold.min_coverage_pct ?? 60));
        const countBy = (key: "domain" | "severity") => live.reduce<Record<string, number>>((m, d) => ({ ...m, [d[key]]: (m[d[key]] ?? 0) + 1 }), {});
        const failed = Object.values(fresh).some((x) => x.status === "failed");
        const records = SCORED_DOMAINS.reduce((s, d) => s + fresh[d].record_count, 0);
        const result = await call<{ run: Row; snapshot: Row }>(db, "ops_scan_complete", {
          p_tenant_id: a.tenantId, p_run_id: runId, p_actor: a.userId, p_now: now().toISOString(),
          p_snapshot: { snapshot_date: asOf, health_state: health.health_state, overall_score: health.overall_score, weights_version: WEIGHTS_VERSION, domain_scores: health.domain_scores, domain_coverage: health.domain_coverage,
            domain_freshness: fresh, alert_counts: { by_domain: countBy("domain"), by_severity: countBy("severity"), total: live.length },
            metrics: { coverage_pct: health.coverage_pct, min_coverage_pct: health.min_coverage_pct, explanation: health.explanation, detections: detections.length, rule_versions: Object.fromEntries(RULE_IDS.map((id) => [id, rules[id].version])) } },
          p_run: { status: failed || health.health_state === "insufficient_data" ? "completed_with_warnings" : "completed", domains_evaluated: assessedDomains, records_examined: records, alerts_created: applied.created, alerts_updated: applied.updated,
            freshness: fresh, errors },
        });
        return { run: result.run, snapshot: result.snapshot, alerts: { created: applied.created, updated: applied.updated, auto_cleared: applied.auto_cleared }, explanation: health.explanation };
      } catch (e) {
        await call(db, "ops_scan_fail", { p_tenant_id: a.tenantId, p_run_id: runId, p_now: now().toISOString(), p_errors: [{ code: e instanceof ApiError ? e.code : "scan_error" }] }).catch(() => undefined);
        throw e;
      }
    },

    /** Latest snapshot with honest trend: deltas only where the same areas were assessed, and the coverage change is always shown. */
    async summary(a: OpsActor) {
      const asOf = istParts(now()).date;
      const d = await call<{ latest: Row | null; previous: Row | null; d7: Row | null; d30: Row | null; last_run: Row | null; open_by_domain: Row; open_by_severity: Row; outcomes: Row }>(db, "ops_summary_data", { p_tenant_id: a.tenantId, p_actor: a.userId, p_as_of: asOf });
      const open = d.open_by_severity as Record<string, number>;
      const openAlerts = { total: Object.values(open).reduce((s, v) => s + Number(v), 0), by_domain: d.open_by_domain, by_severity: d.open_by_severity };
      const lastRun = d.last_run ? { id: d.last_run.id, status: d.last_run.status, started_at: d.last_run.started_at, completed_at: d.last_run.completed_at } : null;
      if (!d.latest) {
        return { as_of: asOf, has_snapshot: false, health_state: "insufficient_data", overall_score: null, message: "No scan has been completed yet, so campus health is not assessed.", snapshot: null, last_successful_scan: null, last_run: lastRun, open_alerts: openAlerts, trend: null, outcomes: d.outcomes };
      }
      const L = d.latest as unknown as SnapshotLite & Row;
      const cmp = (s: Row | null) => compareSnapshots(L, s as unknown as SnapshotLite | null);
      const metrics = (L.metrics_json ?? {}) as Row;
      const ageDays = Math.floor((now().getTime() - new Date(String(L.computed_at)).getTime()) / 86_400_000);
      return {
        as_of: asOf, has_snapshot: true, health_state: L.health_state, overall_score: L.overall_score,
        message: L.health_state === "insufficient_data" ? "Too little current data to score campus health. Areas without fresh records are shown as not assessed." : null,
        snapshot: { id: L.id, snapshot_date: L.snapshot_date, computed_at: L.computed_at, ruleset_version: L.ruleset_version, weights_version: L.weights_version, age_days: ageDays, stale: ageDays > 7,
          domain_scores: L.domain_scores_json, coverage: L.domain_coverage_json, coverage_pct: metrics.coverage_pct, min_coverage_pct: metrics.min_coverage_pct, freshness: L.domain_freshness_json, explanation: metrics.explanation },
        last_successful_scan: { run_id: L.scan_run_id, completed_at: L.computed_at }, last_run: lastRun, open_alerts: openAlerts,
        trend: { vs_previous: cmp(d.previous), vs_7_days: cmp(d.d7), vs_30_days: cmp(d.d30) }, outcomes: d.outcomes,
      };
    },

    runs: (a: OpsActor, raw: unknown = {}) => { const p = pageQuery.parse(raw); return call<Row>(db, "ops_runs_list", { p_tenant_id: a.tenantId, p_actor: a.userId, p_limit: p.limit, p_offset: p.offset }); },
    alerts: (a: OpsActor, raw: unknown = {}) => {
      const q = alertsQuery.parse(raw);
      const filters: Row = {}; if (q.status) filters.status = q.status; if (q.domain) filters.domain = q.domain; if (q.severity) filters.severity = q.severity; if (q.active) filters.active = q.active === "true";
      return call<Row>(db, "ops_alerts_list", { p_tenant_id: a.tenantId, p_actor: a.userId, p_filters: filters, p_limit: q.limit, p_offset: q.offset });
    },
    transition: (a: OpsActor, alertId: string, raw: unknown) => {
      const i = alertAction.parse(raw);
      return call<Row>(db, "ops_alert_transition", { p_tenant_id: a.tenantId, p_actor: a.userId, p_alert_id: alertId, p_now: now().toISOString(), p_to: TO[i.action], p_expected_version: i.expected_version, p_resolution_type: i.resolution_type ?? null, p_note: i.note ?? null });
    },
  };
}
export type OpsIntelligenceService = ReturnType<typeof createOpsIntelligenceService>;
export { DEFAULT_RULES };

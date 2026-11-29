import { createHash } from "node:crypto";
import { z } from "zod";

export const OPS_DOMAINS = ["staffing", "inventory", "assets", "library", "gate", "welfare", "data_quality"] as const;
export type OpsDomain = (typeof OPS_DOMAINS)[number];
/** The six domains that are scored. data_quality reports on the others and is never itself scored. */
export const SCORED_DOMAINS = ["staffing", "gate", "welfare", "inventory", "library", "assets"] as const;
export type ScoredDomain = (typeof SCORED_DOMAINS)[number];
export type Severity = "info" | "attention" | "high";
export type SignalType = "observed_exception" | "recurring_pattern" | "early_warning";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, 24-hour");
const days = z.number().int().min(0).max(3650);

/** Every rule's allowed settings. Unknown keys are refused so a typo can never silently disable a check. */
export const THRESHOLD_SCHEMAS = {
  "staffing.leave_cluster": z.object({ min_staff: z.number().int().min(1).max(500), pct_of_teaching_staff: z.number().min(1).max(100) }).strict(),
  "staffing.uncovered_periods": z.object({ min_periods: z.number().int().min(1).max(500), high_at_periods: z.number().int().min(1).max(1000) }).strict(),
  "staffing.pending_leave_backlog": z.object({ min_requests: z.number().int().min(1).max(500) }).strict(),
  "inventory.low_stock": z.object({}).strict(),
  "inventory.consumption_spike": z.object({ min_observations: z.number().int().min(3).max(8), mad_multiplier: z.number().min(1).max(20), min_ratio: z.number().min(1).max(20), max_items: z.number().int().min(1).max(25) }).strict(),
  "library.overdue_loans": z.object({ grace_days: days, min_loans: z.number().int().min(1).max(5000), severe_days: days }).strict(),
  "assets.maintenance_open": z.object({ stale_after_days: days }).strict(),
  "assets.amc_expiring": z.object({ within_days: z.number().int().min(1).max(90) }).strict(),
  "assets.unacknowledged_transfer": z.object({ after_days: days }).strict(),
  "assets.missing": z.object({}).strict(),
  "gate.visitors_after_closing": z.object({ closing_time: hhmm, grace_minutes: z.number().int().min(0).max(240) }).strict(),
  "gate.pickup_pending": z.object({ max_pending_hours: z.number().min(0.5).max(48) }).strict(),
  "gate.late_pickup_pattern": z.object({ late_after: hhmm, min_late_exits: z.number().int().min(1).max(500) }).strict(),
  "welfare.visit_volume": z.object({ min_cohort: z.number().int().min(3).max(500), min_visits: z.number().int().min(1).max(500), increase_multiplier: z.number().min(1).max(20) }).strict(),
  "data_quality.freshness": z.object({
    stale_after_days: z.object({ staffing: days, inventory: days, assets: days, library: days, gate: days, welfare: days }).strict(),
    min_coverage_pct: z.number().int().min(10).max(100), suppress_dismissed_days: z.number().int().min(0).max(365),
  }).strict(),
} as const;
export type RuleId = keyof typeof THRESHOLD_SCHEMAS;
export const RULE_IDS = Object.keys(THRESHOLD_SCHEMAS) as RuleId[];

export interface RuleDefault { rule_id: RuleId; domain: OpsDomain; title: string; window_days: number; threshold: Record<string, unknown>; severity_policy: Record<string, unknown> }

export const DEFAULT_RULES: RuleDefault[] = [
  { rule_id: "staffing.leave_cluster", domain: "staffing", title: "Overlapping approved staff leave", window_days: 7, threshold: { min_staff: 3, pct_of_teaching_staff: 15 }, severity_policy: { base: "attention", high_when_uncovered: true } },
  { rule_id: "staffing.uncovered_periods", domain: "staffing", title: "Periods without a recorded substitute", window_days: 7, threshold: { min_periods: 1, high_at_periods: 6 }, severity_policy: { base: "attention" } },
  { rule_id: "staffing.pending_leave_backlog", domain: "staffing", title: "Leave requests waiting for a decision", window_days: 7, threshold: { min_requests: 5 }, severity_policy: { base: "info" } },
  { rule_id: "inventory.low_stock", domain: "inventory", title: "Stock at or below reorder level", window_days: 1, threshold: {}, severity_policy: { base: "attention", high_when_zero: true } },
  { rule_id: "inventory.consumption_spike", domain: "inventory", title: "Issues higher than recent weeks", window_days: 63, threshold: { min_observations: 4, mad_multiplier: 3.5, min_ratio: 1.5, max_items: 5 }, severity_policy: { base: "attention" } },
  { rule_id: "library.overdue_loans", domain: "library", title: "Overdue library loans", window_days: 1, threshold: { grace_days: 3, min_loans: 1, severe_days: 30 }, severity_policy: { base: "attention" } },
  { rule_id: "assets.maintenance_open", domain: "assets", title: "Maintenance open for a long time", window_days: 1, threshold: { stale_after_days: 30 }, severity_policy: { base: "attention" } },
  { rule_id: "assets.amc_expiring", domain: "assets", title: "Service contracts ending soon", window_days: 1, threshold: { within_days: 30 }, severity_policy: { base: "info" } },
  { rule_id: "assets.unacknowledged_transfer", domain: "assets", title: "Handover not yet acknowledged", window_days: 1, threshold: { after_days: 7 }, severity_policy: { base: "attention" } },
  { rule_id: "assets.missing", domain: "assets", title: "Assets marked missing", window_days: 1, threshold: {}, severity_policy: { base: "attention" } },
  { rule_id: "gate.visitors_after_closing", domain: "gate", title: "Visitors still signed in after closing", window_days: 3, threshold: { closing_time: "17:30", grace_minutes: 30 }, severity_policy: { base: "attention" } },
  { rule_id: "gate.pickup_pending", domain: "gate", title: "Approved pickups not yet completed", window_days: 3, threshold: { max_pending_hours: 3 }, severity_policy: { base: "attention" } },
  { rule_id: "gate.late_pickup_pattern", domain: "gate", title: "Frequent pickups after the usual time", window_days: 14, threshold: { late_after: "17:00", min_late_exits: 5 }, severity_policy: { base: "attention" } },
  { rule_id: "welfare.visit_volume", domain: "welfare", title: "Infirmary visit volume above the previous period", window_days: 7, threshold: { min_cohort: 5, min_visits: 5, increase_multiplier: 2 }, severity_policy: { base: "attention" } },
  { rule_id: "data_quality.freshness", domain: "data_quality", title: "Data freshness and coverage", window_days: 1,
    threshold: { stale_after_days: { staffing: 45, inventory: 60, assets: 120, library: 60, gate: 14, welfare: 90 }, min_coverage_pct: 60, suppress_dismissed_days: 30 }, severity_policy: { base: "attention" } },
];

export interface RuleOverride { rule_id: string; rule_version: number; domain: string; enabled: boolean; threshold_json: Record<string, unknown>; evaluation_window_days: number; severity_policy: Record<string, unknown> }
export interface EffectiveRule { rule_id: RuleId; version: number; domain: OpsDomain; title: string; enabled: boolean; threshold: Record<string, unknown>; window_days: number; severity_policy: Record<string, unknown>; customised: boolean }

/** A tenant's own saved version wins; with none, the built-in default (version 0) applies. History is never rewritten: alerts keep the version they were judged by. */
export function resolveRules(overrides: readonly RuleOverride[]): Record<RuleId, EffectiveRule> {
  const by = new Map(overrides.map((o) => [o.rule_id, o]));
  const out = {} as Record<RuleId, EffectiveRule>;
  for (const d of DEFAULT_RULES) {
    const o = by.get(d.rule_id);
    out[d.rule_id] = o
      ? { rule_id: d.rule_id, version: o.rule_version, domain: d.domain, title: d.title, enabled: o.enabled, threshold: { ...d.threshold, ...o.threshold_json }, window_days: o.evaluation_window_days, severity_policy: { ...d.severity_policy, ...o.severity_policy }, customised: true }
      : { rule_id: d.rule_id, version: 0, domain: d.domain, title: d.title, enabled: true, threshold: d.threshold, window_days: d.window_days, severity_policy: d.severity_policy, customised: false };
  }
  return out;
}

export function rulesetVersion(rules: Record<RuleId, EffectiveRule>): string {
  const sig = RULE_IDS.map((id) => `${id}@${rules[id].version}:${rules[id].enabled ? 1 : 0}`).join("|");
  return `rs-${createHash("sha256").update(`d1|${sig}`).digest("hex").slice(0, 10)}`;
}

export const ruleUpdateInput = z.object({
  enabled: z.boolean().optional(),
  threshold_json: z.record(z.string(), z.unknown()).optional(),
  evaluation_window_days: z.number().int().min(1).max(365).optional(),
  severity_policy: z.record(z.string(), z.union([z.string().max(40), z.boolean(), z.number()])).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "nothing to change" });

/** Validates a requested change against the rule's own settings schema and returns the full row for the next version. */
export function buildRuleUpdate(rule: EffectiveRule, raw: unknown): Omit<RuleOverride, "rule_version"> {
  const i = ruleUpdateInput.parse(raw);
  const threshold = THRESHOLD_SCHEMAS[rule.rule_id].parse({ ...rule.threshold, ...(i.threshold_json ?? {}) }) as Record<string, unknown>;
  return { rule_id: rule.rule_id, domain: rule.domain, enabled: i.enabled ?? rule.enabled, threshold_json: threshold, evaluation_window_days: i.evaluation_window_days ?? rule.window_days, severity_policy: { ...rule.severity_policy, ...(i.severity_policy ?? {}) } };
}

import type { EffectiveRule, OpsDomain, RuleId, ScoredDomain, Severity, SignalType } from "./rules";
import { SCORED_DOMAINS } from "./rules";

type Row = Record<string, unknown>;
export interface Detection {
  domain: OpsDomain; severity: Severity; signal_type: SignalType; rule_id: RuleId; rule_version: number;
  dedupe_key: string; title: string; summary: string; evidence: Row; related_keys?: string[];
}
export type Rules = Record<RuleId, EffectiveRule>;
export interface ScanClock { now: Date }

const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const plural = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;

/** India Standard Time helpers: the school day, the closing bell and the holiday list are all local time. */
const IST_MS = 5.5 * 3600_000;
export const istParts = (d: Date) => { const t = new Date(d.getTime() + IST_MS); return { date: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes(), isoWeekday: t.getUTCDay() === 0 ? 7 : t.getUTCDay() };};
const toMinutes = (hhmm: unknown) => { const [h, m] = String(hhmm).split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

function make(rule: EffectiveRule, d: Omit<Detection, "domain" | "rule_id" | "rule_version">): Detection {
  return { domain: rule.domain, rule_id: rule.rule_id, rule_version: rule.version, ...d };
}
const base = (rule: EffectiveRule, fallback: Severity): Severity => (["info", "attention", "high"].includes(String(rule.severity_policy.base)) ? (rule.severity_policy.base as Severity) : fallback);

// ---------------------------------------------------------------------------------------------------------------------
// Staffing: only approved leave counts as an absence. Pending is a backlog to decide, rejected and cancelled are ignored.
// ---------------------------------------------------------------------------------------------------------------------
export function scanStaffing(feed: Row, rules: Rules): Detection[] {
  const out: Detection[] = [];
  const cluster = rules["staffing.leave_cluster"], unc = rules["staffing.uncovered_periods"], pend = rules["staffing.pending_leave_backlog"];
  const teachers = n(feed.active_teaching_staff);
  // without timetable slots we cannot say which classes lose a teacher, and we say so rather than reporting zero gaps
  const timetableOk = n(feed.timetable_slots_active) > 0;
  const clusterMin = Math.max(n(cluster.threshold.min_staff), teachers > 0 ? Math.ceil((n(cluster.threshold.pct_of_teaching_staff) / 100) * teachers) : 0);
  for (const day of arr(feed.days) as Row[]) {
    if (day.closed === true) continue;
    const date = String(day.date), staff = n(day.approved_staff), uncovered = n(day.periods_uncovered), affected = n(day.periods_affected);
    const cKey = `staffing.leave_cluster:${date}`, uKey = `staffing.uncovered_periods:${date}`;
    const hasCluster = cluster.enabled && staff >= clusterMin && staff > 0;
    const hasUncovered = unc.enabled && timetableOk && uncovered >= n(unc.threshold.min_periods);
    if (hasCluster) {
      const high = cluster.severity_policy.high_when_uncovered === true && timetableOk && uncovered > 0;
      out.push(make(cluster, {
        severity: high ? "high" : base(cluster, "attention"), signal_type: "early_warning", dedupe_key: cKey,
        title: `Several approved staff leaves overlap on ${date}`,
        summary: `${plural(staff, "approved staff leave")} overlap on ${date} (review level: ${clusterMin}). ` + (timetableOk
          ? `${plural(uncovered, "teaching period")} of ${affected} affected ${affected === 1 ? "has" : "have"} no substitute recorded yet. Please review whether classes are covered.`
          : "Timetable data is incomplete, so which periods are affected is not assessed. Please review cover arrangements."),
        evidence: { date, approved_leave_staff_count: staff, half_day_count: n(day.half_day_staff), review_level: clusterMin, active_teaching_staff: teachers, periods_affected: timetableOk ? affected : null, periods_uncovered: timetableOk ? uncovered : null, timetable_assessed: timetableOk },
        related_keys: hasUncovered ? [uKey] : undefined, due_at: undefined,
      } as Omit<Detection, "domain" | "rule_id" | "rule_version">));
    }
    if (hasUncovered) {
      out.push(make(unc, {
        severity: uncovered >= n(unc.threshold.high_at_periods) ? "high" : base(unc, "attention"), signal_type: "observed_exception", dedupe_key: uKey,
        title: `${plural(uncovered, "period")} on ${date} without a recorded substitute`,
        summary: `${plural(uncovered, "teaching period")} on ${date} belong to teachers on approved leave and have no substitute recorded. Please review whether substitutes are arranged.`,
        evidence: { date, periods_uncovered: uncovered, periods_affected: affected, approved_leave_staff_count: staff, timetable_assessed: true },
        related_keys: hasCluster ? [cKey] : undefined,
      }));
    }
  }
  const pending = n(feed.pending_total);
  if (pend.enabled && pending >= n(pend.threshold.min_requests)) {
    out.push(make(pend, {
      severity: base(pend, "info"), signal_type: "observed_exception", dedupe_key: "staffing.pending_leave_backlog",
      title: `${plural(pending, "leave request")} waiting for a decision`,
      summary: `${plural(pending, "leave request")} for the coming days ${pending === 1 ? "is" : "are"} still pending. Pending leave is not counted as an absence until it is approved.`,
      evidence: { pending_requests: pending, window_days: pend.window_days },
    }));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------------------------------------------------
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
/** Robust spread: median absolute deviation scaled to a standard deviation, so one odd past week does not hide a real change. */
export const madSigma = (xs: number[]) => { const m = median(xs); return 1.4826 * median(xs.map((x) => Math.abs(x - m))); };

export function scanInventory(feed: Row, rules: Rules): Detection[] {
  const out: Detection[] = [];
  const low = rules["inventory.low_stock"], sp = rules["inventory.consumption_spike"];
  const lowCount = n(feed.low_count);
  if (low.enabled && lowCount > 0) {
    const zero = n(feed.zero_count);
    out.push(make(low, {
      severity: low.severity_policy.high_when_zero === true && zero > 0 ? "high" : base(low, "attention"), signal_type: "observed_exception", dedupe_key: "inventory.low_stock",
      title: `${plural(lowCount, "item")} at or below the reorder level`,
      summary: `${plural(lowCount, "stock item")} ${lowCount === 1 ? "is" : "are"} at or below the reorder level` + (zero > 0 ? `, ${zero} with none left` : "") + ". Please review whether to reorder.",
      evidence: { count: lowCount, zero_stock_count: zero, items: (arr(feed.low_items) as Row[]).slice(0, 10).map((i) => ({ code: i.code, name: i.name, qty: n(i.qty), reorder_level: n(i.reorder_level), unit: i.unit })) },
    }));
  }
  if (sp.enabled) {
    const minObs = n(sp.threshold.min_observations), mult = n(sp.threshold.mad_multiplier), minRatio = n(sp.threshold.min_ratio);
    const found: Array<{ ratio: number; d: Detection }> = [];
    for (const it of arr(feed.spikes) as Row[]) {
      const weeks = arr(it.weeks).map((w) => Math.max(0, n(w)));   // returned stock nets off issues; a net below zero is not consumption
      if (weeks.length < 2) continue;
      const cur = weeks[0]!, hist = weeks.slice(1);
      if (hist.filter((w) => w > 0).length < minObs || cur <= 0) continue;
      const med = median(hist), sigma = madSigma(hist);
      const limit = sigma > 0 ? med + mult * sigma : med * minRatio;
      if (!(cur > limit) || med <= 0 || cur / med < minRatio) continue;
      const ratio = cur / med;
      found.push({ ratio, d: make(sp, {
        severity: base(sp, "attention"), signal_type: "early_warning", dedupe_key: `inventory.consumption_spike:${String(it.id)}`,
        title: `Issues of ${String(it.name)} are higher than in recent weeks`,
        summary: `${String(it.name)} issued this week (${cur} ${String(it.unit)}) is above its usual weekly level (about ${Math.round(med * 10) / 10} ${String(it.unit)}). Returns and adjustments are not counted. Please review whether this matches planned use.`,
        evidence: { item_code: it.code, item_name: it.name, unit: it.unit, this_week_qty: cur, typical_weekly_qty: Math.round(med * 100) / 100, weeks_with_issues: hist.filter((w) => w > 0).length, comparison: sigma > 0 ? "median_and_mad" : "median_ratio" },
      }) });
    }
    found.sort((a, b) => b.ratio - a.ratio);
    out.push(...found.slice(0, n(sp.threshold.max_items)).map((f) => f.d));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------------------------------------------------
export function scanLibrary(feed: Row, rules: Rules): Detection[] {
  const r = rules["library.overdue_loans"];
  if (!r.enabled) return [];
  const grace = n(r.threshold.grace_days), severe = n(r.threshold.severe_days);
  const overdue = arr(feed.overdue_days).map(n).filter((d) => d > grace);   // inside the grace period a loan is not overdue
  if (overdue.length < n(r.threshold.min_loans)) return [];
  const bucket = (lo: number, hi: number) => overdue.filter((d) => d >= lo && d <= hi).length;
  const oldest = Math.max(...overdue), sev = overdue.filter((d) => d >= severe).length;
  return [make(r, {
    severity: base(r, "attention"), signal_type: "observed_exception", dedupe_key: "library.overdue_loans",
    title: `${plural(overdue.length, "library loan")} past the due date`,
    summary: `${plural(overdue.length, "issued book")} ${overdue.length === 1 ? "is" : "are"} more than ${grace} days past the due date` + (sev > 0 ? `, ${sev} for ${severe} days or more` : "") + ". Returned, lost and damaged items are not counted. Please review reminders.",
    evidence: { count: overdue.length, grace_days: grace, oldest_days_overdue: oldest, severe_days: severe, severe_count: sev, buckets: { "1-7": bucket(grace + 1, 7), "8-14": bucket(8, 14), "15-29": bucket(15, 29), "30+": bucket(30, 100000) } },
  })];
}

// ---------------------------------------------------------------------------------------------------------------------
// Assets: maintenance that is overdue, contracts ending, handovers nobody acknowledged and assets marked missing are four different things.
// ---------------------------------------------------------------------------------------------------------------------
export function scanAssets(feed: Row, rules: Rules): Detection[] {
  const out: Detection[] = [];
  const m = rules["assets.maintenance_open"], amc = rules["assets.amc_expiring"], tr = rules["assets.unacknowledged_transfer"], miss = rules["assets.missing"];
  const open = arr(feed.open_maintenance_ages).map(n).filter((a) => a >= n(m.threshold.stale_after_days));
  if (m.enabled && open.length > 0) out.push(make(m, { severity: base(m, "attention"), signal_type: "observed_exception", dedupe_key: "assets.maintenance_open",
    title: `${plural(open.length, "maintenance job")} open for ${n(m.threshold.stale_after_days)} days or more`,
    summary: `${plural(open.length, "maintenance job")} ${open.length === 1 ? "has" : "have"} been open for ${n(m.threshold.stale_after_days)} days or more. Completed and cancelled jobs are not counted. Please review progress.`,
    evidence: { count: open.length, oldest_days_open: Math.max(...open), stale_after_days: n(m.threshold.stale_after_days) } }));
  const soon = arr(feed.amc_days).map(n).filter((d) => d <= n(amc.threshold.within_days));
  if (amc.enabled && soon.length > 0) out.push(make(amc, { severity: base(amc, "info"), signal_type: "early_warning", dedupe_key: "assets.amc_expiring",
    title: `${plural(soon.length, "service contract")} ending within ${n(amc.threshold.within_days)} days`,
    summary: `${plural(soon.length, "asset service contract")} end within ${n(amc.threshold.within_days)} days. Please review renewals.`, evidence: { count: soon.length, soonest_in_days: Math.min(...soon), within_days: n(amc.threshold.within_days) } }));
  const un = arr(feed.unacknowledged_transfer_ages).map(n).filter((d) => d >= n(tr.threshold.after_days));
  if (tr.enabled && un.length > 0) out.push(make(tr, { severity: base(tr, "attention"), signal_type: "observed_exception", dedupe_key: "assets.unacknowledged_transfer",
    title: `${plural(un.length, "asset handover")} not yet acknowledged`,
    summary: `${plural(un.length, "asset handover")} ${un.length === 1 ? "has" : "have"} not been acknowledged by the receiving custodian after ${n(tr.threshold.after_days)} days. Please review who holds ${un.length === 1 ? "it" : "them"}.`,
    evidence: { count: un.length, oldest_days_waiting: Math.max(...un), after_days: n(tr.threshold.after_days) } }));
  const missing = n(feed.missing_count);
  if (miss.enabled && missing > 0) out.push(make(miss, { severity: base(miss, "attention"), signal_type: "observed_exception", dedupe_key: "assets.missing",
    title: `${plural(missing, "asset")} marked as missing`, summary: `${plural(missing, "fixed asset")} ${missing === 1 ? "is" : "are"} marked as missing in the register. Please review whether a physical check is due.`, evidence: { count: missing } }));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Gate: hours and holidays come from the school's own settings; nothing here names a person.
// ---------------------------------------------------------------------------------------------------------------------
export function scanGate(feed: Row, rules: Rules, clock: ScanClock): Detection[] {
  const out: Detection[] = [];
  const v = rules["gate.visitors_after_closing"], p = rules["gate.pickup_pending"], l = rules["gate.late_pickup_pattern"];
  const now = istParts(clock.now);
  const closedDates = new Set(arr(feed.closed_dates).map(String));
  if (v.enabled) {
    const cutoff = toMinutes(v.threshold.closing_time) + n(v.threshold.grace_minutes);
    const stillIn = arr(feed.inside_since).filter((t) => { const s = istParts(new Date(String(t))); return s.date < now.date || (s.date === now.date && now.minutes >= cutoff && !closedDates.has(now.date) && now.isoWeekday !== 7); });
    if (stillIn.length > 0) out.push(make(v, { severity: base(v, "attention"), signal_type: "observed_exception", dedupe_key: "gate.visitors_after_closing",
      title: `${plural(stillIn.length, "visitor")} still signed in after closing time`,
      summary: `${plural(stillIn.length, "visitor")} ${stillIn.length === 1 ? "is" : "are"} still signed in after the closing time of ${String(v.threshold.closing_time)}. Please review whether sign-out was missed.`,
      evidence: { count: stillIn.length, closing_time: v.threshold.closing_time, grace_minutes: n(v.threshold.grace_minutes), evaluated_at: clock.now.toISOString() } }));
  }
  if (p.enabled) {
    const hours = n(p.threshold.max_pending_hours);
    const ages = arr(feed.pending_exit_since).map((t) => (clock.now.getTime() - new Date(String(t)).getTime()) / 3600_000).filter((h) => h >= hours);
    if (ages.length > 0) out.push(make(p, { severity: base(p, "attention"), signal_type: "observed_exception", dedupe_key: "gate.pickup_pending",
      title: `${plural(ages.length, "approved pickup")} not yet completed`,
      summary: `${plural(ages.length, "approved student pickup")} ${ages.length === 1 ? "has" : "have"} not been completed after ${hours} hours. Please review whether the pass is still needed.`,
      evidence: { count: ages.length, oldest_hours: Math.round(Math.max(...ages)), max_pending_hours: hours } }));
  }
  if (l.enabled) {
    const lateAfter = toMinutes(l.threshold.late_after);
    const late = arr(feed.exit_times).filter((t) => { const s = istParts(new Date(String(t))); return s.minutes >= lateAfter && s.isoWeekday !== 7 && !closedDates.has(s.date); });
    if (late.length >= n(l.threshold.min_late_exits)) out.push(make(l, { severity: base(l, "attention"), signal_type: "recurring_pattern", dedupe_key: "gate.late_pickup_pattern",
      title: `Frequent student pickups after ${String(l.threshold.late_after)}`,
      summary: `${late.length} student pickups in the last ${l.window_days} days happened after ${String(l.threshold.late_after)} on school days. Please review whether the pickup arrangements need attention.`,
      evidence: { late_exits: late.length, window_days: l.window_days, late_after: l.threshold.late_after, review_level: n(l.threshold.min_late_exits) } }));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Welfare: aggregate counts for groups large enough not to point at anyone. Nothing smaller is ever reported.
// ---------------------------------------------------------------------------------------------------------------------
export function scanWelfare(feed: Row, rules: Rules): Detection[] {
  const r = rules["welfare.visit_volume"];
  if (!r.enabled) return [];
  const minCohort = n(r.threshold.min_cohort), minVisits = n(r.threshold.min_visits), mult = n(r.threshold.increase_multiplier);
  const groups: Array<{ label: string; key: string; g: Row }> = [{ label: "the whole school", key: "school", g: (feed.all ?? {}) as Row }];
  for (const g of arr(feed.groups) as Row[]) groups.push({ label: String(g.label), key: `class:${String(g.label).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, g });
  const out: Detection[] = [];
  for (const { label, key, g } of groups) {
    const enrolled = n(g.enrolled), students = n(g.cur_students), visits = n(g.cur_visits), prevVisits = n(g.prev_visits), prevStudents = n(g.prev_students);
    // small cohorts are suppressed entirely: not reported, not counted, not hinted at
    if (enrolled < minCohort || students < minCohort || visits < minVisits) continue;
    if (visits < mult * Math.max(prevVisits, 1)) continue;
    const prevShown = prevStudents >= minCohort ? prevVisits : null;
    out.push(make(r, {
      severity: base(r, "attention"), signal_type: "early_warning", dedupe_key: `welfare.visit_volume:${key}`,
      title: `Infirmary visits for ${label} are above the previous period`,
      summary: `More infirmary visits were recorded for ${label} in the last ${r.window_days} days than in the period before. This is a prompt to review whether any follow-up is needed; it is not a finding about any individual.`,
      evidence: { group: label, window_days: r.window_days, visit_count: visits, previous_period_visit_count: prevShown, minimum_cohort: minCohort, reporting: "aggregate_only" },
    }));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Data quality: decides which domains may be assessed at all. A domain with no, stale or failed data is "not assessed", never "fine".
// ---------------------------------------------------------------------------------------------------------------------
export type DomainDataStatus = "fresh" | "stale" | "no_data" | "failed";
export interface DomainFreshness { status: DomainDataStatus; record_count: number; last_activity_at: string | null; age_days: number | null; stale_after_days: number; error?: string }

export function assessFreshness(feeds: Partial<Record<ScoredDomain, { feed?: Row; error?: string }>>, rules: Rules, clock: ScanClock): Record<ScoredDomain, DomainFreshness> {
  const stale = (rules["data_quality.freshness"].threshold.stale_after_days ?? {}) as Record<string, number>;
  const out = {} as Record<ScoredDomain, DomainFreshness>;
  for (const d of SCORED_DOMAINS) {
    const f = feeds[d], limit = n(stale[d]);
    if (!f || f.error || !f.feed) { out[d] = { status: "failed", record_count: 0, last_activity_at: null, age_days: null, stale_after_days: limit, error: f?.error ?? "no data returned" }; continue; }
    const count = n(f.feed.record_count), last = f.feed.last_activity_at ? String(f.feed.last_activity_at) : null;
    const ageMs = last ? clock.now.getTime() - new Date(last).getTime() : null, age = ageMs === null ? null : Math.floor(ageMs / 86_400_000);
    out[d] = count === 0 || !last ? { status: "no_data", record_count: count, last_activity_at: last, age_days: age, stale_after_days: limit }
      : { status: ageMs !== null && ageMs > limit * 86_400_000 ? "stale" : "fresh", record_count: count, last_activity_at: last, age_days: age, stale_after_days: limit };
  }
  return out;
}

export function scanDataQuality(fresh: Record<ScoredDomain, DomainFreshness>, rules: Rules): Detection[] {
  const r = rules["data_quality.freshness"];
  if (!r.enabled) return [];
  const out: Detection[] = [];
  for (const d of SCORED_DOMAINS) {
    const f = fresh[d];
    if (f.status === "fresh") continue;
    const label = d.replace("_", " ");
    const msg = {
      failed: { sev: "attention" as Severity, title: `The ${label} checks could not read their data`, summary: `The latest scan could not read the ${label} records, so this area was not assessed. Please review the data feed and run the scan again.` },
      stale: { sev: "attention" as Severity, title: `${label[0]!.toUpperCase()}${label.slice(1)} records have not been updated recently`, summary: `The most recent ${label} record is ${f.age_days} days old (the limit is ${f.stale_after_days}). This area is not assessed until fresh records exist.` },
      no_data: { sev: "info" as Severity, title: `No ${label} records yet`, summary: `There are no ${label} records, so this area is not assessed. An empty area is not treated as healthy.` },
    }[f.status];
    out.push(make(r, { severity: msg.sev, signal_type: "observed_exception", dedupe_key: `data_quality.${f.status}:${d}`, title: msg.title, summary: msg.summary,
      evidence: { area: d, data_status: f.status, record_count: f.record_count, age_days: f.age_days, stale_after_days: f.stale_after_days } }));
  }
  return out;
}

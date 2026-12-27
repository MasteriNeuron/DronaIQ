/**
 * Module 4 deterministic insights. Pure functions over the person-free feed returned by `fam_intel_feed` (migration 20261221000073).
 * No machine learning and no AI provider is involved, so there is nothing to fall back from: the same feed always yields the same insights.
 * Every insight states its evidence, a confidence level, the data window and its freshness. A rule whose data is too thin is reported as skipped
 * ("insufficient_data") and never produces an alert or a score. Insights are recommendations: each one names the approved workflow a person must use,
 * and nothing here changes a family record.
 */
import { istToday } from "@/lib/admin/format";
export type Severity = "info" | "attention" | "high";
export type Confidence = "high" | "medium" | "low";
type Row = Record<string, unknown>;

export interface Insight {
  contract: "family-insight.v1";
  rule_id: string; severity: Severity; confidence: Confidence; title: string; summary: string;
  evidence: Row; recommended_action: { text: string; api: string; requires_human_approval: true };
  source: "deterministic"; data_as_of: string; window_days: number; generated_at: string;
}
export interface Skipped { rule_id: string; reason: "insufficient_data" | "no_published_notice" | "stale_data"; detail: string }
export interface InsightRun { contract: "family-insights.v1"; generated_at: string; as_of: string; window_days: number; freshness: { last_activity_at: string | null; age_days: number | null; stale: boolean }; insights: Insight[]; skipped: Skipped[] }

export interface InsightThresholds {
  pending_days: number; min_cohort: number; low_coverage: number; very_low_coverage: number; expiry_wave_min: number; expiry_wave_pct: number; revocation_min: number;
  ack_min_sample: number; ack_overdue_share: number; denial_min_baseline_days: number; denial_min_window_decisions: number; denial_min_count: number; denial_mad_k: number;
  probe_unlinked: number; probe_denials: number; probe_students: number; stale_after_days: number;
}
export const DEFAULT_THRESHOLDS: InsightThresholds = {
  pending_days: 7, min_cohort: 20, low_coverage: 0.6, very_low_coverage: 0.3, expiry_wave_min: 10, expiry_wave_pct: 0.1, revocation_min: 5,
  ack_min_sample: 10, ack_overdue_share: 0.3, denial_min_baseline_days: 14, denial_min_window_decisions: 20, denial_min_count: 10, denial_mad_k: 3.5,
  probe_unlinked: 3, probe_denials: 5, probe_students: 3, stale_after_days: 90,
};

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rec = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const ORDER: Record<Severity, number> = { high: 0, attention: 1, info: 2 };

export function evaluateFamilyInsights(feed: Row, now: Date, th: InsightThresholds = DEFAULT_THRESHOLDS): InsightRun {
  const cov = rec(feed.coverage), links = rec(feed.links), acks = rec(feed.acks), portal = rec(feed.portal), pickup = rec(feed.pickup), custody = rec(feed.custody), cases = rec(feed.cases), dups = rec(feed.duplicates);
  const asOf = String(feed.as_of ?? istToday(now.getTime())), win = num(feed.window_days) || 7, gen = now.toISOString();
  const out: Insight[] = [], skipped: Skipped[] = [];
  const active = num(cov.active_students);
  const last = cov.last_activity_at ? new Date(String(cov.last_activity_at)) : null;
  const ageDays = last && !Number.isNaN(last.getTime()) ? Math.floor((now.getTime() - last.getTime()) / 86400000) : null;
  const freshness = { last_activity_at: last ? last.toISOString() : null, age_days: ageDays, stale: ageDays !== null && ageDays > th.stale_after_days };

  const add = (rule_id: string, severity: Severity, confidence: Confidence, title: string, summary: string, evidence: Row, text: string, api: string) =>
    out.push({ contract: "family-insight.v1", rule_id, severity, confidence, title, summary, evidence, recommended_action: { text, api, requires_human_approval: true }, source: "deterministic", data_as_of: asOf, window_days: win, generated_at: gen });
  const skip = (rule_id: string, reason: Skipped["reason"], detail: string) => skipped.push({ rule_id, reason, detail });

  // Nothing has ever been recorded: every rule would be reporting an empty school, not a problem.
  if (active === 0 || num(cov.links_total) === 0) {
    skip("family.*", "insufficient_data", active === 0 ? "No active students are recorded." : "No guardian links are recorded yet.");
    return { contract: "family-insights.v1", generated_at: gen, as_of: asOf, window_days: win, freshness, insights: [], skipped };
  }
  if (freshness.stale) add("family.stale_data", "info", "medium", "Family records have not changed for a long time", `The most recent change to family data was ${ageDays} days ago, so the other findings may not reflect today.`, { last_activity_at: freshness.last_activity_at, age_days: ageDays }, "Check that guardian details are being kept up to date.", "GET /api/v1/family/guardians/report");

  // 1. verification backlog
  const pendingOld = num(links.pending_over_7_days), oldest = num(links.pending_oldest_days);
  if (pendingOld >= 1) add("family.pending_verification_backlog", oldest >= 21 ? "high" : "attention", "high", "Guardian relationships are waiting for verification",
    `${pendingOld} guardian link${pendingOld === 1 ? " has" : "s have"} waited more than ${th.pending_days} days; the oldest has waited ${oldest} days. Those guardians have no access to their child's records until a second person verifies them.`,
    { pending_over_threshold: pendingOld, pending_total: num(links.pending), oldest_days: oldest }, "Review the pending requests and their evidence, then approve or reject each one.", "POST /api/v1/family/guardians/links/{id}/decision");

  // 2. children without a verified guardian / primary
  const noGuardian = num(links.students_without_verified_guardian), noPrimary = num(links.students_without_primary);
  if (noGuardian >= 1) add("family.children_without_guardian", "attention", "high", "Active students have no verified guardian",
    `${noGuardian} of ${active} active student${active === 1 ? "" : "s"} have no verified guardian, so no one can be contacted, give consent or collect them through the normal route.`,
    { students_without_verified_guardian: noGuardian, active_students: active }, "Add or verify a guardian for each child.", "POST /api/v1/family/guardians/links");
  if (noPrimary >= 1) add("family.children_without_primary", "info", "high", "Some children have a verified guardian but no primary guardian",
    `${noPrimary} student${noPrimary === 1 ? "" : "s"} have verified guardians but none is designated primary.`, { students_without_primary: noPrimary }, "Designate a primary guardian.", "POST /api/v1/family/guardians/links/{id}/designation");

  // 3-5. consent coverage, expiry and revocation (only for published notices; small cohorts are not scored)
  const notices = arr(feed.consent);
  if (notices.length === 0) skip("family.consent_coverage", "no_published_notice", "No consent notice is published, so there is nothing to measure.");
  for (const n of notices) {
    const purpose = String(n.purpose), covered = num(n.covered_students), expiring = num(n.expiring_in_window), revoked = num(n.revoked_in_window);
    if (String(n.scope_kind) === "standing") {
      if (active < th.min_cohort) skip(`family.consent_coverage:${purpose}`, "insufficient_data", `Only ${active} active students; at least ${th.min_cohort} are needed before coverage is scored.`);
      else {
        const cov_ = covered / active;
        if (cov_ < th.low_coverage) add(`family.consent_coverage:${purpose}`, cov_ < th.very_low_coverage ? "high" : "attention", "medium", `Few students have a current ${purpose} consent`,
          `${covered} of ${active} active students (${pct(cov_)}) have a current ${purpose} consent; ${num(n.pending_requests)} request${num(n.pending_requests) === 1 ? " is" : "s are"} still waiting for an answer. A missing consent is not a refusal: treat these children as not consented.`,
          { purpose, covered_students: covered, active_students: active, coverage: Number(cov_.toFixed(3)), pending_requests: num(n.pending_requests), expired_requests_in_window: num(n.expired_requests_in_window) }, "Send consent requests to the guardians who have not answered.", "POST /api/v1/family/guardians/consent-requests");
      }
    }
    if (expiring >= Math.max(th.expiry_wave_min, Math.ceil(covered * th.expiry_wave_pct))) add(`family.consent_expiry_wave:${purpose}`, "attention", "high", `Many ${purpose} consents expire soon`,
      `${expiring} ${purpose} consents expire within the next ${win} days. When they lapse the school must stop relying on them.`, { purpose, expiring_in_window: expiring, covered_students: covered }, "Request renewals before they lapse.", "POST /api/v1/family/guardians/consent-requests");
    if (revoked >= Math.max(th.revocation_min, Math.ceil(covered * th.expiry_wave_pct))) add(`family.consent_revocation_spike:${purpose}`, "attention", "medium", `Several ${purpose} consents were withdrawn`,
      `${revoked} ${purpose} consents were withdrawn in the last ${win} days. Withdrawals are already in force; this is a prompt to find out why.`, { purpose, revoked_in_window: revoked }, "Review the activity that prompted the withdrawals and how it was communicated.", "GET /api/v1/family/guardians/lists/consents");
  }

  // 6. acknowledgements
  const overdue = num(acks.overdue), awaiting = num(acks.awaiting), acked = num(acks.acknowledged_in_window), sample = overdue + awaiting + acked;
  if (overdue >= 1 && sample < th.ack_min_sample) skip("family.unacknowledged_notices", "insufficient_data", `Only ${sample} notices need an acknowledgement; at least ${th.ack_min_sample} are needed to judge a rate.`);
  else if (overdue >= 1 && overdue / sample >= th.ack_overdue_share) add("family.unacknowledged_notices", "attention", "medium", "Many notices have not been acknowledged in time",
    `${overdue} of ${sample} notices that needed an acknowledgement are overdue (${pct(overdue / sample)}).`, { overdue, awaiting, acknowledged_in_window: acked }, "Follow up with those guardians by another channel.", "GET /api/v1/family/guardians/lists/dispatches");

  // 7. portal denial spike versus the school's own baseline
  const baseline = (Array.isArray(portal.baseline_daily_denials) ? (portal.baseline_daily_denials as unknown[]).map(num) : []);
  const denied = num(portal.denied_in_window);
  if (num(cov.baseline_days_with_decisions) < th.denial_min_baseline_days || num(cov.decisions_in_window) < th.denial_min_window_decisions)
    skip("family.portal_denial_spike", "insufficient_data", `Needs at least ${th.denial_min_baseline_days} baseline days and ${th.denial_min_window_decisions} decisions in the window (have ${num(cov.baseline_days_with_decisions)} and ${num(cov.decisions_in_window)}).`);
  else {
    const med = median(baseline), mad = median(baseline.map((x) => Math.abs(x - med))), perDay = denied / win;
    const limit = Math.max(med + th.denial_mad_k * 1.4826 * mad, med * 2, 3);
    if (denied >= th.denial_min_count && perDay > limit) add("family.portal_denial_spike", "attention", "medium", "Parent portal access denials are above the usual level",
      `${denied} requests were refused in ${win} days (${perDay.toFixed(1)} a day) against a usual ${med.toFixed(1)} a day. This can mean a permission was removed by mistake or that someone is probing.`,
      { denied_in_window: denied, per_day: Number(perDay.toFixed(2)), baseline_median_per_day: med, baseline_mad: mad, threshold_per_day: Number(limit.toFixed(2)) }, "Look at the denial reasons in the access history.", "GET /api/v1/family/guardians/lists/access_log");
  }

  // 8. one guardian repeatedly asking for children they are not linked to
  for (const g of arr(portal.outlier_guardians)) {
    const unl = num(g.unlinked_attempts), den = num(g.denials), stu = num(g.distinct_students);
    if (unl >= th.probe_unlinked || (stu >= th.probe_students && den >= th.probe_denials)) add("family.guardian_probing", "high", unl >= th.probe_unlinked ? "high" : "medium", "A guardian account is repeatedly refused access to other children",
      `One guardian account was refused ${den} times across ${stu} children, ${unl} of them for children it is not linked to. Review before the account gets anything it should not have.`,
      { guardian_id: g.guardian_id, denials: den, distinct_students: stu, unlinked_attempts: unl }, "Review the account and contact the guardian; suspend the link if it is not legitimate.", "POST /api/v1/family/guardians/links/{id}/suspend");
  }

  // 9. refused pickups
  for (const s of arr(pickup.denied_students)) {
    const r = num(s.restricted_denials), d = num(s.denials);
    if (r >= 1) add("family.pickup_restricted_attempt", "high", "high", "A pickup was refused because of a restriction", `A pickup for one child was refused ${r} time${r === 1 ? "" : "s"} because of a custody restriction, hold or suspension. Confirm the front desk followed the plan.`,
      { student_id: s.student_id, restricted_denials: r, denials: d }, "Confirm with the gate team and review the child's protective plan.", "GET /api/v1/family/guardians/lists/access_log");
    else if (d >= 3) add("family.pickup_repeated_denials", "attention", "medium", "Pickups for one child were refused repeatedly", `A pickup for one child was refused ${d} times in ${win} days (for example expired authorisation or missing ID check).`,
      { student_id: s.student_id, denials: d }, "Check the child's authorised pickup list is current.", "POST /api/v1/family/guardians/students/{id}/pickup-persons");
  }

  // 10. custody orders
  if (num(custody.past_end_date_not_closed) >= 1) add("family.custody_past_end_date", "attention", "high", "Custody orders have passed their end date but still apply", `${num(custody.past_end_date_not_closed)} order${num(custody.past_end_date_not_closed) === 1 ? " is" : "s are"} past the recorded end date. Expired orders stop restricting access automatically, but the record should be closed.`,
    { past_end_date_not_closed: num(custody.past_end_date_not_closed) }, "Close the expired orders or record an extension as a new order.", "POST /api/v1/family/guardians/custody-orders/expire");
  if (num(custody.ending_within_30_days) >= 1) add("family.custody_ending_soon", "info", "high", "Custody orders end within 30 days", `${num(custody.ending_within_30_days)} order${num(custody.ending_within_30_days) === 1 ? "" : "s"} end in the next 30 days. Check whether a renewed order exists.`, { ending_within_30_days: num(custody.ending_within_30_days) }, "Ask the family for the renewed order.", "POST /api/v1/family/guardians/custody-orders");

  // 11. cases
  const stale = num(cases.open_over_14_days), holds = num(cases.holds_open), unack = num(cases.escalated_unacknowledged);
  if (stale >= 1) add("family.stale_cases", holds >= 1 ? "high" : "attention", "high", "Dispute or safeguarding cases are open for a long time", `${stale} case${stale === 1 ? " has" : "s have"} been open more than 14 days${holds >= 1 ? `, and ${holds} keep${holds === 1 ? "s" : ""} a protective hold in place` : ""}.`, { open_over_14_days: stale, holds_open: holds, open: num(cases.open) }, "Review each case and resolve it or record why it stays open.", "POST /api/v1/family/guardians/cases/{id}/resolve");
  if (unack >= 1) add("family.handoff_unacknowledged", "attention", "high", "Escalated cases have not been picked up by the specialist team", `${unack} escalated case${unack === 1 ? " is" : "s are"} waiting for the safeguarding team to acknowledge.`, { escalated_unacknowledged: unack }, "Confirm the safeguarding hand-off is connected and being worked.", "GET /api/v1/family/guardians/cases");

  // 12. duplicates
  if (num(dups.open_candidates) >= 1) add("family.duplicate_backlog", "info", "medium", "Possible duplicate guardians or households", `${num(dups.open_candidates)} possible duplicate${num(dups.open_candidates) === 1 ? "" : "s"} are waiting for review. Duplicates split a family's consent and notices across records.`, { open_candidates: num(dups.open_candidates) }, "Review each pair; merge or dismiss.", "POST /api/v1/family/guardians/merges");

  out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.rule_id.localeCompare(b.rule_id));
  return { contract: "family-insights.v1", generated_at: gen, as_of: asOf, window_days: win, freshness, insights: out, skipped };
}

/** The counts-only summary published to the shared intelligence platform: no evidence rows, no identifiers. */
export function summariseRun(run: InsightRun): Row {
  const by: Record<string, number> = {};
  for (const i of run.insights) by[i.rule_id.split(":")[0]!] = (by[i.rule_id.split(":")[0]!] ?? 0) + 1;
  return { window_days: run.window_days, insight_count: run.insights.length, high: run.insights.filter((i) => i.severity === "high").length, attention: run.insights.filter((i) => i.severity === "attention").length, by_rule: by, skipped: run.skipped.length, stale: run.freshness.stale };
}

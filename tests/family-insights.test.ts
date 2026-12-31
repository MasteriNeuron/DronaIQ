import { describe, expect, it } from "vitest";
import { evaluateFamilyInsights, summariseRun, DEFAULT_THRESHOLDS } from "@/lib/modules/family-guardian/insights";

const NOW = new Date("2026-12-19T10:00:00Z");
type Feed = Record<string, unknown>;
/** A healthy synthetic school: 100 students, everyone linked, consent well covered, nothing overdue. */
const healthy = (over: Feed = {}): Feed => ({
  as_of: "2026-12-19", window_days: 7,
  coverage: { active_students: 100, links_total: 180, last_activity_at: "2026-12-18T09:00:00Z", baseline_days_with_decisions: 28, decisions_in_window: 200 },
  links: { pending: 0, pending_over_7_days: 0, pending_oldest_days: 0, students_without_verified_guardian: 0, students_without_primary: 0 },
  consent: [{ purpose: "photo_media", scope_kind: "standing", covered_students: 90, pending_requests: 2, expiring_in_window: 1, revoked_in_window: 0, expired_requests_in_window: 0 }],
  acks: { overdue: 0, awaiting: 3, acknowledged_in_window: 40 },
  portal: { denied_in_window: 7, baseline_daily_denials: Array.from({ length: 28 }, (_, i) => (i % 3 === 0 ? 1 : 2)), outlier_guardians: [] },
  pickup: { denied_students: [] }, custody: { past_end_date_not_closed: 0, ending_within_30_days: 0 }, cases: { open_over_14_days: 0, holds_open: 0, escalated_unacknowledged: 0 }, duplicates: { open_candidates: 0 },
  ...over,
});
const ids = (f: Feed) => evaluateFamilyInsights(f, NOW).insights.map((i) => i.rule_id);

describe("family insights: accuracy", () => {
  it("a healthy school produces no insight at all (no false alerts)", () => { expect(ids(healthy())).toEqual([]); });
  it("reports the verification backlog with evidence, severity and a human-approval action", () => {
    const run = evaluateFamilyInsights(healthy({ links: { pending: 5, pending_over_7_days: 3, pending_oldest_days: 25, students_without_verified_guardian: 0, students_without_primary: 0 } }), NOW);
    const i = run.insights[0]!;
    expect(i.rule_id).toBe("family.pending_verification_backlog"); expect(i.severity).toBe("high"); expect(i.confidence).toBe("high");
    expect(i.evidence).toMatchObject({ pending_over_threshold: 3, oldest_days: 25 });
    expect(i.recommended_action.requires_human_approval).toBe(true); expect(i.source).toBe("deterministic");
    expect(i.generated_at).toBe(NOW.toISOString()); expect(i.data_as_of).toBeTruthy(); expect(i.window_days).toBe(7);
  });
  it("flags children without a guardian and low consent coverage, and says a missing consent is not a refusal", () => {
    const run = evaluateFamilyInsights(healthy({ links: { pending: 0, pending_over_7_days: 0, pending_oldest_days: 0, students_without_verified_guardian: 4, students_without_primary: 0 },
      consent: [{ purpose: "photo_media", scope_kind: "standing", covered_students: 20, pending_requests: 9, expiring_in_window: 0, revoked_in_window: 0, expired_requests_in_window: 0 }] }), NOW);
    expect(run.insights.map((i) => i.rule_id)).toEqual(expect.arrayContaining(["family.children_without_guardian", "family.consent_coverage:photo_media"]));
    const cov = run.insights.find((i) => i.rule_id === "family.consent_coverage:photo_media")!;
    expect(cov.severity).toBe("high"); expect(cov.summary).toContain("not a refusal");
  });
  it("flags a custody order that is past its end date, a restricted pickup and a probing account", () => {
    const f = healthy({ custody: { past_end_date_not_closed: 2, ending_within_30_days: 1 }, pickup: { denied_students: [{ student_id: "s1", restricted_denials: 1, denials: 1 }] },
      portal: { denied_in_window: 7, baseline_daily_denials: Array.from({ length: 28 }, () => 1), outlier_guardians: [{ guardian_id: "g1", unlinked_attempts: 4, denials: 6, distinct_students: 4 }] } });
    expect(ids(f)).toEqual(expect.arrayContaining(["family.custody_past_end_date", "family.custody_ending_soon", "family.pickup_restricted_attempt", "family.guardian_probing"]));
  });
  it("orders insights by severity and then by rule id, and the output is deterministic", () => {
    const f = healthy({ duplicates: { open_candidates: 3 }, cases: { open_over_14_days: 1, holds_open: 1, escalated_unacknowledged: 0 }, links: { pending: 1, pending_over_7_days: 1, pending_oldest_days: 9, students_without_verified_guardian: 0, students_without_primary: 2 } });
    const a = evaluateFamilyInsights(f, NOW), b = evaluateFamilyInsights(f, NOW);
    expect(a).toEqual(b);
    const sev = a.insights.map((i) => i.severity); expect(sev).toEqual([...sev].sort((x, y) => ({ high: 0, attention: 1, info: 2 }[x] - { high: 0, attention: 1, info: 2 }[y])));
  });
});

describe("family insights: data sufficiency and false alerts", () => {
  it("an empty school returns one skipped entry and no insight", () => {
    const run = evaluateFamilyInsights(healthy({ coverage: { active_students: 0, links_total: 0, last_activity_at: null } }), NOW);
    expect(run.insights).toEqual([]); expect(run.skipped).toEqual([expect.objectContaining({ rule_id: "family.*", reason: "insufficient_data" })]);
  });
  it("coverage is not scored for a small cohort, and with no published notice it is skipped", () => {
    const small = evaluateFamilyInsights(healthy({ coverage: { active_students: 12, links_total: 20, last_activity_at: "2026-12-18T09:00:00Z", baseline_days_with_decisions: 28, decisions_in_window: 200 },
      consent: [{ purpose: "photo_media", scope_kind: "standing", covered_students: 1, pending_requests: 0, expiring_in_window: 0, revoked_in_window: 0, expired_requests_in_window: 0 }] }), NOW);
    expect(small.insights).toEqual([]); expect(small.skipped[0]).toMatchObject({ reason: "insufficient_data" });
    const none = evaluateFamilyInsights(healthy({ consent: [] }), NOW);
    expect(none.skipped).toEqual([expect.objectContaining({ reason: "no_published_notice" })]);
  });
  it("a denial spike needs a baseline and enough decisions; a normal bump is not an alert", () => {
    const thin = evaluateFamilyInsights(healthy({ coverage: { active_students: 100, links_total: 180, last_activity_at: "2026-12-18T09:00:00Z", baseline_days_with_decisions: 5, decisions_in_window: 200 }, portal: { denied_in_window: 80, baseline_daily_denials: [1, 1, 1, 1, 1], outlier_guardians: [] } }), NOW);
    expect(thin.insights.map((i) => i.rule_id)).not.toContain("family.portal_denial_spike"); expect(thin.skipped.map((s) => s.rule_id)).toContain("family.portal_denial_spike");
    expect(ids(healthy({ portal: { denied_in_window: 14, baseline_daily_denials: Array.from({ length: 28 }, (_, i) => (i % 2 ? 1 : 3)), outlier_guardians: [] } }))).toEqual([]);
    expect(ids(healthy({ portal: { denied_in_window: 90, baseline_daily_denials: Array.from({ length: 28 }, (_, i) => (i % 2 ? 1 : 3)), outlier_guardians: [] } }))).toContain("family.portal_denial_spike");
  });
  it("acknowledgement rates need a minimum sample", () => {
    const small = evaluateFamilyInsights(healthy({ acks: { overdue: 3, awaiting: 1, acknowledged_in_window: 2 } }), NOW);
    expect(small.insights.map((i) => i.rule_id)).not.toContain("family.unacknowledged_notices");
    expect(ids(healthy({ acks: { overdue: 12, awaiting: 3, acknowledged_in_window: 15 } }))).toContain("family.unacknowledged_notices");
  });
  it("stale data is reported as stale and does not hide the rest", () => {
    const run = evaluateFamilyInsights(healthy({ coverage: { active_students: 100, links_total: 180, last_activity_at: "2026-06-01T00:00:00Z", baseline_days_with_decisions: 28, decisions_in_window: 200 } }), NOW);
    expect(run.freshness.stale).toBe(true); expect(run.insights.map((i) => i.rule_id)).toContain("family.stale_data");
  });
  it("tolerates a missing or malformed feed without throwing", () => {
    expect(() => evaluateFamilyInsights({}, NOW)).not.toThrow();
    expect(evaluateFamilyInsights({ coverage: "x", links: [], consent: "bad" }, NOW).insights).toEqual([]);
  });
  it("the published summary has counts only, no identifiers", () => {
    const run = evaluateFamilyInsights(healthy({ portal: { denied_in_window: 7, baseline_daily_denials: Array.from({ length: 28 }, () => 1), outlier_guardians: [{ guardian_id: "g-secret", unlinked_attempts: 4, denials: 6, distinct_students: 4 }] } }), NOW);
    const s = JSON.stringify(summariseRun(run)); expect(s).not.toContain("g-secret"); expect(summariseRun(run)).toMatchObject({ high: 1 });
    expect(DEFAULT_THRESHOLDS.min_cohort).toBe(20);
  });
});

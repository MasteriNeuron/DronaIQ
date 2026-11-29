import { describe, expect, it } from "vitest";
import {
  calculateCompetencyProgress, detectStudentGap, detectSectionGap, detectLearningGaps, recommendInterventions, evaluateInterventionOutcome, computeAcademicAnalytics,
  descriptorToPct, statusForMastery, confidenceFor, trendDelta, type EvidenceItem,
} from "@/lib/modules/academic-intelligence/engine";
import { processAcademicEvent } from "@/lib/modules/academic-intelligence/event-processor";
import { gradingJobInput, suggestionsInput, evidenceInput, interventionInput } from "@/lib/modules/academic-intelligence/service";
import { can } from "@/lib/auth/rbac";

const NOW = new Date("2026-12-01T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const LV = ["Beginning", "Developing", "Proficient", "Advanced"];
const ev = (type: EvidenceItem["evidence_type"], pct: number, d = 0, w = 1): EvidenceItem => ({ evidence_type: type, score_pct: pct, observed_at: daysAgo(d), reliability_weight: w });

describe("calculateCompetencyProgress", () => {
  it("is deterministic and explains itself", () => {
    const items = [ev("exam", 80, 2), ev("homework", 60, 10), ev("quiz", 70, 5), ev("class_activity", 90, 1)];
    const a = calculateCompetencyProgress(items, LV, { now: NOW }), b = calculateCompetencyProgress(items, LV, { now: NOW });
    expect(a).toEqual(b);
    expect(a.algorithm_version).toBe("v1_recency_weighted");
    const shares = (a.explanation_json.items as Array<{ share_pct: number }>).reduce((s, x) => s + x.share_pct, 0);
    expect(shares).toBeGreaterThan(99.9); expect(shares).toBeLessThan(100.1);
    expect(a.explanation_json).toMatchObject({ half_life_days: 30, distinct_evidence_types: 4 });
  });
  it("recent evidence counts more than old evidence", () => {
    const improving = calculateCompetencyProgress([ev("homework", 30, 90), ev("homework", 90, 1)], LV, { now: NOW });
    expect(improving.estimated_mastery_pct).toBeGreaterThan(75);
    const slipping = calculateCompetencyProgress([ev("homework", 90, 90), ev("homework", 30, 1)], LV, { now: NOW });
    expect(slipping.estimated_mastery_pct).toBeLessThan(45);
  });
  it("weights evidence kinds and reliability", () => {
    const exam = calculateCompetencyProgress([ev("exam", 100), ev("peer_feedback", 0)], LV, { now: NOW });
    expect(exam.estimated_mastery_pct).toBeCloseTo((100 * 1.4) / (1.4 + 0.5), 1);
    const reliable = calculateCompetencyProgress([ev("homework", 100, 0, 3), ev("homework", 0, 0, 1)], LV, { now: NOW });
    expect(reliable.estimated_mastery_pct).toBe(75);
  });
  it("falls back from descriptor level to a percentage, and skips evidence with no signal", () => {
    expect(descriptorToPct("Proficient", LV)).toBe(62.5);
    expect(descriptorToPct("proficient ", LV)).toBe(62.5);
    expect(descriptorToPct("Unknown", LV)).toBeNull();
    const r = calculateCompetencyProgress([{ evidence_type: "teacher_observation", descriptor_level: "Advanced", observed_at: daysAgo(0) }, { evidence_type: "exam", observed_at: daysAgo(0) }], LV, { now: NOW });
    expect(r.evidence_count).toBe(1); expect(r.estimated_mastery_pct).toBe(87.5);
  });
  it("confidence: one item is never high", () => {
    expect(confidenceFor(1, 1)).toBe("low"); expect(confidenceFor(3, 3)).toBe("medium"); expect(confidenceFor(4, 1)).toBe("medium"); expect(confidenceFor(4, 2)).toBe("high");
    expect(calculateCompetencyProgress([ev("exam", 95)], LV, { now: NOW }).confidence).toBe("low");
  });
  it("status bands", () => { expect([49.9, 50, 69.9, 70, 84.9, 85].map(statusForMastery)).toEqual(["needs_support", "developing", "developing", "secure", "secure", "exemplary"]); });
  it("empty evidence gives zero, low, no count", () => {
    expect(calculateCompetencyProgress([], LV, { now: NOW })).toMatchObject({ estimated_mastery_pct: 0, confidence: "low", evidence_count: 0 });
  });
});

describe("gap detection", () => {
  it("flags low mastery with the right type and severity", () => {
    expect(detectStudentGap({ mastery_pct: 60, evidence: [ev("exam", 60)], descriptor_levels: LV })).toBeNull();
    expect(detectStudentGap({ mastery_pct: 45, evidence: [], descriptor_levels: LV })).toMatchObject({ gap_type: "concept_gap", severity: "moderate" });
    expect(detectStudentGap({ mastery_pct: 30, evidence: [], descriptor_levels: LV })).toMatchObject({ severity: "priority" });
    expect(detectStudentGap({ mastery_pct: 45, evidence: [], descriptor_levels: LV, prerequisite_pct: 40 })?.gap_type).toBe("prerequisite_gap");
    expect(detectStudentGap({ mastery_pct: 45, evidence: [], descriptor_levels: LV, prerequisite_pct: 80 })?.gap_type).toBe("concept_gap");
    expect(detectStudentGap({ mastery_pct: 45, evidence: [], descriptor_levels: LV, previous_resolved_gaps: 1 })?.gap_type).toBe("recurring_struggle");
  });
  it("flags a declining student who is still above the line", () => {
    const slipping = [ev("quiz", 90, 40), ev("quiz", 85, 30), ev("quiz", 55, 5), ev("quiz", 50, 1)];
    expect(trendDelta(slipping, LV)).toBeLessThan(-15);
    expect(detectStudentGap({ mastery_pct: 60, evidence: slipping, descriptor_levels: LV })).toMatchObject({ severity: "watch" });
    expect(detectStudentGap({ mastery_pct: 80, evidence: slipping, descriptor_levels: LV })).toBeNull();
  });
  it("section gap needs 40% of at least three evaluated students", () => {
    const snap = (id: string, status: "needs_support" | "secure") => ({ student_id: id, mastery_pct: status === "secure" ? 80 : 30, status });
    expect(detectSectionGap([snap("a", "needs_support"), snap("b", "secure")])).toBeNull();
    expect(detectSectionGap([snap("a", "needs_support"), snap("b", "secure"), snap("c", "secure"), snap("d", "secure"), snap("e", "secure")])).toBeNull();
    expect(detectSectionGap([snap("a", "needs_support"), snap("b", "needs_support"), snap("c", "secure"), snap("d", "secure"), snap("e", "secure")])).toMatchObject({ severity: "moderate", affected_student_count: 2 });
    expect(detectSectionGap([snap("a", "needs_support"), snap("b", "needs_support"), snap("c", "needs_support"), snap("d", "secure")])).toMatchObject({ severity: "priority", affected_student_count: 3 });
    expect(detectLearningGaps({ student: { mastery_pct: 90, evidence: [], descriptor_levels: LV }, section: [] })).toEqual({ student_gap: null, section_gap: null });
  });
});

describe("interventions", () => {
  it("are always drafts waiting for a person", () => {
    const drafts = [
      ...recommendInterventions({ scope: "student", gap_type: "prerequisite_gap", severity: "priority", competency_title: "Fractions", student_ids: ["s1"], prerequisite_title: "Place value" }),
      ...recommendInterventions({ scope: "section", gap_type: "concept_gap", severity: "moderate", competency_title: "Fractions", student_ids: ["s1", "s2"] }),
    ];
    expect(drafts.length).toBe(3);
    for (const d of drafts) expect(d).toMatchObject({ status: "recommended", recommended_by_system: true });
    expect(drafts[0]!.title).toContain("Place value");
  });
  it("judges outcomes by the lift in mastery", () => {
    expect(evaluateInterventionOutcome(40, [ev("quiz", 75), ev("homework", 70)], LV, NOW)).toMatchObject({ outcome: "improved" });
    expect(evaluateInterventionOutcome(40, [ev("quiz", 46)], LV, NOW)).toMatchObject({ outcome: "partial", delta: 6 });
    expect(evaluateInterventionOutcome(40, [ev("quiz", 41)], LV, NOW)).toMatchObject({ outcome: "no_change" });
    expect(evaluateInterventionOutcome(40, [], LV, NOW)).toEqual({ outcome: "no_change", post_mastery_pct: null, delta: null });
    expect(evaluateInterventionOutcome(null, [ev("quiz", 90)], LV, NOW).outcome).toBe("no_change");
  });
});

describe("analytics", () => {
  it("builds the heatmap, distribution, gap and lift summaries", () => {
    const s = (sec: string, sub: string, pct: number, status: "needs_support" | "secure") => ({ student_id: Math.random().toString(), section_id: sec, section_label: sec, subject_id: sub, subject_name: sub, competency_id: "c", mastery_pct: pct, status });
    const r = computeAcademicAnalytics({
      snapshots: [s("6A", "Maths", 40, "needs_support"), s("6A", "Maths", 80, "secure"), s("6A", "Science", 90, "secure")],
      gaps: [{ status: "open", scope: "student", severity: "moderate" }, { status: "resolved", scope: "student", severity: "watch" }, { status: "resolved", scope: "section", severity: "watch" }],
      interventions: [{ status: "completed", baseline_mastery_pct: 40, post_mastery_pct: 70 }, { status: "completed", baseline_mastery_pct: 50, post_mastery_pct: 52 }, { status: "approved", baseline_mastery_pct: 30, post_mastery_pct: null }],
    });
    expect(r.heatmap).toEqual([{ section: "6A", subject: "Maths", average_mastery_pct: 60, snapshots: 2 }, { section: "6A", subject: "Science", average_mastery_pct: 90, snapshots: 1 }]);
    expect(r.mastery_distribution).toMatchObject({ needs_support: 1, secure: 2 });
    expect(r.gaps).toEqual({ open: 1, resolved: 2, resolution_rate_pct: 66.67 });
    expect(r.intervention_lift).toEqual({ completed_measured: 2, average_lift_pct_points: 16, improved: 1 });
  });
});

describe("event processor", () => {
  const map = [{ competency_id: "c1", weight: 2 }, { competency_id: "c2", weight: 1 }];
  it("turns a graded exam into one evidence row per mapped competency", () => {
    const r = processAcademicEvent({ type: "assessment.graded", student_id: "s", section_id: "sec", exam_schedule_id: "e", marks: 18, max_marks: 25, occurred_at: "2026-12-01T00:00:00Z" }, map);
    expect(r).toMatchObject({ action: "record_evidence" });
    if (r.action === "record_evidence") { expect(r.evidence.map((e) => [e.competency_id, e.score_pct, e.reliability_weight, e.evidence_type])).toEqual([["c1", 72, 2, "exam"], ["c2", 72, 1, "exam"]]); }
  });
  it("ignores what is not evidence", () => {
    expect(processAcademicEvent({ type: "assessment.graded", student_id: "s", section_id: "x", exam_schedule_id: "e", marks: 30, max_marks: 25, occurred_at: "t" }, map).action).toBe("ignore");
    expect(processAcademicEvent({ type: "assessment.graded", student_id: "s", section_id: "x", exam_schedule_id: "e", marks: 5, max_marks: 25, occurred_at: "t" }, []).action).toBe("ignore");
    expect(processAcademicEvent({ type: "homework.submitted", student_id: "s", section_id: "x", assignment_id: "h", on_time: true, occurred_at: "t" }, map).action).toBe("ignore");
  });
  it("discounts late homework and maps observation voices", () => {
    const hw = processAcademicEvent({ type: "homework.submitted", student_id: "s", section_id: "x", assignment_id: "h", on_time: false, score_pct: 80, occurred_at: "t" }, [{ competency_id: "c1", weight: 1 }]);
    if (hw.action === "record_evidence") expect(hw.evidence[0]!.reliability_weight).toBe(0.8);
    const ob = processAcademicEvent({ type: "observation.created", student_id: "s", section_id: "x", competency_id: "c", descriptor_level: "Proficient", voice: "peer", occurred_at: "t" }, []);
    if (ob.action === "record_evidence") expect(ob.evidence[0]).toMatchObject({ evidence_type: "peer_feedback", score_pct: null, descriptor_level: "Proficient" });
    expect(processAcademicEvent({ type: "intervention.completed", intervention_id: "i" }, [])).toEqual({ action: "evaluate_intervention", intervention_id: "i" });
  });
});

describe("input validation", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("grading jobs take internal keys only and exactly one source", () => {
    const base = { academic_session_id: id, section_id: id, student_id: id, exam_schedule_id: id, rubric_json: { q1: 5 } };
    expect(gradingJobInput.safeParse({ ...base, submission_storage_key: "tenant/answers/s1.pdf" }).success).toBe(true);
    for (const bad of ["https://evil.example/a.pdf", "../etc/passwd", "/abs/path.pdf", "a/../b.pdf", "file:///x"]) expect(gradingJobInput.safeParse({ ...base, submission_storage_key: bad }).success, bad).toBe(false);
    expect(gradingJobInput.safeParse({ ...base, homework_assignment_id: id, submission_storage_key: "a/b.pdf" }).success).toBe(false);
  });
  it("suggestions cannot exceed their max, evidence needs a signal, drafts are strict", () => {
    expect(suggestionsInput.safeParse([{ question_ref: "q1", suggested_marks: 6, max_marks: 5 }]).success).toBe(false);
    expect(suggestionsInput.safeParse([{ question_ref: "q1", suggested_marks: 4, max_marks: 5, confidence: 0.4 }]).success).toBe(true);
    expect(evidenceInput.safeParse({ academic_session_id: id, section_id: id, student_id: id, competency_id: id, evidence_type: "exam" }).success).toBe(false);
    expect(evidenceInput.safeParse({ academic_session_id: id, section_id: id, student_id: id, competency_id: id, evidence_type: "exam", score_pct: 101 }).success).toBe(false);
    expect(interventionInput.safeParse({ section_id: id, from_gap_id: id, recommended_by_system: false }).success).toBe(false);
  });
});

describe("permissions", () => {
  it("parents and students can never reach educator permissions", () => {
    for (const role of ["parent", "student"]) for (const p of ["academic_intel:read", "academic_intel:evidence_write", "academic_intel:interventions_manage", "academic_intel:grading_approve", "academic_intel:curriculum_manage"] as const) expect(can(role, p), `${role} ${p}`).toBe(false);
    expect(can("parent", "academic_intel:read_own_children")).toBe(true); expect(can("student", "academic_intel:read_self")).toBe(true);
    expect(can("teacher", "academic_intel:grading_approve")).toBe(true);
    for (const role of ["principal", "admin_staff", "super_admin", "trustee", "accountant"]) expect(can(role, "academic_intel:grading_approve"), role).toBe(false);
    expect(can("teacher", "academic_intel:curriculum_manage")).toBe(false); expect(can("admin_staff", "academic_intel:curriculum_manage")).toBe(true);
    expect(can("trustee", "academic_intel:read")).toBe(false);
  });
});

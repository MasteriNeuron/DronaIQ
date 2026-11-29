/**
 * Pure, deterministic academic-intelligence engines. No I/O and no clock reads: the caller passes `now`.
 * Every number the engine produces ships with an explanation so a teacher can see why a student sits where they do.
 */

export const ALGORITHM_VERSION = "v1_recency_weighted";
export const DEFAULT_HALF_LIFE_DAYS = 30;

export type EvidenceType = "exam" | "homework" | "quiz" | "class_activity" | "teacher_observation" | "self_reflection" | "peer_feedback" | "parent_feedback";
export type MasteryStatus = "needs_support" | "developing" | "secure" | "exemplary";
export type Confidence = "low" | "medium" | "high";

/** How much each kind of evidence counts. Formal assessment outranks reflection and third-party opinion. */
export const TYPE_MULTIPLIER: Readonly<Record<EvidenceType, number>> = {
  exam: 1.4, teacher_observation: 1.2, quiz: 1.1, homework: 1.0, class_activity: 0.9, parent_feedback: 0.6, self_reflection: 0.5, peer_feedback: 0.5,
};

export interface EvidenceItem {
  id?: string;
  evidence_type: EvidenceType;
  score_pct?: number | null;
  descriptor_level?: string | null;
  reliability_weight?: number;
  observed_at: string | Date;
}

const DAY_MS = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function statusForMastery(pct: number): MasteryStatus {
  return pct < 50 ? "needs_support" : pct < 70 ? "developing" : pct < 85 ? "secure" : "exemplary";
}

/** Levels run lowest to highest; a level maps to the middle of its band, so the lowest level is not a flat zero. */
export function descriptorToPct(level: string | null | undefined, levels: readonly string[]): number | null {
  if (!level || levels.length < 2) return null;
  const i = levels.findIndex((l) => l.trim().toLowerCase() === level.trim().toLowerCase());
  return i < 0 ? null : round2(((i + 0.5) / levels.length) * 100);
}

export function confidenceFor(count: number, distinctTypes: number): Confidence {
  if (count >= 4 && distinctTypes >= 2) return "high";
  if (count >= 2) return "medium";
  return "low";
}

export interface ProgressResult {
  estimated_mastery_pct: number;
  status: MasteryStatus;
  confidence: Confidence;
  evidence_count: number;
  algorithm_version: string;
  explanation_json: Record<string, unknown>;
}

export function calculateCompetencyProgress(
  evidence: readonly EvidenceItem[], descriptorLevels: readonly string[], opts: { now: Date; halfLifeDays?: number },
): ProgressResult {
  const half = opts.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
  const used: Array<{ id?: string; type: EvidenceType; pct: number; weight: number; age_days: number; via: "score" | "descriptor" }> = [];
  for (const e of evidence) {
    const direct = e.score_pct ?? null;
    const pct = direct ?? descriptorToPct(e.descriptor_level, descriptorLevels);
    if (pct === null || !Number.isFinite(pct)) continue;
    const age = Math.max(0, (opts.now.getTime() - new Date(e.observed_at).getTime()) / DAY_MS);
    const weight = TYPE_MULTIPLIER[e.evidence_type] * clamp(e.reliability_weight ?? 1, 0.01, 5) * Math.pow(0.5, age / half);
    used.push({ id: e.id, type: e.evidence_type, pct: clamp(pct, 0, 100), weight, age_days: round2(age), via: direct !== null ? "score" : "descriptor" });
  }
  const total = used.reduce((s, u) => s + u.weight, 0);
  const mastery = total > 0 ? round2(used.reduce((s, u) => s + u.pct * u.weight, 0) / total) : 0;
  const types = new Set(used.map((u) => u.type)).size;
  const confidence = confidenceFor(used.length, types);
  return {
    estimated_mastery_pct: mastery, status: statusForMastery(mastery), confidence, evidence_count: used.length, algorithm_version: ALGORITHM_VERSION,
    explanation_json: {
      method: "recency-weighted average", half_life_days: half, distinct_evidence_types: types,
      confidence_rule: "1 item = low; 2-3 = medium; 4+ across 2+ kinds = high",
      items: used.map((u) => ({ evidence_id: u.id ?? null, type: u.type, score_pct: u.pct, derived_from: u.via, age_days: u.age_days, share_pct: total > 0 ? round2((u.weight / total) * 100) : 0 })),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Gap detection (educator-only output)
// ---------------------------------------------------------------------------------------------------------------------------------
export type GapType = "concept_gap" | "prerequisite_gap" | "assessment_mismatch" | "recurring_struggle";
export type Severity = "watch" | "moderate" | "priority";
export interface GapDraft { gap_type: GapType; severity: Severity; affected_student_count?: number; evidence_summary_json: Record<string, unknown> }

export const GAP_MASTERY_BELOW = 50;
export const PREREQUISITE_BELOW = 55;
export const SECTION_GAP_SHARE = 0.4;
export const SECTION_GAP_MIN_STUDENTS = 3;

/** Average of the most recent scores versus the ones before them. Negative means slipping. */
export function trendDelta(evidence: readonly EvidenceItem[], descriptorLevels: readonly string[]): number | null {
  const pts = [...evidence].map((e) => ({ t: new Date(e.observed_at).getTime(), p: e.score_pct ?? descriptorToPct(e.descriptor_level, descriptorLevels) }))
    .filter((x): x is { t: number; p: number } => x.p !== null).sort((a, b) => a.t - b.t);
  if (pts.length < 3) return null;
  const k = Math.floor(pts.length / 2);
  const avg = (a: typeof pts) => a.reduce((s, x) => s + x.p, 0) / a.length;
  return round2(avg(pts.slice(k)) - avg(pts.slice(0, k)));
}

export interface StudentGapInput {
  mastery_pct: number; evidence: readonly EvidenceItem[]; descriptor_levels: readonly string[];
  prerequisite_pct?: number | null; previous_resolved_gaps?: number;
}

export function detectStudentGap(i: StudentGapInput): GapDraft | null {
  const delta = trendDelta(i.evidence, i.descriptor_levels);
  const declining = delta !== null && delta <= -15 && i.mastery_pct < 70;
  if (i.mastery_pct >= GAP_MASTERY_BELOW && !declining) return null;
  const prereqWeak = i.prerequisite_pct != null && i.prerequisite_pct < PREREQUISITE_BELOW;
  const gap_type: GapType = prereqWeak ? "prerequisite_gap" : (i.previous_resolved_gaps ?? 0) > 0 ? "recurring_struggle" : "concept_gap";
  const severity: Severity = i.mastery_pct < 35 ? "priority" : i.mastery_pct < GAP_MASTERY_BELOW ? "moderate" : "watch";
  return {
    gap_type, severity,
    evidence_summary_json: { mastery_pct: i.mastery_pct, trend_delta: delta, declining, prerequisite_pct: i.prerequisite_pct ?? null, evidence_count: i.evidence.length, reason: prereqWeak ? "foundation topic is also weak" : declining ? "recent results are lower than earlier ones" : "mastery is below the support threshold" },
  };
}

export interface SectionSnapshot { student_id: string; mastery_pct: number; status: MasteryStatus }

export function detectSectionGap(snapshots: readonly SectionSnapshot[]): GapDraft | null {
  const evaluated = snapshots.length;
  if (evaluated < SECTION_GAP_MIN_STUDENTS) return null;
  const needing = snapshots.filter((s) => s.status === "needs_support").length;
  const share = needing / evaluated;
  if (share < SECTION_GAP_SHARE) return null;
  return {
    gap_type: "concept_gap", severity: share >= 0.6 ? "priority" : "moderate", affected_student_count: needing,
    evidence_summary_json: { evaluated_students: evaluated, needing_support: needing, share_pct: round2(share * 100), average_mastery_pct: round2(snapshots.reduce((s, x) => s + x.mastery_pct, 0) / evaluated) },
  };
}

export function detectLearningGaps(i: { student: StudentGapInput; section: readonly SectionSnapshot[] }) {
  return { student_gap: detectStudentGap(i.student), section_gap: detectSectionGap(i.section) };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Interventions (always drafts that a person approves)
// ---------------------------------------------------------------------------------------------------------------------------------
export type InterventionType = "targeted_worksheet" | "revision_session" | "small_group" | "one_on_one" | "peer_pairing" | "parent_sync";
export interface InterventionDraft {
  intervention_type: InterventionType; title: string; action_plan: string; status: "recommended"; recommended_by_system: true; student_ids: string[];
}

export function recommendInterventions(i: {
  scope: "student" | "section"; gap_type: GapType; severity: Severity; competency_title: string; student_ids: string[]; prerequisite_title?: string | null;
}): InterventionDraft[] {
  const base = { status: "recommended", recommended_by_system: true, student_ids: i.student_ids } as const;
  const t = i.competency_title;
  if (i.scope === "section") {
    return [{ ...base, intervention_type: "revision_session", title: `Whole-class revisit: ${t}`, action_plan: `Many students are finding "${t}" difficult. Re-teach the core idea with a fresh example, then check understanding with a short low-stakes quiz.` }];
  }
  const out: InterventionDraft[] = [];
  if (i.gap_type === "prerequisite_gap") {
    out.push({ ...base, intervention_type: "targeted_worksheet", title: `Rebuild foundation: ${i.prerequisite_title ?? "prerequisite topic"}`, action_plan: `Revisit "${i.prerequisite_title ?? "the prerequisite topic"}" with a short worksheet before returning to "${t}".` });
  } else if (i.gap_type === "recurring_struggle") {
    out.push({ ...base, intervention_type: "one_on_one", title: `One-to-one check-in: ${t}`, action_plan: `This difficulty has come back after an earlier fix. Sit with the student to find which step breaks down, and agree one small goal for the week.` });
  } else {
    out.push({ ...base, intervention_type: "small_group", title: `Small-group practice: ${t}`, action_plan: `Work through two or three guided examples of "${t}" in a small group, then let the student try one alone.` });
  }
  if (i.severity === "priority") out.push({ ...base, intervention_type: "peer_pairing", title: `Peer pairing: ${t}`, action_plan: `Pair with a confident classmate for short practice rounds. Keep it supportive and private.` });
  return out;
}

export interface InterventionOutcome { outcome: "improved" | "partial" | "no_change"; post_mastery_pct: number | null; delta: number | null }
export const IMPROVED_BY = 10;
export const PARTIAL_BY = 3;
export const RESOLVED_AT_OR_ABOVE = 60;

export function evaluateInterventionOutcome(baselinePct: number | null, postEvidence: readonly EvidenceItem[], descriptorLevels: readonly string[] = [], now: Date = new Date()): InterventionOutcome {
  const post = calculateCompetencyProgress(postEvidence, descriptorLevels, { now });
  if (post.evidence_count === 0 || baselinePct === null) return { outcome: "no_change", post_mastery_pct: post.evidence_count === 0 ? null : post.estimated_mastery_pct, delta: null };
  const delta = round2(post.estimated_mastery_pct - baselinePct);
  return { outcome: delta >= IMPROVED_BY ? "improved" : delta >= PARTIAL_BY ? "partial" : "no_change", post_mastery_pct: post.estimated_mastery_pct, delta };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------------------------------------------------------------
export interface AnalyticsInput {
  snapshots: Array<{ student_id: string; section_id: string; section_label: string; subject_id: string; subject_name: string; competency_id: string; mastery_pct: number; status: MasteryStatus }>;
  gaps: Array<{ status: string; scope: string; severity: string }>;
  interventions: Array<{ status: string; baseline_mastery_pct: number | null; post_mastery_pct: number | null }>;
}

export function computeAcademicAnalytics(d: AnalyticsInput) {
  const cell = new Map<string, { section_label: string; subject_name: string; sum: number; n: number }>();
  for (const s of d.snapshots) {
    const k = `${s.section_id}|${s.subject_id}`;
    const c = cell.get(k) ?? { section_label: s.section_label, subject_name: s.subject_name, sum: 0, n: 0 };
    c.sum += s.mastery_pct; c.n += 1; cell.set(k, c);
  }
  const distribution: Record<MasteryStatus, number> = { needs_support: 0, developing: 0, secure: 0, exemplary: 0 };
  for (const s of d.snapshots) distribution[s.status] += 1;
  const open = d.gaps.filter((g) => ["open", "acknowledged", "in_intervention"].includes(g.status)).length;
  const resolved = d.gaps.filter((g) => g.status === "resolved").length;
  const done = d.interventions.filter((i) => i.status === "completed" && i.baseline_mastery_pct !== null && i.post_mastery_pct !== null);
  const lifts = done.map((i) => (i.post_mastery_pct as number) - (i.baseline_mastery_pct as number));
  return {
    heatmap: [...cell.values()].map((c) => ({ section: c.section_label, subject: c.subject_name, average_mastery_pct: round2(c.sum / c.n), snapshots: c.n })).sort((a, b) => a.section.localeCompare(b.section) || a.subject.localeCompare(b.subject)),
    mastery_distribution: distribution,
    gaps: { open, resolved, resolution_rate_pct: open + resolved > 0 ? round2((resolved / (open + resolved)) * 100) : null },
    intervention_lift: { completed_measured: done.length, average_lift_pct_points: lifts.length ? round2(lifts.reduce((a, b) => a + b, 0) / lifts.length) : null, improved: lifts.filter((l) => l >= IMPROVED_BY).length },
  };
}

import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { isValidStorageKey } from "../homework/engine";
import { uuid } from "../common";
import type { TenantContext } from "@/lib/auth/rbac";
import {
  calculateCompetencyProgress, detectLearningGaps, evaluateInterventionOutcome, recommendInterventions, computeAcademicAnalytics,
  RESOLVED_AT_OR_ABOVE, type EvidenceItem, type AnalyticsInput,
} from "./engine";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

const domain = z.enum(["academic", "cognitive", "social_emotional", "physical", "creative_cultural"]);
const text = (max: number) => z.string().trim().min(1).max(max);
const levels = z.array(z.string().trim().min(1).max(60)).min(2).max(10).refine((a) => new Set(a.map((x) => x.toLowerCase())).size === a.length, "levels must be distinct");

export const frameworkInput = z.object({ name: text(200), board_code: text(40), version_label: text(40), metadata_json: z.record(z.string(), z.unknown()).default({}) }).strict();
export const chapterInput = z.object({
  framework_id: uuid, class_id: uuid, subject_id: uuid, chapter_no: z.number().int().min(1).max(500), title: text(200), title_hi: text(200).optional(), sort_order: z.number().int().min(0).max(1000).default(0),
}).strict();
export const topicInput = z.object({
  chapter_id: uuid, topic_code: text(40), title: text(200), title_hi: text(200).optional(), prerequisite_topic_id: uuid.optional(), sort_order: z.number().int().min(0).max(1000).default(0),
}).strict();
export const curriculumInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("framework"), data: frameworkInput }).strict(),
  z.object({ kind: z.literal("chapter"), data: chapterInput }).strict(),
  z.object({ kind: z.literal("topic"), data: topicInput }).strict(),
]);

export const competencyInput = z.object({
  framework_id: uuid, class_id: uuid, subject_id: uuid, topic_id: uuid.optional(), code: text(40), title: text(200), title_hi: text(200).optional(), description: text(1000).optional(),
  domain: domain.default("academic"), bloom_level: z.enum(["remember", "understand", "apply", "analyze", "evaluate", "create"]).default("understand"), descriptor_levels_json: levels,
}).strict();
export const mappingInput = z.object({
  source_type: z.enum(["exam_schedule", "homework_assignment", "quiz", "class_activity"]), source_id: uuid, question_ref: text(60).default("overall"), competency_id: uuid,
  weight: z.number().gt(0).max(10).default(1), difficulty: z.enum(["easy", "medium", "hard"]).default("medium"), max_marks: z.number().positive().max(1000).optional(),
}).strict();

export const evidenceInput = z.object({
  academic_session_id: uuid, section_id: uuid, student_id: uuid, competency_id: uuid,
  evidence_type: z.enum(["exam", "homework", "quiz", "class_activity", "teacher_observation", "self_reflection", "peer_feedback", "parent_feedback"]),
  source_id: uuid.optional(), score_pct: z.number().min(0).max(100).optional(), descriptor_level: text(60).optional(),
  reliability_weight: z.number().gt(0).max(5).default(1), observed_at: z.iso.datetime({ offset: true }).optional(), notes: text(2000).optional(),
}).strict().refine((v) => v.score_pct !== undefined || v.descriptor_level !== undefined, { message: "give a score_pct or a descriptor_level" });

export const observationInput = z.object({
  academic_session_id: uuid, section_id: uuid, student_id: uuid, competency_id: uuid.optional(), domain, voice: z.enum(["teacher", "self", "peer", "parent"]).default("teacher"),
  descriptor_level: text(60), observation_text: text(2000), is_published_to_parent: z.boolean().default(false), observed_at: z.iso.datetime({ offset: true }).optional(),
}).strict();

export const publishInput = z.object({
  kind: z.enum(["snapshots", "observations"]), academic_session_id: uuid, section_id: uuid, student_id: uuid.optional(), observation_id: uuid.optional(), publish: z.boolean().default(true),
}).strict();

const interventionType = z.enum(["targeted_worksheet", "revision_session", "small_group", "one_on_one", "peer_pairing", "parent_sync"]);
export const interventionInput = z.union([
  z.object({
    academic_session_id: uuid, section_id: uuid, competency_id: uuid, gap_detection_id: uuid.optional(), student_ids: z.array(uuid).min(1).max(60), intervention_type: interventionType,
    title: text(200), action_plan: text(4000), due_on: z.iso.date().optional(),
  }).strict(),
  // Ask the engine for draft suggestions for a gap. Drafts wait for a teacher's approval.
  z.object({ section_id: uuid, from_gap_id: uuid, academic_session_id: uuid.optional() }).strict(),
]);
export const completeInput = z.object({ outcome_summary: text(2000).optional() }).strict();

export const gradingJobInput = z.object({
  academic_session_id: uuid, section_id: uuid, student_id: uuid, exam_schedule_id: uuid.optional(), homework_assignment_id: uuid.optional(),
  submission_storage_key: z.string().trim().min(3).max(500).refine(isValidStorageKey, "must be an internal object key (no URL, no path traversal)"),
  rubric_json: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]), provider_name: text(60).optional(),
}).strict().refine((v) => (v.exam_schedule_id ? 1 : 0) + (v.homework_assignment_id ? 1 : 0) === 1, { message: "give exactly one of exam_schedule_id or homework_assignment_id" });

export const suggestionsInput = z.array(z.object({
  question_ref: text(60), extracted_text: z.string().max(10000).optional(), suggested_marks: z.number().min(0), max_marks: z.number().gt(0), confidence: z.number().min(0).max(1).optional(),
  is_uncertain: z.boolean().optional(), suggested_feedback: z.string().max(2000).optional(), rubric_breakdown_json: z.array(z.unknown()).optional(),
}).strict().refine((s) => s.suggested_marks <= s.max_marks, { message: "suggested_marks cannot exceed max_marks" })).min(1).max(100);

export const approvalInput = z.object({
  decision: z.enum(["approve", "reject"]),
  edits: z.array(z.object({ question_ref: text(60), final_marks: z.number().min(0), final_feedback: z.string().max(2000).optional() }).strict()).max(100).default([]),
  review_note: z.string().trim().max(1000).optional(),
}).strict();

const strip = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function createAcademicIntelligenceService(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  const base = (c: Ctx) => ({ p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role });

  const recordEvidence = async (c: Ctx, raw: unknown) => {
    const i = evidenceInput.parse(raw);
    const at = i.observed_at ?? now().toISOString();
    const ctx = await call<{
      competency: { descriptor_levels_json: string[] }; evidence: EvidenceItem[]; section_snapshots: Array<{ student_id: string; mastery_pct: number; status: never }>;
      prerequisite_by_student: Record<string, number>; previous_resolved_gaps: number;
    }>(db, "acad_gap_context", { ...base(c), p_session_id: i.academic_session_id, p_section_id: i.section_id, p_student_id: i.student_id, p_competency_id: i.competency_id });
    const lv = ctx.competency.descriptor_levels_json;
    const fresh: EvidenceItem = { evidence_type: i.evidence_type, score_pct: i.score_pct ?? null, descriptor_level: i.descriptor_level ?? null, reliability_weight: i.reliability_weight, observed_at: at };
    const snapshot = calculateCompetencyProgress([...ctx.evidence, fresh], lv, { now: now() });
    // The section view with this student's new number swapped in.
    const section = [...ctx.section_snapshots.filter((s) => s.student_id !== i.student_id), { student_id: i.student_id, mastery_pct: snapshot.estimated_mastery_pct, status: snapshot.status }];
    const gaps = detectLearningGaps({
      student: { mastery_pct: snapshot.estimated_mastery_pct, evidence: [...ctx.evidence, fresh], descriptor_levels: lv, prerequisite_pct: ctx.prerequisite_by_student?.[i.student_id] ?? null, previous_resolved_gaps: ctx.previous_resolved_gaps },
      section,
    });
    return call<{ evidence_id: string; snapshot: Row; gaps: Row[] }>(db, "acad_commit_evidence", {
      ...base(c),
      p_data: { academic_session_id: i.academic_session_id, section_id: i.section_id, student_id: i.student_id, competency_id: i.competency_id,
        evidence: strip({ evidence_type: i.evidence_type, source_id: i.source_id, score_pct: i.score_pct, descriptor_level: i.descriptor_level, reliability_weight: i.reliability_weight, observed_at: at, notes: i.notes }),
        snapshot, student_gap: gaps.student_gap, section_gap: gaps.section_gap },
    });
  };

  return {
    curriculum: {
      upsert: async (c: Ctx, raw: unknown) => { const i = curriculumInput.parse(raw); return call<Row>(db, "acad_curriculum_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_kind: i.kind, p_data: strip(i.data) }); },
      list: async (c: Ctx, kind: string, filters: Record<string, string> = {}, page = { limit: 100, offset: 0 }) =>
        call<{ total: number; items: Row[] }>(db, "acad_curriculum_list", { p_tenant_id: c.tenantId, p_kind: kind, p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
    },
    competencies: {
      create: async (c: Ctx, raw: unknown) => call<Row>(db, "acad_curriculum_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_kind: "competency", p_data: strip(competencyInput.parse(raw)) }),
      list: async (c: Ctx, filters: Record<string, string> = {}, page = { limit: 100, offset: 0 }) =>
        call<{ total: number; items: Row[] }>(db, "acad_curriculum_list", { p_tenant_id: c.tenantId, p_kind: "competency", p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
    },
    mapAssessment: async (c: Ctx, raw: unknown) => call<Row>(db, "acad_curriculum_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_kind: "mapping", p_data: strip(mappingInput.parse(raw)) }),
    recordEvidence,
    studentCompetencies: async (c: Ctx, studentId: string, sessionId?: string) =>
      call<Row>(db, "acad_student_competencies", { ...base(c), p_student_id: studentId, p_session_id: sessionId ?? null }),
    recordObservation: async (c: Ctx, raw: unknown) => call<Row>(db, "acad_record_observation", { ...base(c), p_data: strip(observationInput.parse(raw)) }),
    publish: async (c: Ctx, raw: unknown) => call<Row>(db, "acad_publish", { ...base(c), p_data: strip(publishInput.parse(raw)) }),
    classGaps: async (c: Ctx, sectionId: string, sessionId?: string) => call<Row>(db, "acad_class_gaps", { ...base(c), p_section_id: sectionId, p_session_id: sessionId ?? null }),

    interventions: {
      list: async (c: Ctx, filters: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => call<{ items: Row[] }>(db, "acad_interventions_list", { ...base(c), p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
      create: async (c: Ctx, raw: unknown) => {
        const i = interventionInput.parse(raw);
        if (!("from_gap_id" in i)) return call<Row>(db, "acad_intervention_create", { ...base(c), p_data: strip({ ...i, recommended_by_system: false }) });
        const view = await call<{ academic_session_id: string; gaps: Array<{ id: string; scope: string; student_id: string | null; competency_id: string; competency_title: string; gap_type: never; severity: never; prerequisite_topic_title: string | null }> }>(
          db, "acad_class_gaps", { ...base(c), p_section_id: i.section_id, p_session_id: i.academic_session_id ?? null });
        const gap = view.gaps.find((g) => g.id === i.from_gap_id);
        if (!gap) throw Object.assign(new Error("gap not found"), { code: "P0404", name: "RpcError", fn: "acad_class_gaps" });
        const roster = gap.scope === "student" && gap.student_id ? [gap.student_id] : [];
        const students = roster.length ? roster : await sectionStudentIds(db, c, i.section_id, view.academic_session_id, gap.competency_id);
        const drafts = recommendInterventions({ scope: gap.scope as "student" | "section", gap_type: gap.gap_type, severity: gap.severity, competency_title: gap.competency_title, student_ids: students, prerequisite_title: gap.prerequisite_topic_title });
        const created: Row[] = [];
        for (const d of drafts) created.push(await call<Row>(db, "acad_intervention_create", { ...base(c), p_data: { academic_session_id: view.academic_session_id, section_id: i.section_id, competency_id: gap.competency_id, gap_detection_id: gap.id, student_ids: d.student_ids, intervention_type: d.intervention_type, title: d.title, action_plan: d.action_plan, recommended_by_system: true } }));
        return { drafts: created };
      },
      approve: async (c: Ctx, id: string) => call<Row>(db, "acad_intervention_decide", { ...base(c), p_id: id, p_decision: "approve" }),
      dismiss: async (c: Ctx, id: string) => call<Row>(db, "acad_intervention_decide", { ...base(c), p_id: id, p_decision: "dismiss" }),
      complete: async (c: Ctx, id: string, raw: unknown) => {
        const i = completeInput.parse(raw ?? {});
        const ev = await call<{ intervention: { baseline_mastery_pct: number | null }; descriptor_levels_json: string[]; evidence: EvidenceItem[] }>(db, "acad_intervention_evidence", { ...base(c), p_id: id });
        const out = evaluateInterventionOutcome(ev.intervention.baseline_mastery_pct === null ? null : Number(ev.intervention.baseline_mastery_pct), ev.evidence, ev.descriptor_levels_json, now());
        const resolve = out.outcome === "improved" && (out.post_mastery_pct ?? 0) >= RESOLVED_AT_OR_ABOVE;
        const row = await call<Row>(db, "acad_intervention_complete", { ...base(c), p_id: id, p_post_mastery_pct: out.post_mastery_pct, p_outcome_summary: i.outcome_summary ?? `Outcome: ${out.outcome}`, p_resolve_gap: resolve });
        return { intervention: row, outcome: out.outcome, delta: out.delta, gap_resolved: resolve };
      },
    },

    analytics: async (c: Ctx, q: { academic_session_id?: string; section_id?: string; subject_id?: string } = {}) => {
      const raw = await call<AnalyticsInput & { academic_session_id: string }>(db, "acad_analytics_data", { ...base(c), p_session_id: q.academic_session_id ?? null, p_section_id: q.section_id ?? null, p_subject_id: q.subject_id ?? null });
      return { academic_session_id: raw.academic_session_id, ...computeAcademicAnalytics(raw) };
    },

    grading: {
      create: async (c: Ctx, raw: unknown) => call<Row>(db, "acad_grading_create", { ...base(c), p_data: strip(gradingJobInput.parse(raw)) }),
      /** Entry point for the (future) AI provider. Suggestions are drafts only. */
      attachSuggestions: async (c: Ctx, jobId: string, raw: unknown) => call<Row>(db, "acad_grading_attach", { ...base(c), p_job_id: jobId, p_suggestions: suggestionsInput.parse(raw).map(strip) }),
      get: async (c: Ctx, id: string) => call<Row>(db, "acad_grading_get", { ...base(c), p_job_id: id }),
      list: async (c: Ctx, filters: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => call<{ items: Row[] }>(db, "acad_grading_list", { ...base(c), p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
      approve: async (c: Ctx, id: string, raw: unknown) => {
        const i = approvalInput.parse(raw);
        return call<Row>(db, "acad_grading_approve", { ...base(c), p_job_id: id, p_decision: i.decision, p_edits: i.edits.map(strip), p_note: i.review_note ?? null });
      },
    },
  };
}

/** Roster of a section for a section-wide draft. Read through the same gap-scoped RPC family so access rules stay in the database. */
async function sectionStudentIds(db: Rpc, c: Ctx, sectionId: string, sessionId: string, competencyId: string): Promise<string[]> {
  const r = await call<{ student_ids: string[] }>(db, "acad_section_roster", { p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_section_id: sectionId, p_session_id: sessionId, p_competency_id: competencyId });
  return r.student_ids;
}

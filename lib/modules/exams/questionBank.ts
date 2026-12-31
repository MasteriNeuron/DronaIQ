import { call } from "@/lib/db/rpc";
import { z } from "zod";
import { can } from "@/lib/auth/rbac";
import { need, run, type LedgerActor, type LedgerDb } from "./ledger";

/** Module 9 question bank, blueprints and paper service over the migration 20261219000052 functions. Deep content validation is the database's. */
const uuid = z.string().uuid();
const TYPES = ["mcq", "msq", "true_false", "numerical", "short_answer", "long_answer", "fill_blank", "match_following"] as const;
const payload = z.object({
  question_type: z.enum(TYPES), body: z.object({ text: z.string().min(1).max(8000), math: z.array(z.object({ id: z.string(), format: z.literal("latex"), source: z.string().min(1).max(2000) })).max(20).optional() }),
  options: z.union([z.array(z.object({ key: z.string(), text: z.string() })).max(8), z.object({ left: z.array(z.object({ key: z.string(), text: z.string() })), right: z.array(z.object({ key: z.string(), text: z.string() })) })]).nullable().optional(),
  answer: z.record(z.string(), z.unknown()), explanation: z.string().max(8000).nullable().optional(),
  marks: z.number().positive().max(100), negative_marks: z.number().min(0).max(100).default(0),
  difficulty: z.enum(["easy", "medium", "hard"]), bloom_level: z.enum(["remember", "understand", "apply", "analyze", "evaluate", "create"]),
  language: z.string().default("en"), source: z.object({ kind: z.enum(["original", "textbook", "board_paper", "adapted", "external"]), attribution: z.string().max(300).optional(), reference: z.string().max(300).optional() }).default({ kind: "original" }),
  tags: z.array(z.string().max(40)).max(20).default([]), outcome_ids: z.array(uuid).max(10).default([]), change_note: z.string().max(500).optional(),
});
export const createQuestionSchema = payload.extend({ subject_id: uuid, class_id: uuid, topic_id: uuid.nullable().optional(), subtopic: z.string().trim().max(120).nullable().optional() });
export const reviseQuestionSchema = payload;
export const reviewSchema = z.object({ decision: z.enum(["recommend", "reject"]), note: z.string().trim().min(5).max(500) });
export const approveSchema = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().min(5).max(500) });
export const retireSchema = z.object({ reason: z.string().trim().min(5).max(500) });
export const createBlueprintSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/), name: z.string().trim().min(1).max(120), subject_id: uuid, class_id: uuid, config: z.record(z.string(), z.unknown()) });
export const reviseBlueprintSchema = z.object({ config: z.record(z.string(), z.unknown()), change_note: z.string().trim().max(500).optional() });
export const validateBlueprintSchema = z.object({ sets: z.number().int().min(1).max(6).default(1), allow_overlap: z.boolean().default(false) });
export const generatePaperSchema = z.object({
  schedule_id: uuid, blueprint_version_id: uuid, sets: z.number().int().min(1).max(6).default(1), seed: z.string().trim().min(1).max(100).optional(),
  allow_overlap: z.boolean().default(false), title: z.string().trim().max(160).optional(), idempotency_key: z.string().trim().min(8).max(128).optional(), reason: z.string().trim().min(5).max(500).optional(),
});
export const publishPaperSchema = z.object({ reason: z.string().trim().min(5).max(500).optional() });
export const withdrawPaperSchema = z.object({ reason: z.string().trim().min(5).max(500) });
export const paperArtifactSchema = z.object({ artifact_ref: z.string().trim().min(3).max(300).refine((v) => !/^https?:\/\//i.test(v), "a private storage key, not a public URL") });

export function createExamQuestionBankService(db: LedgerDb) {
  const A = (a: LedgerActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  return {
    async createQuestion(actor: LedgerActor, input: unknown) {
      need(actor, "exams:question_bank_manage"); const { subject_id, class_id, topic_id, subtopic, ...rest } = createQuestionSchema.parse(input);
      return run(() => call(db, "create_exam_question", { ...A(actor), p_subject_id: subject_id, p_class_id: class_id, p_topic_id: topic_id ?? null, p_subtopic: subtopic ?? null, p_payload: rest }));
    },
    async reviseQuestion(actor: LedgerActor, questionId: string, input: unknown) {
      need(actor, "exams:question_bank_manage"); const p = reviseQuestionSchema.parse(input);
      return run(() => call(db, "revise_exam_question", { ...A(actor), p_question_id: questionId, p_payload: p }));
    },
    async submitVersion(actor: LedgerActor, versionId: string) {
      need(actor, "exams:question_bank_manage");
      return run(() => call(db, "submit_exam_question_version", { ...A(actor), p_version_id: versionId }));
    },
    async reviewVersion(actor: LedgerActor, versionId: string, input: unknown) {
      need(actor, "exams:question_review"); const p = reviewSchema.parse(input);
      return run(() => call(db, "review_exam_question_version", { ...A(actor), p_version_id: versionId, p_decision: p.decision, p_note: p.note }));
    },
    async approveVersion(actor: LedgerActor, versionId: string, input: unknown) {
      need(actor, "exams:question_approve"); const p = approveSchema.parse(input);
      return run(() => call(db, "approve_exam_question_version", { ...A(actor), p_version_id: versionId, p_decision: p.decision, p_note: p.note }));
    },
    async retireQuestion(actor: LedgerActor, questionId: string, input: unknown) {
      need(actor, "exams:question_approve"); const p = retireSchema.parse(input);
      return run(() => call(db, "retire_exam_question", { ...A(actor), p_question_id: questionId, p_reason: p.reason }));
    },
    /** The key is returned only to an answer-key reader or to the version's own author (the database re-checks the author). */
    async getVersion(actor: LedgerActor, versionId: string, includeKey: boolean) {
      need(actor, "exams:question_bank_read");
      return run(() => call(db, "get_exam_question_version", { ...A(actor), p_version_id: versionId, p_include_key: includeKey, p_key_authorised: can(actor.role, "exams:answer_key_read") }));
    },
    async search(actor: LedgerActor, filters: Record<string, unknown>, limit = 50, offset = 0) {
      need(actor, "exams:question_bank_read");
      return run(() => call(db, "search_exam_questions", { p_tenant_id: actor.tenantId, p_filters: filters, p_limit: limit, p_offset: offset }));
    },
    async createBlueprint(actor: LedgerActor, input: unknown) {
      need(actor, "exams:blueprint_manage"); const p = createBlueprintSchema.parse(input);
      return run(() => call(db, "create_exam_blueprint", { ...A(actor), p_code: p.code, p_name: p.name, p_subject_id: p.subject_id, p_class_id: p.class_id, p_config: p.config }));
    },
    async reviseBlueprint(actor: LedgerActor, blueprintId: string, input: unknown) {
      need(actor, "exams:blueprint_manage"); const p = reviseBlueprintSchema.parse(input);
      return run(() => call(db, "revise_exam_blueprint", { ...A(actor), p_blueprint_id: blueprintId, p_config: p.config, p_change_note: p.change_note ?? null }));
    },
    async validateBlueprint(actor: LedgerActor, versionId: string, input: unknown) {
      need(actor, "exams:blueprint_manage"); const p = validateBlueprintSchema.parse(input ?? {});
      return run(() => call(db, "validate_exam_blueprint", { p_tenant_id: actor.tenantId, p_version_id: versionId, p_sets: p.sets, p_allow_overlap: p.allow_overlap }));
    },
    async submitBlueprint(actor: LedgerActor, versionId: string) {
      need(actor, "exams:blueprint_manage");
      return run(() => call(db, "submit_exam_blueprint_version", { ...A(actor), p_version_id: versionId }));
    },
    async decideBlueprint(actor: LedgerActor, versionId: string, input: unknown) {
      need(actor, "exams:paper_approve"); const p = approveSchema.parse(input);
      return run(() => call(db, "decide_exam_blueprint_version", { ...A(actor), p_version_id: versionId, p_decision: p.decision, p_note: p.note }));
    },
    async generatePaper(actor: LedgerActor, input: unknown) {
      need(actor, "exams:paper_generate"); const p = generatePaperSchema.parse(input);
      return run(() => call(db, "generate_exam_paper", { ...A(actor), p_schedule_id: p.schedule_id, p_blueprint_version_id: p.blueprint_version_id, p_sets: p.sets, p_seed: p.seed ?? null,
        p_allow_overlap: p.allow_overlap, p_title: p.title ?? null, p_idempotency_key: p.idempotency_key ?? null, p_reason: p.reason ?? null }));
    },
    async verifyPaper(actor: LedgerActor, revisionId: string) {
      need(actor, "exams:paper_generate");
      return run(() => call(db, "verify_exam_paper_revision", { p_tenant_id: actor.tenantId, p_revision_id: revisionId }));
    },
    async approvePaper(actor: LedgerActor, revisionId: string) {
      need(actor, "exams:paper_approve");
      return run(() => call(db, "approve_exam_paper_revision", { ...A(actor), p_revision_id: revisionId }));
    },
    async publishPaper(actor: LedgerActor, revisionId: string, input: unknown) {
      need(actor, "exams:paper_approve"); const p = publishPaperSchema.parse(input ?? {});
      return run(() => call(db, "publish_exam_paper_revision", { ...A(actor), p_revision_id: revisionId, p_reason: p.reason ?? null }));
    },
    async withdrawPaper(actor: LedgerActor, revisionId: string, input: unknown) {
      need(actor, "exams:paper_approve"); const p = withdrawPaperSchema.parse(input);
      return run(() => call(db, "withdraw_exam_paper_revision", { ...A(actor), p_revision_id: revisionId, p_reason: p.reason }));
    },
    async attachPaperArtifact(actor: LedgerActor, revisionId: string, input: unknown) {
      need(actor, "exams:paper_generate"); const p = paperArtifactSchema.parse(input);
      return run(() => call(db, "attach_exam_paper_artifact", { ...A(actor), p_revision_id: revisionId, p_artifact_ref: p.artifact_ref }));
    },
    /** Papers are confidential to paper managers; the answer key additionally needs the answer-key permission. */
    async readPaper(actor: LedgerActor, revisionId: string, setLabel: string, includeKey: boolean) {
      if (!can(actor.role, "exams:paper_generate") && !can(actor.role, "exams:paper_approve")) need(actor, "exams:paper_generate");
      if (includeKey) need(actor, "exams:answer_key_read");
      return run(() => call(db, "read_exam_paper", { ...A(actor), p_revision_id: revisionId, p_set_label: setLabel, p_include_key: includeKey, p_key_authorised: includeKey }));
    },
  };
}

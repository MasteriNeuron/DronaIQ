import { call } from "@/lib/db/rpc";
import { z } from "zod";
import { need, run, type LedgerActor, type LedgerDb } from "./ledger";

/** Module 9 configuration and scheduling service over the migration 20261219000049 functions. */
const uuid = z.string().uuid();
const iso = z.string().datetime({ offset: true });

export const componentSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/),
  name: z.string().trim().min(1).max(120),
  component_type: z.enum(["theory", "practical", "internal", "project", "assignment", "oral", "other"]),
  max_marks: z.number().positive().max(999),
  pass_marks: z.number().min(0).max(999).default(0),
  weightage_pct: z.number().min(0).max(100).default(0),
  is_mandatory: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(100).optional(),
  instructions: z.string().trim().max(1000).optional(),
}).refine((c) => c.pass_marks <= c.max_marks, { message: "pass_marks cannot exceed max_marks", path: ["pass_marks"] });
export const configureComponentsSchema = z.object({ components: z.array(componentSchema).max(20) });
export const createSessionSchema = z.object({
  exam_schedule_id: uuid, starts_at: iso, ends_at: iso,
  batch_label: z.string().trim().min(1).max(40).default("main"),
  session_type: z.enum(["written", "practical", "oral", "online"]).default("written"),
  instructions: z.string().trim().max(2000).optional(),
}).refine((v) => Date.parse(v.ends_at) > Date.parse(v.starts_at), { message: "ends_at must be after starts_at", path: ["ends_at"] });
export const allocateSchema = z.object({ student_ids: z.array(uuid).min(1).max(1000).optional(), section_ids: z.array(uuid).min(1).max(50).optional() });
export const removeCandidateSchema = z.object({ student_id: uuid, reason: z.string().trim().min(5).max(500) });
export const publishSchema = z.object({ exam_schedule_id: uuid.optional() });
export const rescheduleSchema = z.object({ starts_at: iso, ends_at: iso, reason: z.string().trim().min(5).max(500), expected_version: z.number().int().min(1) })
  .refine((v) => Date.parse(v.ends_at) > Date.parse(v.starts_at), { message: "ends_at must be after starts_at", path: ["ends_at"] });
export const cancelSchema = z.object({ reason: z.string().trim().min(5).max(500), expected_version: z.number().int().min(1) });

export function createExamSchedulingService(db: LedgerDb) {
  return {
    async configureComponents(actor: LedgerActor, scheduleId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = configureComponentsSchema.parse(input);
      return run(() => call(db, "configure_exam_components", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_components: p.components }));
    },
    async validateConfiguration(actor: LedgerActor, scheduleId: string) {
      need(actor, "exams:manage");
      return run(() => call(db, "validate_exam_configuration", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId }));
    },
    async createSession(actor: LedgerActor, input: unknown) {
      need(actor, "exams:manage");
      const p = createSessionSchema.parse(input);
      return run(() => call(db, "create_exam_session", { p_tenant_id: actor.tenantId, p_schedule_id: p.exam_schedule_id, p_actor_user_id: actor.userId,
        p_starts_at: p.starts_at, p_ends_at: p.ends_at, p_batch_label: p.batch_label, p_session_type: p.session_type, p_instructions: p.instructions ?? null }));
    },
    async allocateCandidates(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = allocateSchema.parse(input ?? {});
      return run(() => call(db, "allocate_exam_candidates", { p_tenant_id: actor.tenantId, p_session_id: sessionId, p_actor_user_id: actor.userId,
        p_student_ids: p.student_ids ?? null, p_section_ids: p.section_ids ?? null }));
    },
    async removeCandidate(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = removeCandidateSchema.parse(input);
      return run(() => call(db, "remove_exam_candidate", { p_tenant_id: actor.tenantId, p_session_id: sessionId, p_student_id: p.student_id, p_actor_user_id: actor.userId, p_reason: p.reason }));
    },
    async checkConflicts(actor: LedgerActor, sessionId: string) {
      need(actor, "exams:manage");
      return run(() => call(db, "check_exam_session_conflicts", { p_tenant_id: actor.tenantId, p_session_id: sessionId }));
    },
    async publish(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = publishSchema.parse(input ?? {});
      return run(() => call(db, "publish_exam_sessions", { p_tenant_id: actor.tenantId, p_term_id: termId, p_actor_user_id: actor.userId, p_schedule_id: p.exam_schedule_id ?? null }));
    },
    async reschedule(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = rescheduleSchema.parse(input);
      return run(() => call(db, "reschedule_exam_session", { p_tenant_id: actor.tenantId, p_session_id: sessionId, p_actor_user_id: actor.userId,
        p_starts_at: p.starts_at, p_ends_at: p.ends_at, p_reason: p.reason, p_expected_version: p.expected_version }));
    },
    async cancel(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage");
      const p = cancelSchema.parse(input);
      return run(() => call(db, "cancel_exam_session", { p_tenant_id: actor.tenantId, p_session_id: sessionId, p_actor_user_id: actor.userId, p_reason: p.reason, p_expected_version: p.expected_version }));
    },
  };
}
export type ExamSchedulingService = ReturnType<typeof createExamSchedulingService>;

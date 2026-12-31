import type { Rpc } from "@/lib/db/rpc";
import { call, RpcError } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/auth/rbac";
import { z } from "zod";

/**
 * Module 9 marks ledger service: thin, permission-checked wrapper over the SECURITY DEFINER functions in
 * migration 20261219000048. The database enforces the invariants (locks, versions, separation of duties); this layer
 * adds role/section scoping that needs the session, and maps database error codes to API errors.
 * `db` is the service-role client; it is never exposed to callers.
 */
export interface LedgerActor { tenantId: string; userId: string; role: string }
export interface LedgerDb extends Rpc {
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any -- supabase query builder; only select used
}

const uuid = z.string().uuid();
const marksRow = z.object({
  student_id: uuid, section_id: uuid,
  theory_marks: z.number().min(0).max(999).nullable().optional(),
  internal_marks: z.number().min(0).max(999).nullable().optional(),
  attendance_flag: z.enum(["present", "absent", "medical_exempt"]).default("present"),
  remarks: z.string().trim().max(500).nullable().optional(),
  absent_exception_reason: z.string().trim().min(5).max(500).optional(),
});
export const submitMarksSchema = z.object({ rows: z.array(marksRow).min(1).max(500) });
export const verifySchema = z.object({ decision: z.enum(["verify", "reject"]), reason: z.string().trim().min(5).max(500).optional(), mark_ids: z.array(uuid).max(500).optional() });
export const proposeModerationSchema = z.object({
  adjustments: z.array(z.object({
    mark_id: uuid, theory_marks: z.number().min(0).max(999).optional(), internal_marks: z.number().min(0).max(999).optional(), reason: z.string().trim().min(5).max(500),
  }).refine((a) => a.theory_marks !== undefined || a.internal_marks !== undefined, "an adjustment must change theory or internal marks")).min(1).max(500),
});
export const decideModerationSchema = z.object({ decision: z.enum(["approve", "reject"]), reason: z.string().trim().max(500).optional() });
export const lockSchema = z.object({ exam_schedule_id: uuid.nullable().optional(), level: z.enum(["marks_submission", "verification", "final"]), reason: z.string().trim().max(500).optional() });
export const reopenSchema = z.object({ reason: z.string().trim().min(10).max(500) });
export const ackSchema = z.object({ outcome: z.enum(["delivered", "acknowledged", "failed"]), error: z.string().trim().max(500).optional() });

const STATUS: Record<string, [number, string]> = {
  P0404: [404, "not_found"], P0409: [409, "conflict"], P0414: [409, "locked"], P0422: [422, "not_ready"],
  "42501": [403, "forbidden"], "22023": [422, "invalid_value"], "22003": [422, "invalid_marks"],
};
export async function run<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof RpcError) {
      const [status, code] = STATUS[e.code ?? ""] ?? [500, "server_error"];
      // Database messages for mapped codes are written for users; unmapped ones are never echoed.
      throw new ApiError(status, code, status === 500 ? undefined : e.message.replace(/^\w+ failed: /, ""));
    }
    throw e;
  }
}
export function need(actor: LedgerActor, p: Permission) { if (!can(actor.role, p)) throw new ApiError(403, "forbidden"); }

export function createExamLedgerService(db: LedgerDb) {
  /** null = unrestricted (management); otherwise the sections a teacher is assigned to in the term's session. */
  async function allowedSections(actor: LedgerActor, scheduleId: string): Promise<string[] | null> {
    if (actor.role !== "teacher") return null;
    const { data: sched } = await db.from("exam_schedules").select("exam_term_id").eq("tenant_id", actor.tenantId).eq("id", scheduleId).maybeSingle();
    if (!sched) throw new ApiError(404, "not_found");
    const { data: term } = await db.from("exam_terms").select("academic_session_id").eq("tenant_id", actor.tenantId).eq("id", sched.exam_term_id).maybeSingle();
    const { data: staff } = await db.from("staff_profiles").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
    if (!staff || !term) throw new ApiError(403, "forbidden");
    const { data: asg } = await db.from("teacher_assignments").select("section_id").eq("tenant_id", actor.tenantId).eq("staff_id", staff.id).eq("academic_session_id", term.academic_session_id);
    return ((asg ?? []) as { section_id: string }[]).map((a) => a.section_id);
  }
  async function staffId(actor: LedgerActor): Promise<string | null> {
    const { data } = await db.from("staff_profiles").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  return {
    async submitMarks(actor: LedgerActor, scheduleId: string, idempotencyKey: string | null, input: unknown) {
      need(actor, "exams:marks_enter");
      if (!idempotencyKey || idempotencyKey.trim().length < 8 || idempotencyKey.length > 128) throw new ApiError(400, "idempotency_key_required", "Send an Idempotency-Key header of 8 to 128 characters");
      const parsed = submitMarksSchema.parse(input);
      const allowed = await allowedSections(actor, scheduleId);
      const actorStaffId = await staffId(actor);
      const result = await run(() => call<Record<string, unknown>>(db, "submit_exam_marks", {
        p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_actor_staff_id: actorStaffId,
        p_idempotency_key: idempotencyKey.trim(), p_rows: parsed.rows, p_allowed_section_ids: allowed,
        p_allow_absent_exception: can(actor.role, "exams:marks_exception"),
      }));
      return result;
    },
    async verifyMarks(actor: LedgerActor, scheduleId: string, input: unknown) {
      need(actor, "exams:marks_verify");
      const p = verifySchema.parse(input);
      const allowed = await allowedSections(actor, scheduleId);
      return run(() => call(db, "verify_exam_marks", {
        p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_decision: p.decision, p_reason: p.reason ?? null,
        p_mark_ids: p.mark_ids ?? null, p_allowed_section_ids: allowed,
      }));
    },
    async proposeModeration(actor: LedgerActor, scheduleId: string, input: unknown) {
      need(actor, "exams:moderate");
      const p = proposeModerationSchema.parse(input);
      return run(() => call(db, "propose_exam_moderation", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_adjustments: p.adjustments }));
    },
    async decideModeration(actor: LedgerActor, moderationId: string, input: unknown) {
      need(actor, "exams:moderate");
      const p = decideModerationSchema.parse(input);
      return run(() => call(db, "decide_exam_moderation", { p_tenant_id: actor.tenantId, p_moderation_id: moderationId, p_actor_user_id: actor.userId, p_decision: p.decision, p_reason: p.reason ?? null }));
    },
    async lock(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:lock");
      const p = lockSchema.parse(input);
      return run(() => call(db, "lock_exam_scope", { p_tenant_id: actor.tenantId, p_term_id: termId, p_schedule_id: p.exam_schedule_id ?? null, p_level: p.level, p_actor_user_id: actor.userId, p_reason: p.reason ?? null }));
    },
    async reopen(actor: LedgerActor, lockId: string, input: unknown) {
      need(actor, "exams:reopen");
      const p = reopenSchema.parse(input);
      return run(() => call(db, "reopen_exam_lock", { p_tenant_id: actor.tenantId, p_lock_id: lockId, p_actor_user_id: actor.userId, p_reason: p.reason }));
    },
    async requestHandoff(actor: LedgerActor, scheduleId: string) {
      need(actor, "exams:results_handoff");
      return run(() => call(db, "request_exam_results_handoff", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId }));
    },
    async ackHandoff(actor: LedgerActor, handoffId: string, input: unknown) {
      need(actor, "exams:results_handoff");
      const p = ackSchema.parse(input);
      return run(() => call(db, "ack_exam_results_handoff", { p_tenant_id: actor.tenantId, p_handoff_id: handoffId, p_outcome: p.outcome, p_error: p.error ?? null }));
    },
  };
}
export type ExamLedgerService = ReturnType<typeof createExamLedgerService>;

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
export interface LedgerActor { tenantId: string; userId: string; role: string; designation?: string | null }
/** Who may verify or reject marks: the principal, or an admin-staff member holding the exam controller designation. */
export function isMarksChecker(actor: LedgerActor): boolean {
  return actor.role === "principal" || (actor.role === "admin_staff" && actor.designation === "exam_controller");
}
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
  /** Required (5+ characters) when a rejected mark is corrected or an already verified mark is changed. */
  correction_note: z.string().trim().min(5).max(500).optional(),
});
export const submitMarksSchema = z.object({ rows: z.array(marksRow).min(1).max(500) });
export const verifySchema = z.object({ decision: z.enum(["verify", "reject"]), reason: z.string().trim().max(500).optional(), mark_ids: z.array(uuid).max(500).optional() });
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

  /** Best-effort audit entry for a refused attempt: the refusal itself must never be turned into a failure by a logging problem. */
  async function recordDenied(actor: LedgerActor, action: string, resourceId: string, metadata: Record<string, unknown>, resourceType = "exam_schedule") {
    try {
      await db.from("dpdp_audit_logs").insert({
        tenant_id: actor.tenantId, actor_user_id: actor.userId, actor_role: actor.designation ? `${actor.role}:${actor.designation}` : actor.role,
        action, resource_type: resourceType, resource_id: resourceId, metadata,
      });
    } catch { /* the attempt is still refused */ }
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
      if (!isMarksChecker(actor)) {
        await recordDenied(actor, "exams.marks.verify_denied", scheduleId, { why: "not_a_checker" });
        throw new ApiError(403, "forbidden", "Only the principal or the exam controller can verify or reject marks");
      }
      const p = verifySchema.parse(input);
      if (p.decision === "reject" && (p.reason ?? "").length < 5) throw new ApiError(422, "invalid_value", "A rejection needs a reason of at least 5 characters");
      const allowed = await allowedSections(actor, scheduleId);
      try {
        return await run(() => call(db, "verify_exam_marks", {
          p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_decision: p.decision, p_reason: p.reason ?? null,
          p_mark_ids: p.mark_ids ?? null, p_allowed_section_ids: allowed,
        }));
      } catch (e) {
        // A blocked attempt (for example verifying marks the caller entered) does not roll back with the failed call: it is recorded here.
        if (e instanceof ApiError && e.status === 403) await recordDenied(actor, "exams.marks.verify_denied", scheduleId, { why: "maker_checker", decision: p.decision, mark_ids: p.mark_ids ?? null });
        throw e;
      }
    },
    /** What a reviewer (or the person whose marks were sent back) sees: status, rejection reasons and whether the caller may decide each row. */
    async reviewMarks(actor: LedgerActor, scheduleId: string) {
      need(actor, "exams:marks_read");
      const allowed = await allowedSections(actor, scheduleId);
      const items = await run(() => call<unknown[]>(db, "exam_marks_review", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_allowed_section_ids: allowed }));
      return { items, can_verify: can(actor.role, "exams:marks_verify") && isMarksChecker(actor), viewer_user_id: actor.userId };
    },
    /** The append-only trail of a schedule's marks: every entry, correction, verification and rejection with who did it and why. */
    async marksTrail(actor: LedgerActor, scheduleId: string, studentId?: string | null) {
      need(actor, "exams:marks_read");
      const allowed = await allowedSections(actor, scheduleId);
      let q = db.from("exam_marks_history")
        .select("exam_mark_id, student_id, version, theory_marks, internal_marks, total_marks, attendance_flag, verification_status, change_kind, change_reason, changed_by_user_id, recorded_at")
        .eq("tenant_id", actor.tenantId).eq("exam_schedule_id", scheduleId).order("recorded_at", { ascending: false }).limit(2000);
      if (studentId) q = q.eq("student_id", studentId);
      if (allowed !== null) {
        const { data: visible } = await db.from("exam_marks").select("student_id").eq("tenant_id", actor.tenantId).eq("exam_schedule_id", scheduleId).in("section_id", allowed);
        const ids = ((visible ?? []) as { student_id: string }[]).map((r) => r.student_id);
        if (ids.length === 0) return { items: [], viewer_user_id: actor.userId };
        q = q.in("student_id", ids);
      }
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      // Newest first was needed so the 2000-row cap keeps the latest entries; the trail is shown oldest first.
      const rows = ((data ?? []) as { changed_by_user_id: string | null }[]).slice().reverse();
      const userIds = [...new Set(rows.map((r) => r.changed_by_user_id).filter((x): x is string => !!x))];
      const names = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: staff } = await db.from("staff_profiles").select("user_id, full_name").eq("tenant_id", actor.tenantId).in("user_id", userIds);
        for (const st of (staff ?? []) as { user_id: string; full_name: string }[]) names.set(st.user_id, st.full_name);
      }
      return { items: rows.map((r) => ({ ...r, changed_by_name: r.changed_by_user_id ? (names.get(r.changed_by_user_id) ?? null) : null })), viewer_user_id: actor.userId };
    },
    async proposeModeration(actor: LedgerActor, scheduleId: string, input: unknown) {
      need(actor, "exams:moderate");
      const p = proposeModerationSchema.parse(input);
      return run(() => call(db, "propose_exam_moderation", { p_tenant_id: actor.tenantId, p_schedule_id: scheduleId, p_actor_user_id: actor.userId, p_adjustments: p.adjustments }));
    },
    async decideModeration(actor: LedgerActor, moderationId: string, input: unknown) {
      need(actor, "exams:moderate");
      // An approved moderation leaves the mark "moderated", which counts as verified: the same people may decide it as may verify marks.
      if (!isMarksChecker(actor)) {
        await recordDenied(actor, "exams.moderation.decide_denied", moderationId, { why: "not_a_checker" }, "exam_mark_moderation");
        throw new ApiError(403, "forbidden", "Only the principal or the exam controller can approve or reject a moderation");
      }
      const p = decideModerationSchema.parse(input);
      if (p.decision === "reject" && (p.reason ?? "").length < 5) throw new ApiError(422, "invalid_value", "A rejection needs a reason of at least 5 characters");
      try {
        return await run(() => call(db, "decide_exam_moderation", { p_tenant_id: actor.tenantId, p_moderation_id: moderationId, p_actor_user_id: actor.userId, p_decision: p.decision, p_reason: p.reason ?? null }));
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) await recordDenied(actor, "exams.moderation.decide_denied", moderationId, { why: "maker_checker", decision: p.decision }, "exam_mark_moderation");
        throw e;
      }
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

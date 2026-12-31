import { call } from "@/lib/db/rpc";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { need, run, type LedgerActor, type LedgerDb } from "./ledger";

/** Module 9 venues, seating and invigilation service over the migration 20261219000050 functions. */
const uuid = z.string().uuid();
export const venueSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/), name: z.string().trim().min(1).max(120),
  capacity: z.number().int().min(1).max(2000), seat_columns: z.number().int().min(1).max(100).nullable().optional(),
  accessible_seats: z.number().int().min(0).max(2000).default(0), is_active: z.boolean().default(true), notes: z.string().trim().max(500).optional(),
}).refine((v) => v.accessible_seats <= v.capacity, { message: "accessible_seats cannot exceed capacity", path: ["accessible_seats"] });
export const assignRoomSchema = z.object({ venue_id: uuid, required_invigilators: z.number().int().min(0).max(10).default(1) });
export const removeRoomSchema = z.object({ venue_id: uuid, reason: z.string().trim().min(5).max(500) });
export const needSchema = z.object({
  student_id: uuid, need_kind: z.enum(["accessible_seat", "front_row"]), source_ref: z.string().trim().min(3).max(120),
  source_module: z.string().trim().min(2).max(60).default("special_education"),
  valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), valid_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});
export const generatePlanSchema = z.object({ strategy: z.enum(["sequential", "alternate_section"]).default("sequential") });
export const overrideSeatSchema = z.object({ student_id: uuid, venue_id: uuid, seat_no: z.number().int().min(1).max(2000), reason: z.string().trim().min(5).max(500) });
export const assignInvigilatorSchema = z.object({ venue_id: uuid, staff_id: uuid, role: z.enum(["chief", "invigilator", "relief"]).default("invigilator") });
export const respondDutySchema = z.object({ response: z.enum(["confirm", "decline"]), reason: z.string().trim().max(500).optional(), on_behalf: z.boolean().default(false) });
export const replaceDutySchema = z.object({ new_staff_id: uuid, reason: z.string().trim().min(5).max(500) });

export function createExamSeatingService(db: LedgerDb) {
  const A = (a: LedgerActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  return {
    async upsertVenue(actor: LedgerActor, input: unknown) {
      need(actor, "exams:manage"); const p = venueSchema.parse(input);
      return run(() => call(db, "upsert_exam_venue", { ...A(actor), p_code: p.code, p_name: p.name, p_capacity: p.capacity, p_seat_columns: p.seat_columns ?? null, p_accessible_seats: p.accessible_seats, p_is_active: p.is_active, p_notes: p.notes ?? null }));
    },
    async assignRoom(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage"); const p = assignRoomSchema.parse(input);
      return run(() => call(db, "assign_exam_room", { ...A(actor), p_session_id: sessionId, p_venue_id: p.venue_id, p_required_invigilators: p.required_invigilators }));
    },
    async removeRoom(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage"); const p = removeRoomSchema.parse(input);
      return run(() => call(db, "remove_exam_room", { ...A(actor), p_session_id: sessionId, p_venue_id: p.venue_id, p_reason: p.reason }));
    },
    async recordNeed(actor: LedgerActor, input: unknown) {
      need(actor, "exams:manage"); const p = needSchema.parse(input);
      return run(() => call(db, "record_exam_seating_need", { ...A(actor), p_student_id: p.student_id, p_need_kind: p.need_kind, p_source_ref: p.source_ref, p_source_module: p.source_module, p_valid_from: p.valid_from ?? null, p_valid_to: p.valid_to ?? null }));
    },
    async generatePlan(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:manage"); const p = generatePlanSchema.parse(input ?? {});
      return run(() => call(db, "generate_exam_seating_plan", { ...A(actor), p_session_id: sessionId, p_strategy: p.strategy }));
    },
    async verifyPlan(actor: LedgerActor, planId: string) {
      need(actor, "exams:manage");
      return run(() => call(db, "verify_exam_seating_plan", { p_tenant_id: actor.tenantId, p_plan_id: planId }));
    },
    async overrideSeat(actor: LedgerActor, planId: string, input: unknown) {
      need(actor, "exams:manage"); const p = overrideSeatSchema.parse(input);
      return run(() => call(db, "override_exam_seat", { ...A(actor), p_plan_id: planId, p_student_id: p.student_id, p_venue_id: p.venue_id, p_seat_no: p.seat_no, p_reason: p.reason }));
    },
    async publishPlan(actor: LedgerActor, planId: string) {
      need(actor, "exams:manage");
      return run(() => call(db, "publish_exam_seating_plan", { ...A(actor), p_plan_id: planId }));
    },
    async assignInvigilator(actor: LedgerActor, sessionId: string, input: unknown) {
      need(actor, "exams:invigilation_manage"); const p = assignInvigilatorSchema.parse(input);
      return run(() => call(db, "assign_exam_invigilator", { ...A(actor), p_session_id: sessionId, p_venue_id: p.venue_id, p_staff_id: p.staff_id, p_role: p.role }));
    },
    async coverage(actor: LedgerActor, sessionId: string) {
      need(actor, "exams:invigilation_manage");
      return run(() => call(db, "exam_invigilation_coverage", { p_tenant_id: actor.tenantId, p_session_id: sessionId }));
    },
    /** An invigilator answers for themselves; only invigilation management may answer on someone's behalf. */
    async respondDuty(actor: LedgerActor, dutyId: string, input: unknown) {
      const p = respondDutySchema.parse(input);
      const manager = can(actor.role, "exams:invigilation_manage");
      if (p.on_behalf && !manager) throw new ApiError(403, "forbidden");
      if (!p.on_behalf && !can(actor.role, "exams:invigilate")) throw new ApiError(403, "forbidden");
      return run(() => call(db, "respond_exam_duty", { ...A(actor), p_duty_id: dutyId, p_response: p.response, p_reason: p.reason ?? null, p_as_manager: p.on_behalf }));
    },
    async replaceInvigilator(actor: LedgerActor, dutyId: string, input: unknown) {
      need(actor, "exams:invigilation_manage"); const p = replaceDutySchema.parse(input);
      return run(() => call(db, "replace_exam_invigilator", { ...A(actor), p_duty_id: dutyId, p_new_staff_id: p.new_staff_id, p_reason: p.reason }));
    },
  };
}
export type ExamSeatingService = ReturnType<typeof createExamSeatingService>;

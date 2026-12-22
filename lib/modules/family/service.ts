import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { leaveCreateSchema, leaveDecideSchema, studentQuery } from "./schemas";

type Any = Record<string, unknown>;
export interface FamilyCtx { tenantId: string; userId: string; role: string }
export const FAMILY_CATEGORIES = ["basic", "attendance", "timetable", "homework", "results", "report_cards", "fees", "transport", "communications"] as const;
export type FamilyCategory = (typeof FAMILY_CATEGORIES)[number];

/**
 * Turns a database refusal into an API error. A refusal never says WHY the school withheld a child (a custody order, a suspended link):
 * that is for the school to explain, not for the response to reveal. Messages from the family functions about dates and overlaps are safe and passed on.
 */
export function mapFamilyError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this record");
      case "P0404": throw new ApiError(404, "not_found", "That record was not found");
      case "P0409": throw e.message.includes("campus_suspended") ? new ApiError(409, "campus_suspended", "This campus is suspended, so requests cannot be decided right now") : new ApiError(409, "conflict", e.message.replace(/^.*?: /, ""));
      case "22023": throw new ApiError(422, "invalid_value", e.message.replace(/^.*?: /, ""));
      case "23505": throw new ApiError(409, "conflict", "That record already exists");
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

/** Child-scoped family reads and the leave workflow. The person comes from the session; the child is checked by the database on every call. */
export function createFamilyService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapFamilyError(e); } };
  const base = (c: FamilyCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const child = (raw: unknown) => studentQuery.parse({ student_id: raw }).student_id;
  return {
    children: (c: FamilyCtx) => run("family_children_v1", base(c)),
    /** Throws 403 unless this person may see this child for this kind of information. Other modules call this before returning child data. */
    async require(c: FamilyCtx, studentId: string, category: FamilyCategory): Promise<void> {
      const r = await run<{ allowed: boolean }>("family_authorize_v1", { ...base(c), p_student_id: child(studentId), p_category: category });
      if (!r.allowed) throw new ApiError(403, "forbidden", "You do not have access to this record");
    },
    overview: (c: FamilyCtx, studentId: string) => run("family_overview_v1", { ...base(c), p_student_id: child(studentId) }),
    timetable: (c: FamilyCtx, studentId: string) => run("family_timetable_v1", { ...base(c), p_student_id: child(studentId) }),
    exams: (c: FamilyCtx, studentId: string) => run("family_exams_v1", { ...base(c), p_student_id: child(studentId) }),
    leave: {
      list: (c: FamilyCtx, studentId: string) => run("family_leave_list_v1", { ...base(c), p_student_id: child(studentId) }),
      create: (c: FamilyCtx, body: unknown, headerKey?: string | null) => {
        const b = leaveCreateSchema.parse(body);
        return run("family_leave_create_v1", { ...base(c), p_student_id: b.student_id, p_from: b.from_date, p_to: b.to_date, p_reason: b.reason, p_idempotency_key: b.idempotency_key ?? headerKey ?? null });
      },
      cancel: (c: FamilyCtx, id: string) => run("family_leave_cancel_v1", { ...base(c), p_id: id }),
      review: (c: FamilyCtx, status: string | undefined) => run("family_leave_review_list_v1", { ...base(c), p_status: status ?? "pending", p_limit: 100 }),
      decide: (c: FamilyCtx, id: string, body: unknown) => { const b = leaveDecideSchema.parse(body); return run("family_leave_decide_v1", { ...base(c), p_id: id, p_decision: b.decision, p_note: b.note ?? null }); },
    },
  };
}
export type FamilyService = ReturnType<typeof createFamilyService>;

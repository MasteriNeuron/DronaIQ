import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";

/**
 * Campus boundary for routes that act on one student or one student-linked record (20261231000410). Parents and students are skipped: their own-link rules apply
 * in each module. Anything outside the caller's campuses answers 404, the same as a record that does not exist.
 */
export type ScopedKind =
  | "student" | "fee_payment" | "fee_waiver" | "fee_adjustment" | "exam_registration" | "exam_reevaluation" | "exam_malpractice_case"
  | "exam_supplementary_candidate" | "exam_omr_sheet" | "result_moderation" | "report_card_version" | "transport_application"
  | "transport_clearance_proposal" | "transport_incident";

type Caller = { tenantId: string; userId: string; role: string };
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const OWN_ACCESS = new Set(["parent", "student"]);
const notFound = () => new ApiError(404, "not_found");

async function check(db: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new ApiError(500, "server_error");
  if (data !== true) throw notFound();
}

/** An absent id is left to the route's own validation; a present one must be a canonical id inside scope. */
export async function assertCampusScope(db: SupabaseClient, caller: Caller, kind: ScopedKind, id: unknown): Promise<void> {
  if (OWN_ACCESS.has(caller.role) || id === undefined || id === null) return;
  if (typeof id !== "string" || !UUID.test(id)) throw notFound();
  await check(db, "platform_record_in_scope_v1", { p_tenant_id: caller.tenantId, p_actor_id: caller.userId, p_kind: kind, p_id: id });
}

/** Every listed student must be inside scope. */
export async function assertStudentsInCampusScope(db: SupabaseClient, caller: Caller, ids: unknown): Promise<void> {
  if (OWN_ACCESS.has(caller.role) || !Array.isArray(ids) || ids.length === 0) return;
  if (!ids.every((x) => typeof x === "string" && UUID.test(x))) throw notFound();
  await check(db, "platform_students_in_scope_v1", { p_tenant_id: caller.tenantId, p_actor_id: caller.userId, p_student_ids: ids });
}

/**
 * A list of student rows, narrowed to the caller's campuses. Teachers are left to the module's teaching-assignment rule (they may teach at a second campus);
 * parents and students to their own-link rules.
 */
export async function rowsInCampus<T extends object>(db: unknown, caller: Caller, rows: T[], studentKey: keyof T & string): Promise<T[]> {
  if (OWN_ACCESS.has(caller.role) || caller.role === "teacher" || rows.length === 0) return rows;
  const ids = [...new Set(rows.map((r) => r[studentKey]).filter(Boolean).map(String))];
  if (ids.length === 0) return rows;
  const { data, error } = await (db as SupabaseClient).rpc("sis_students_in_scope_v1", { p_tenant_id: caller.tenantId, p_actor_id: caller.userId, p_student_ids: ids });
  if (error) throw new ApiError(500, "server_error");
  const allowed = new Set((data as string[] | null) ?? []);
  return rows.filter((r) => !r[studentKey] || allowed.has(String(r[studentKey])));
}

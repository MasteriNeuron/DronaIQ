import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";

/**
 * Campus boundary for student certificates. Staff reach only certificates and requests of students at their own campuses; a record outside them answers
 * like one that does not exist. Staff certificates (no student) are unaffected. Guardians and students are decided by their own-link rules.
 */
type Actor = { tenantId: string; userId: string; role: string };
type Row = Record<string, unknown>;
const OWN_ACCESS = new Set(["parent", "student"]);

export async function assertCertificateStudent(db: SupabaseClient, actor: Actor, studentId: unknown): Promise<void> {
  if (OWN_ACCESS.has(actor.role) || !studentId) return;
  const { data, error } = await db.rpc("sis_student_in_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_student_id: String(studentId) });
  if (error) throw new ApiError(500, "server_error");
  if (data !== true) throw new ApiError(404, "not_found");
}

/** The issued certificate must exist in this school and belong to a student the caller may reach. */
export async function assertIssuedCertificateScope(db: SupabaseClient, actor: Actor, certificateId: string): Promise<void> {
  const { data, error } = await db.from("issued_certificates").select("student_ref_id").eq("tenant_id", actor.tenantId).eq("id", certificateId).maybeSingle();
  if (error) throw new ApiError(500, "server_error");
  if (!data) throw new ApiError(404, "not_found");
  await assertCertificateStudent(db, actor, (data as Row).student_ref_id);
}

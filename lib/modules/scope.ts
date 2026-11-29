import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface ScopeActor { tenantId: string; userId: string; role: string }

const ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
export const sectionKey = (sessionId: string, sectionId: string) => `${sessionId}|${sectionId}`;

/**
 * Who may see which classes. The API runs with the service role (RLS is bypassed), so every module that returns
 * class-level data to teachers, parents or students must narrow it with these helpers. They mirror the RLS policies.
 */
export function createScope(db: SupabaseClient) {
  async function studentIdsFor(a: ScopeActor): Promise<string[]> {
    if (a.role === "student") {
      const { data } = await db.from("students").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
      return (data ?? []).map((r) => r.id as string);
    }
    if (a.role === "parent") {
      const { data: gs } = await db.from("guardians").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
      const ids = (gs ?? []).map((g) => g.id as string);
      if (ids.length === 0) return [];
      const { data } = await db.from("student_guardians").select("student_id").eq("tenant_id", a.tenantId).in("guardian_id", ids);
      return [...new Set((data ?? []).map((r) => r.student_id as string))];
    }
    return [];
  }

  return {
    studentIdsFor,
    /** `${session}|${section}` keys the actor may see; null means the whole school (principal, office). Empty set = nothing. */
    async visibleSectionKeys(a: ScopeActor): Promise<Set<string> | null> {
      if (ADMIN_ROLES.has(a.role)) return null;
      if (a.role === "teacher") {
        const { data: sp } = await db.from("staff_profiles").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId).maybeSingle();
        if (!sp) return new Set();
        const { data } = await db.from("teacher_assignments").select("academic_session_id, section_id").eq("tenant_id", a.tenantId).eq("staff_id", sp.id as string);
        return new Set((data ?? []).map((r) => sectionKey(r.academic_session_id as string, r.section_id as string)));
      }
      if (a.role === "student" || a.role === "parent") {
        const ids = await studentIdsFor(a);
        if (ids.length === 0) return new Set();
        const { data } = await db.from("student_enrollments").select("academic_session_id, section_id")
          .eq("tenant_id", a.tenantId).in("student_id", ids).not("enrollment_status", "in", "(transferred,withdrawn)");
        return new Set((data ?? []).map((r) => sectionKey(r.academic_session_id as string, r.section_id as string)));
      }
      return new Set();
    },
    async isEnrolled(tenantId: string, studentId: string, sessionId: string, sectionId: string): Promise<boolean> {
      const { data } = await db.from("student_enrollments").select("id").eq("tenant_id", tenantId).eq("student_id", studentId)
        .eq("academic_session_id", sessionId).eq("section_id", sectionId).not("enrollment_status", "in", "(transferred,withdrawn)").limit(1).maybeSingle();
      return Boolean(data);
    },
  };
}

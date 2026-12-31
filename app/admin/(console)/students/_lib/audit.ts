import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export interface StudentAuditEvent {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  actor_user_id: string | null;
  actor_role: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CampusStudentSnapshot {
  totalStudents: number;
  activeStudents: number;
  alumniOrLeft: number;
  totalSessions: number;
  totalClasses: number;
  totalSections: number;
}

const STUDENT_AUDIT_RESOURCES = [
  "students",
  "student_enrollments",
  "student_guardians",
  "promotion_batches",
  "issued_certificates",
  "credentials",
  "student_intake",
];

/**
 * Read-only tenant-scoped audit trail loader for M3 Student History & Audit Trail.
 * Reads strictly from existing `dpdp_audit_logs` table (no backend mutation).
 */
export async function loadStudentAuditTrail(tenantId: string, limit = 80): Promise<StudentAuditEvent[]> {
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("dpdp_audit_logs")
      .select("id, action, resource_type, resource_id, actor_user_id, actor_role, metadata, created_at")
      .eq("tenant_id", tenantId)
      .in("resource_type", STUDENT_AUDIT_RESOURCES)
      .order("created_at", { ascending: false })
      .limit(Math.min(Math.max(limit, 1), 200));

    if (error || !data) return [];
    return data.map((row) => ({
      id: String(row.id),
      action: String(row.action ?? ""),
      resource_type: String(row.resource_type ?? ""),
      resource_id: row.resource_id ? String(row.resource_id) : null,
      actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
      actor_role: row.actor_role ? String(row.actor_role) : null,
      metadata: (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>,
      created_at: String(row.created_at ?? ""),
    }));
  } catch {
    return [];
  }
}

/**
 * Read-only tenant-scoped campus summary counts for the Campus Scope overview.
 */
export async function loadCampusStudentSnapshot(tenantId: string): Promise<CampusStudentSnapshot> {
  try {
    const db = createAdminClient();
    const [allStudents, activeStudents, sessions, classes, sections] = await Promise.all([
      db.from("students").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).is("erased_at", null),
      db.from("students").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).is("erased_at", null).eq("status", "active"),
      db.from("academic_sessions").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
      db.from("classes").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
      db.from("sections").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
    ]);
    const total = allStudents.count ?? 0;
    const active = activeStudents.count ?? 0;
    return {
      totalStudents: total,
      activeStudents: active,
      alumniOrLeft: Math.max(0, total - active),
      totalSessions: sessions.count ?? 0,
      totalClasses: classes.count ?? 0,
      totalSections: sections.count ?? 0,
    };
  } catch {
    return {
      totalStudents: 0,
      activeStudents: 0,
      alumniOrLeft: 0,
      totalSessions: 0,
      totalClasses: 0,
      totalSections: 0,
    };
  }
}

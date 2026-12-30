import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";

export interface SessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface SectionOption {
  id: string;
  name: string;
  class_id: string;
  class_name: string;
  display_label: string;
}

export interface SubjectOption {
  id: string;
  name: string;
  code: string | null;
}

export interface AttendanceDirectory {
  tenantName: string;
  role: AdminRole;
  isOffice: boolean;
  isTeacher: boolean;
  canManageStaffAttendance: boolean;
  sessions: SessionOption[];
  defaultSessionId: string;
  sections: SectionOption[];
  subjects: SubjectOption[];
}

export async function loadAttendanceDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
  userId: string,
): Promise<AttendanceDirectory> {
  const db = createAdminClient();
  const isTeacher = role === "teacher";
  const isOffice = role === "principal" || role === "admin_staff" || role === "trustee";
  const canManageStaffAttendance = role === "principal" || role === "admin_staff";

  const [sessionsRes, classesRes, sectionsRes, subjectsRes] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, is_current")
      .eq("tenant_id", tenantId)
      .order("is_current", { ascending: false })
      .order("name", { ascending: false }),
    db.from("classes").select("id, name, display_order").eq("tenant_id", tenantId).order("display_order"),
    db.from("sections").select("id, name, class_id").eq("tenant_id", tenantId).order("name"),
    db.from("subjects").select("id, name, code").eq("tenant_id", tenantId).order("name"),
  ]);

  const sessions: SessionOption[] = (sessionsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    is_current: Boolean(r.is_current),
  }));
  const defaultSessionId = sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "";

  // Restrict sections for teacher role to assigned sections (matching attendance_can_access_section)
  let allowedSectionIds: Set<string> | null = null;
  if (isTeacher) {
    const staffRes = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    if (staffRes.data?.id) {
      const taRes = await db
        .from("teacher_assignments")
        .select("section_id")
        .eq("tenant_id", tenantId)
        .eq("staff_id", String(staffRes.data.id));
      allowedSectionIds = new Set((taRes.data ?? []).map((r) => String(r.section_id)));
    } else {
      allowedSectionIds = new Set();
    }
  }

  const classMap = new Map<string, { name: string; order: number }>();
  for (const c of classesRes.data ?? []) {
    classMap.set(String(c.id), {
      name: String(c.name),
      order: typeof c.display_order === "number" ? c.display_order : 999,
    });
  }

  const sections: SectionOption[] = (sectionsRes.data ?? [])
    .filter((s) => !allowedSectionIds || allowedSectionIds.has(String(s.id)))
    .map((s) => {
      const cls = classMap.get(String(s.class_id));
      const className = cls?.name ?? "Class";
      const secName = String(s.name);
      return {
        id: String(s.id),
        name: secName,
        class_id: String(s.class_id),
        class_name: className,
        display_label: `${className} — ${secName}`,
      };
    })
    .sort((a, b) => {
      const ao = classMap.get(a.class_id)?.order ?? 999;
      const bo = classMap.get(b.class_id)?.order ?? 999;
      return ao - bo || a.display_label.localeCompare(b.display_label);
    });

  const subjects: SubjectOption[] = (subjectsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    code: r.code ? String(r.code) : null,
  }));

  return {
    tenantName,
    role,
    isOffice,
    isTeacher,
    canManageStaffAttendance,
    sessions,
    defaultSessionId,
    sections,
    subjects,
  };
}

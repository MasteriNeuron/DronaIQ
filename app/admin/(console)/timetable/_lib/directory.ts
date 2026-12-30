import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";

export interface SessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface WingOption {
  id: string;
  name: string;
}

export interface SectionOption {
  id: string;
  name: string;
  class_id: string;
  class_name: string;
  wing_id: string | null;
  room_label: string | null;
  display_label: string;
}

export interface SubjectOption {
  id: string;
  name: string;
  code: string | null;
}

export interface StaffOption {
  id: string;
  full_name: string;
  staff_category: string | null;
  designation: string | null;
}

export interface TimetableDirectory {
  tenantName: string;
  role: AdminRole;
  canManage: boolean;
  sessions: SessionOption[];
  defaultSessionId: string;
  wings: WingOption[];
  sections: SectionOption[];
  subjects: SubjectOption[];
  teachers: StaffOption[];
}

export async function loadTimetableDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<TimetableDirectory> {
  const db = createAdminClient();
  const [sessionsRes, wingsRes, classesRes, sectionsRes, subjectsRes, staffRes] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, is_current")
      .eq("tenant_id", tenantId)
      .order("is_current", { ascending: false })
      .order("name", { ascending: false }),
    db.from("wings").select("id, name").eq("tenant_id", tenantId).order("name"),
    db.from("classes").select("id, name, wing_id, display_order").eq("tenant_id", tenantId).order("display_order"),
    db.from("sections").select("id, name, class_id, room_label").eq("tenant_id", tenantId).order("name"),
    db.from("subjects").select("id, name, code").eq("tenant_id", tenantId).order("name"),
    db
      .from("staff_profiles")
      .select("id, full_name, staff_category, designation")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("full_name"),
  ]);

  const sessions: SessionOption[] = (sessionsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    is_current: Boolean(r.is_current),
  }));

  const wings: WingOption[] = (wingsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
  }));

  const classMap = new Map<string, { name: string; wing_id: string | null; order: number }>();
  for (const c of classesRes.data ?? []) {
    classMap.set(String(c.id), {
      name: String(c.name),
      wing_id: c.wing_id ? String(c.wing_id) : null,
      order: typeof c.display_order === "number" ? c.display_order : 999,
    });
  }

  const sections: SectionOption[] = (sectionsRes.data ?? [])
    .map((s) => {
      const cls = classMap.get(String(s.class_id));
      const className = cls?.name ?? "Class";
      const secName = String(s.name);
      return {
        id: String(s.id),
        name: secName,
        class_id: String(s.class_id),
        class_name: className,
        wing_id: cls?.wing_id ?? null,
        room_label: s.room_label ? String(s.room_label) : null,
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

  const teachers: StaffOption[] = (staffRes.data ?? [])
    .filter((r) => !r.staff_category || r.staff_category === "teaching")
    .map((r) => ({
      id: String(r.id),
      full_name: String(r.full_name),
      staff_category: r.staff_category ? String(r.staff_category) : null,
      designation: r.designation ? String(r.designation) : null,
    }));

  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const defaultSessionId = sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "";

  return {
    tenantName,
    role,
    canManage,
    sessions,
    defaultSessionId,
    wings,
    sections,
    subjects,
    teachers,
  };
}

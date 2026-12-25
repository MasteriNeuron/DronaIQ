import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";

export interface SessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface ClassOption {
  id: string;
  name: string;
}

export interface SectionOption {
  id: string;
  name: string;
  class_id: string;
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
}

export interface GradingScaleOption {
  id: string;
  name: string;
  is_default: boolean;
}

export interface VenueRow {
  id: string;
  code: string;
  name: string;
  capacity: number;
  accessible_seats: number;
  is_active: boolean;
}

export interface ExamSessionRow {
  id: string;
  exam_schedule_id: string;
  starts_at: string;
  ends_at: string;
  batch_label: string;
  session_type: string;
  status: string;
}

export interface ExamDirectory {
  tenantName: string;
  role: AdminRole;
  canManage: boolean;
  isTeacher: boolean;
  sessions: SessionOption[];
  defaultSessionId: string;
  classes: ClassOption[];
  sections: SectionOption[];
  subjects: SubjectOption[];
  staff: StaffOption[];
  gradingScales: GradingScaleOption[];
  venues: VenueRow[];
  examSessions: ExamSessionRow[];
}

export async function loadExamDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<ExamDirectory> {
  const db = createAdminClient();
  const [
    sessionsRes,
    classesRes,
    sectionsRes,
    subjectsRes,
    staffRes,
    scalesRes,
    venuesRes,
    examSessionsRes,
  ] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, is_current")
      .eq("tenant_id", tenantId)
      .order("is_current", { ascending: false })
      .order("name", { ascending: false }),
    db.from("classes").select("id, name, display_order").eq("tenant_id", tenantId).order("display_order"),
    db.from("sections").select("id, name, class_id").eq("tenant_id", tenantId).order("name"),
    db.from("subjects").select("id, name, code").eq("tenant_id", tenantId).order("name"),
    db
      .from("staff_profiles")
      .select("id, full_name")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("full_name"),
    db
      .from("grading_scales")
      .select("id, name, is_default")
      .eq("tenant_id", tenantId)
      .order("is_default", { ascending: false }),
    db
      .from("exam_venues")
      .select("id, code, name, capacity, accessible_seats, is_active")
      .eq("tenant_id", tenantId)
      .order("code"),
    db
      .from("exam_sessions")
      .select("id, exam_schedule_id, starts_at, ends_at, batch_label, session_type, status")
      .eq("tenant_id", tenantId)
      .order("starts_at", { ascending: false })
      .limit(100),
  ]);

  const sessions: SessionOption[] = (sessionsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    is_current: Boolean(r.is_current),
  }));

  const classes: ClassOption[] = (classesRes.data ?? []).map((c) => ({
    id: String(c.id),
    name: String(c.name),
  }));
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const sections: SectionOption[] = (sectionsRes.data ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name),
    class_id: String(s.class_id),
    display_label: `${classMap.get(String(s.class_id)) ?? "Class"} — ${String(s.name)}`,
  }));

  const subjects: SubjectOption[] = (subjectsRes.data ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name),
    code: s.code ? String(s.code) : null,
  }));

  const staff: StaffOption[] = (staffRes.data ?? []).map((s) => ({
    id: String(s.id),
    full_name: String(s.full_name),
  }));

  const gradingScales: GradingScaleOption[] = (scalesRes.data ?? []).map((g) => ({
    id: String(g.id),
    name: String(g.name),
    is_default: Boolean(g.is_default),
  }));

  const venues: VenueRow[] = (venuesRes.data ?? []).map((v) => ({
    id: String(v.id),
    code: String(v.code),
    name: String(v.name),
    capacity: Number(v.capacity ?? 0),
    accessible_seats: Number(v.accessible_seats ?? 0),
    is_active: Boolean(v.is_active),
  }));

  const examSessions: ExamSessionRow[] = (examSessionsRes.data ?? []).map((e) => ({
    id: String(e.id),
    exam_schedule_id: String(e.exam_schedule_id),
    starts_at: String(e.starts_at),
    ends_at: String(e.ends_at),
    batch_label: String(e.batch_label ?? "main"),
    session_type: String(e.session_type ?? "written"),
    status: String(e.status ?? "draft"),
  }));

  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const defaultSessionId = sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "";

  return {
    tenantName,
    role,
    canManage,
    isTeacher: role === "teacher",
    sessions,
    defaultSessionId,
    classes,
    sections,
    subjects,
    staff,
    gradingScales,
    venues,
    examSessions,
  };
}

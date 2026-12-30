import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AcademicClass,
  AcademicSection,
  AcademicSession,
  AcademicSubject,
  AcademicWing,
} from "./api";

export interface AcademicDirectory {
  sessions: AcademicSession[];
  activeSessionId: string | null;
  wings: AcademicWing[];
  classes: AcademicClass[];
  sections: AcademicSection[];
  subjects: AcademicSubject[];
  wingLabels: Record<string, string>;
  classLabels: Record<string, string>;
  sectionLabels: Record<string, string>;
  subjectLabels: Record<string, string>;
}

/**
 * Read-only server bootstrap for M5 Academic Management screens.
 * Scoped strictly to tenant_id; never mutates any records.
 */
export async function loadAcademicDirectory(tenantId: string): Promise<AcademicDirectory> {
  const db = createAdminClient();
  const [sessRes, wingRes, clsRes, secRes, subRes] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, starts_on, ends_on, is_active, status, created_at")
      .eq("tenant_id", tenantId)
      .order("starts_on", { ascending: false })
      .limit(50),
    db
      .from("academic_wings")
      .select("id, name, sort_order")
      .eq("tenant_id", tenantId)
      .order("sort_order", { ascending: true })
      .limit(100),
    db
      .from("classes")
      .select("id, wing_id, name, code, sort_order")
      .eq("tenant_id", tenantId)
      .order("sort_order", { ascending: true })
      .limit(200),
    db
      .from("sections")
      .select("id, class_id, name, capacity, room_label")
      .eq("tenant_id", tenantId)
      .order("name", { ascending: true })
      .limit(500),
    db
      .from("subjects")
      .select("id, name, code, subject_type")
      .eq("tenant_id", tenantId)
      .order("name", { ascending: true })
      .limit(300),
  ]);

  const sessions = ((sessRes.data ?? []) as AcademicSession[]).map((s) => ({
    ...s,
    status: s.status ?? (s.is_active ? "active" : "upcoming"),
  }));
  const wings = (wingRes.data ?? []) as AcademicWing[];
  const classes = (clsRes.data ?? []) as AcademicClass[];
  const sections = (secRes.data ?? []) as AcademicSection[];
  const subjects = (subRes.data ?? []) as AcademicSubject[];

  const wingLabels: Record<string, string> = {};
  for (const w of wings) wingLabels[w.id] = w.name;

  const classLabels: Record<string, string> = {};
  for (const c of classes) classLabels[c.id] = c.name;

  const sectionLabels: Record<string, string> = {};
  for (const s of sections) {
    const cls = classLabels[s.class_id] ?? "Class";
    sectionLabels[s.id] = `${cls} · ${s.name}`;
  }

  const subjectLabels: Record<string, string> = {};
  for (const sub of subjects) subjectLabels[sub.id] = `${sub.name} (${sub.code})`;

  const activeSession =
    sessions.find((s) => s.is_active || s.status === "active") ?? sessions[0] ?? null;

  return {
    sessions,
    activeSessionId: activeSession?.id ?? null,
    wings,
    classes,
    sections,
    subjects,
    wingLabels,
    classLabels,
    sectionLabels,
    subjectLabels,
  };
}

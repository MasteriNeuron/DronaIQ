import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export interface CurriculumDirectory {
  sessions: Array<{ id: string; name: string; starts_on: string; ends_on: string; is_active?: boolean }>;
  activeSessionId: string | null;
  classes: Array<{ id: string; name: string; code: string; sort_order: number }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
  subjects: Array<{ id: string; name: string; code: string; subject_type: string }>;
  classLabels: Record<string, string>;
  sectionLabels: Record<string, string>;
  subjectLabels: Record<string, string>;
}

/**
 * Read-only server bootstrap for M6 Curriculum & Lesson Planning screens.
 * Scoped strictly to tenant_id; never mutates any database state.
 */
export async function loadCurriculumDirectory(tenantId: string): Promise<CurriculumDirectory> {
  const db = createAdminClient();
  const [sessRes, clsRes, secRes, subRes] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, starts_on, ends_on, is_active")
      .eq("tenant_id", tenantId)
      .order("starts_on", { ascending: false })
      .limit(30),
    db
      .from("classes")
      .select("id, name, code, sort_order")
      .eq("tenant_id", tenantId)
      .order("sort_order", { ascending: true })
      .limit(200),
    db
      .from("sections")
      .select("id, class_id, name")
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

  const sessions = (sessRes.data ?? []) as CurriculumDirectory["sessions"];
  const classes = (clsRes.data ?? []) as CurriculumDirectory["classes"];
  const sections = (secRes.data ?? []) as CurriculumDirectory["sections"];
  const subjects = (subRes.data ?? []) as CurriculumDirectory["subjects"];

  const classLabels: Record<string, string> = {};
  for (const c of classes) classLabels[c.id] = c.name;

  const sectionLabels: Record<string, string> = {};
  for (const s of sections) {
    sectionLabels[s.id] = `${classLabels[s.class_id] ?? "Class"} ${s.name}`;
  }

  const subjectLabels: Record<string, string> = {};
  for (const sub of subjects) subjectLabels[sub.id] = `${sub.name} (${sub.code})`;

  const active = sessions.find((s) => s.is_active) ?? sessions[0] ?? null;

  return {
    sessions,
    activeSessionId: active?.id ?? null,
    classes,
    sections,
    subjects,
    classLabels,
    sectionLabels,
    subjectLabels,
  };
}

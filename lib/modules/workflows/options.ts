import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Kind } from "./kinds";

/** Choices for the request forms, read for ONE school with the server key. Lists are capped; nothing is cross-school. */
export interface Opt { id: string; label: string; meta?: string }
export interface RaiseOptions { guardianLinks: Opt[]; students: Opt[]; sections: Opt[]; campuses: Opt[]; sessions: Opt[]; staff: Opt[]; slots: (Opt & { staffId: string })[] }

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const safe = async <T>(q: PromiseLike<{ data: T[] | null; error: unknown }>) => { try { const { data, error } = await q; return error ? [] : data ?? []; } catch { return []; } };

export async function loadRaiseOptions(db: SupabaseClient, tenantId: string, kinds: readonly Kind[]): Promise<RaiseOptions> {
  const need = (k: Kind) => kinds.includes(k);
  const [links, students, sections, campuses, sessions, staff, slots] = await Promise.all([
    need("guardian_verification") ? safe<Record<string, unknown>>(db.from("student_guardians").select("id, relationship, guardians(full_name), students(full_name)").eq("tenant_id", tenantId).limit(300)) : [],
    need("student_transfer") ? safe<Record<string, unknown>>(db.from("students").select("id, full_name, admission_no").eq("tenant_id", tenantId).eq("status", "active").order("full_name").limit(1000)) : [],
    need("student_transfer") || need("promotion") ? safe<Record<string, unknown>>(db.from("sections").select("id, name, classes(name, sort_order)").eq("tenant_id", tenantId).limit(300)) : [],
    need("student_transfer") ? safe<Record<string, unknown>>(db.from("campuses").select("id, name").eq("tenant_id", tenantId).eq("status", "active").limit(50)) : [],
    need("promotion") ? safe<Record<string, unknown>>(db.from("academic_sessions").select("id, name").eq("tenant_id", tenantId).order("starts_on", { ascending: false }).limit(10)) : [],
    need("substitution") ? safe<Record<string, unknown>>(db.from("staff_profiles").select("id, full_name").eq("tenant_id", tenantId).eq("status", "active").order("full_name").limit(500)) : [],
    need("substitution") ? safe<Record<string, unknown>>(db.from("timetable_slots").select("id, staff_id, day_of_week, period_no, sections(name, classes(name))").eq("tenant_id", tenantId).eq("is_active", true).limit(1500)) : [],
  ]);
  const name = (x: unknown) => (x && typeof x === "object" && "name" in x ? String((x as { name: unknown }).name) : "");
  const full = (x: unknown) => (x && typeof x === "object" && "full_name" in x ? String((x as { full_name: unknown }).full_name) : "");
  return {
    guardianLinks: links.map((l) => ({ id: String(l.id), label: `${full(l.guardians)} (${String(l.relationship).replace("_", " ")}) for ${full(l.students)}` })),
    students: students.map((s) => ({ id: String(s.id), label: String(s.full_name), meta: String(s.admission_no ?? "") })),
    sections: sections.map((s) => ({ id: String(s.id), label: `${name(s.classes)} ${String(s.name)}`.trim() })).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
    campuses: campuses.map((c) => ({ id: String(c.id), label: String(c.name) })),
    sessions: sessions.map((s) => ({ id: String(s.id), label: String(s.name) })),
    staff: staff.map((s) => ({ id: String(s.id), label: String(s.full_name) })),
    slots: slots.map((s) => {
      const sec = s.sections as { name?: string; classes?: unknown } | null;
      return { id: String(s.id), staffId: String(s.staff_id), label: `${DAYS[Number(s.day_of_week)] ?? ""} period ${String(s.period_no)} · ${name(sec?.classes)} ${sec?.name ?? ""}`.trim() };
    }),
  };
}

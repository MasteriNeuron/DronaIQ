import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { normalizeClassroomLink } from "./engine";

export const createLinkSchema = z.object({
  class_id: z.string().uuid(),
  section_id: z.string().uuid().nullable().optional(),
  subject_id: z.string().uuid().nullable().optional(),
  label: z.string().trim().min(2).max(120),
  url: z.string().trim().min(4).max(500),
});
const COLS = "id, class_id, section_id, subject_id, label, url, link_kind, created_by, created_at";

export function createClassroomLinksService(db: SupabaseClient) {
  const isManager = (a: CampusOpsActor) => can(a.role, "classroom:manage") && a.role !== "teacher";

  /** Sections a teacher is assigned to, in any session. A teacher can only publish links for those. */
  async function teacherSections(a: CampusOpsActor): Promise<Set<string>> {
    const { data: staff } = await db.from("staff_profiles").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId).maybeSingle();
    if (!staff) return new Set();
    const { data } = await db.from("teacher_assignments").select("section_id").eq("tenant_id", a.tenantId).eq("staff_id", staff.id);
    return new Set((data ?? []).map((r) => r.section_id as string));
  }

  /** Classes a parent or student belongs to (current enrolments only). */
  async function familyClasses(a: CampusOpsActor): Promise<{ classes: Set<string>; sections: Set<string> }> {
    const ids = new Set<string>();
    if (a.role === "student") {
      const { data } = await db.from("students").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
      (data ?? []).forEach((s) => ids.add(s.id as string));
    } else {
      const { data: g } = await db.from("guardians").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
      const gids = (g ?? []).map((x) => x.id as string);
      if (gids.length) {
        const { data } = await db.from("student_guardians").select("student_id").eq("tenant_id", a.tenantId).in("guardian_id", gids);
        (data ?? []).forEach((s) => ids.add(s.student_id as string));
      }
    }
    const classes = new Set<string>(), sections = new Set<string>();
    if (ids.size) {
      const { data } = await db.from("student_enrollments").select("class_id, section_id").eq("tenant_id", a.tenantId).eq("enrollment_status", "enrolled").in("student_id", [...ids]);
      (data ?? []).forEach((e) => { classes.add(e.class_id as string); sections.add(e.section_id as string); });
    }
    return { classes, sections };
  }

  return {
    async create(a: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = createLinkSchema.parse(input);
      const link = normalizeClassroomLink(v.url);
      if (!link.ok) throw new ApiError(422, "invalid_link", link.reason);
      const { data: cls } = await db.from("classes").select("id").eq("tenant_id", a.tenantId).eq("id", v.class_id).maybeSingle();
      if (!cls) throw new ApiError(404, "not_found");
      if (v.section_id) {
        const { data: sec } = await db.from("sections").select("id").eq("tenant_id", a.tenantId).eq("id", v.section_id).eq("class_id", v.class_id).maybeSingle();
        if (!sec) throw new ApiError(404, "not_found");
      }
      if (!isManager(a)) {
        const mine = await teacherSections(a);
        if (!v.section_id || !mine.has(v.section_id)) throw new ApiError(403, "forbidden");
      }
      const { data, error } = await db.from("classroom_links").insert({ tenant_id: a.tenantId, class_id: v.class_id, section_id: v.section_id ?? null, subject_id: v.subject_id ?? null, label: v.label, url: link.url, link_kind: link.kind, created_by: a.userId }).select(COLS).single();
      if (error) throw new ApiError(500, "server_error");
      await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "classroom_link.created", resourceType: "classroom_link", resourceId: data.id as string, ipHash });
      return data;
    },

    /** Staff see all (optionally per class). Parents and students see only links for their own child's class or section. */
    async list(a: CampusOpsActor, f: { class_id?: string; section_id?: string } = {}) {
      let q = db.from("classroom_links").select(COLS).eq("tenant_id", a.tenantId).order("created_at", { ascending: false });
      if (f.class_id) q = q.eq("class_id", f.class_id);
      if (f.section_id) q = q.eq("section_id", f.section_id);
      const { data, error } = await q.limit(500);
      if (error) throw new ApiError(500, "server_error");
      const rows = data ?? [];
      if (a.role === "parent" || a.role === "student") {
        const mine = await familyClasses(a);
        return rows.filter((r) => mine.classes.has(r.class_id as string) && (!r.section_id || mine.sections.has(r.section_id as string)));
      }
      return rows;
    },

    async remove(a: CampusOpsActor, id: string, ipHash: string | null = null) {
      const { data: row } = await db.from("classroom_links").select("id, created_by, section_id").eq("tenant_id", a.tenantId).eq("id", id).maybeSingle();
      if (!row) throw new ApiError(404, "not_found");
      if (!isManager(a) && row.created_by !== a.userId) throw new ApiError(403, "forbidden");
      const { error } = await db.from("classroom_links").delete().eq("tenant_id", a.tenantId).eq("id", id);
      if (error) throw new ApiError(500, "server_error");
      await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "classroom_link.deleted", resourceType: "classroom_link", resourceId: id, ipHash });
      return { ok: true };
    },
  };
}
export type ClassroomLinksService = ReturnType<typeof createClassroomLinksService>;

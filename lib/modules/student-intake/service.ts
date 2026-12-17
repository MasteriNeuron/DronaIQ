import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { canAs, type TenantContext } from "@/lib/auth/rbac";
import { writeAuditLog } from "@/lib/modules/audit";
import type { SisService } from "@/lib/modules/sis/service";
import { intakeData, toStudentCreate, firstProblem, type IntakeData } from "@/lib/student-intake/schema";

/**
 * Student details from families, checked twice (migration 056):
 *   the class teacher shares a form link for a section -> a family submits -> the class teacher verifies (may correct)
 *   -> the principal or office approves with the admission number (a different person) -> the student is created.
 * Every read and write carries the school from the verified session; links are looked up only by their hash.
 */

export const LINK_DAYS = 30;
export const MAX_PER_LINK = 300;
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export type Actor = Pick<TenantContext, "tenantId" | "userId" | "role" | "designation">;
type Row = Record<string, unknown>;

/** Office staff and leadership work on every section; a teacher only on sections where they are the class teacher. */
async function mustHandleSection(db: SupabaseClient, a: Actor, sectionId: string) {
  if (canAs(a, "sis:write")) return;
  if (!canAs(a, "student_intake:verify")) throw new ApiError(403, "forbidden");
  const { data: staff } = await db.from("staff_profiles").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
  const ids = (staff ?? []).map((s) => s.id as string);
  if (!ids.length) throw new ApiError(403, "forbidden");
  const { data } = await db.from("teacher_assignments").select("id").eq("tenant_id", a.tenantId).eq("section_id", sectionId).eq("is_class_teacher", true).in("staff_id", ids).limit(1);
  if (!data?.length) throw new ApiError(403, "forbidden");
}

export function createStudentIntakeService(db: SupabaseClient, sis: SisService) {
  async function sectionsICanHandle(a: Actor): Promise<string[] | "all"> {
    if (canAs(a, "sis:write")) return "all";
    const { data: staff } = await db.from("staff_profiles").select("id").eq("tenant_id", a.tenantId).eq("user_id", a.userId);
    const ids = (staff ?? []).map((s) => s.id as string);
    if (!ids.length) return [];
    const { data } = await db.from("teacher_assignments").select("section_id").eq("tenant_id", a.tenantId).eq("is_class_teacher", true).in("staff_id", ids);
    return [...new Set((data ?? []).map((r) => r.section_id as string))];
  }

  async function submission(a: Actor, id: string): Promise<Row> {
    const { data } = await db.from("student_intake_submissions").select("*").eq("tenant_id", a.tenantId).eq("id", id).maybeSingle();
    if (!data) throw new ApiError(404, "not_found");
    return data;
  }

  return {
    sectionsICanHandle,

    /** A new form link for one section (the old open links for it keep working until they expire or are closed). */
    async createLink(a: Actor, sectionId: string): Promise<{ token: string; expiresAt: string }> {
      await mustHandleSection(db, a, sectionId);
      const { data: sess } = await db.from("academic_sessions").select("id, status, is_active").eq("tenant_id", a.tenantId).order("starts_on", { ascending: false });
      const session = (sess ?? []).find((s) => s.is_active || s.status === "active") ?? sess?.[0];
      if (!session) throw new ApiError(409, "conflict");
      const token = randomBytes(24).toString("base64url");
      const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000).toISOString();
      const { error } = await db.from("student_intake_links").insert({ tenant_id: a.tenantId, section_id: sectionId, academic_session_id: session.id, token_hash: hashToken(token), created_by: a.userId, expires_at: expiresAt });
      if (error) throw new ApiError(500, "server_error");
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "student_intake.link_created", resourceType: "section", resourceId: sectionId });
      return { token, expiresAt };
    },

    async closeLinks(a: Actor, sectionId: string) {
      await mustHandleSection(db, a, sectionId);
      await db.from("student_intake_links").update({ closed_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("section_id", sectionId).is("closed_at", null);
    },

    async listLinks(a: Actor, sectionId: string) {
      await mustHandleSection(db, a, sectionId);
      const { data } = await db.from("student_intake_links").select("id, expires_at, closed_at, created_at").eq("tenant_id", a.tenantId).eq("section_id", sectionId).order("created_at", { ascending: false }).limit(10);
      return data ?? [];
    },

    /** The queue: what this person may see, newest first. */
    async list(a: Actor, f: { status?: string; sectionId?: string }) {
      const mine = await sectionsICanHandle(a);
      let q = db.from("student_intake_submissions").select("id, section_id, status, data, verified_by, verified_at, decided_by, decided_at, reject_reason, student_id, created_at").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(500);
      if (f.status) q = q.eq("status", f.status);
      if (f.sectionId) q = q.eq("section_id", f.sectionId);
      if (mine !== "all") { if (!mine.length) return []; q = q.in("section_id", mine); }
      const { data } = await q;
      return data ?? [];
    },

    /** Check 1: the class teacher (or office) confirms the details, correcting them if needed. */
    async verify(a: Actor, id: string, corrected?: unknown) {
      const s = await submission(a, id);
      await mustHandleSection(db, a, String(s.section_id));
      if (s.status !== "submitted" && s.status !== "verified") throw new ApiError(409, "conflict");
      let data = s.data as IntakeData;
      if (corrected !== undefined) {
        const p = intakeData.safeParse(corrected);
        if (!p.success) throw new ApiError(422, "invalid_value", `${firstProblem(p.error).field}: ${firstProblem(p.error).message}`);
        data = p.data;
      }
      const { error } = await db.from("student_intake_submissions").update({ data, status: "verified", verified_by: a.userId, verified_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id);
      if (error) throw new ApiError(500, "server_error");
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "student_intake.verified", resourceType: "student_intake_submission", resourceId: id, metadata: { corrected: corrected !== undefined } });
    },

    async reject(a: Actor, id: string, reason: string) {
      const s = await submission(a, id);
      await mustHandleSection(db, a, String(s.section_id));
      if (s.status === "approved") throw new ApiError(409, "conflict");
      await db.from("student_intake_submissions").update({ status: "rejected", decided_by: a.userId, decided_at: new Date().toISOString(), reject_reason: reason.slice(0, 300), updated_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id);
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "student_intake.rejected", resourceType: "student_intake_submission", resourceId: id });
    },

    /** Check 2: someone else approves with the admission number; only now does the student enter the register. */
    async approve(a: Actor, id: string, input: { admissionNo: string; rollNo?: number | null }) {
      if (!canAs(a, "admissions:enroll")) throw new ApiError(403, "forbidden");
      const s = await submission(a, id);
      if (s.status !== "verified") throw new ApiError(409, "not_verified", "The class teacher must check these details first.");
      if (s.verified_by === a.userId) throw new ApiError(409, "same_person", "A second person must approve what you verified.");
      const { data: link } = await db.from("student_intake_links").select("academic_session_id").eq("tenant_id", a.tenantId).eq("id", s.link_id as string).maybeSingle();
      if (!link) throw new ApiError(404, "not_found");
      const plan = toStudentCreate(s.data as IntakeData, { admissionNo: input.admissionNo, sessionId: String(link.academic_session_id), sectionId: String(s.section_id), rollNo: input.rollNo ?? null });
      const made = await sis.createStudent({ tenantId: a.tenantId, userId: a.userId }, plan.create);
      const studentId = String((made.student as Row).id);
      for (const g of plan.moreGuardians) await sis.linkGuardian({ tenantId: a.tenantId, userId: a.userId }, studentId, g);
      const { error } = await db.from("student_intake_submissions").update({ status: "approved", decided_by: a.userId, decided_at: new Date().toISOString(), student_id: studentId, updated_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id);
      if (error) throw new ApiError(500, "server_error");
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "student_intake.approved", resourceType: "student_intake_submission", resourceId: id, metadata: { student_id: studentId } });
      return { studentId };
    },
  };
}
export type StudentIntakeService = ReturnType<typeof createStudentIntakeService>;

/** The public side: find an open link by its token, and file a family's answers against it. */
export function createPublicIntake(db: SupabaseClient) {
  async function openLink(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const { data } = await db.from("student_intake_links").select("id, tenant_id, section_id, expires_at, closed_at").eq("token_hash", hashToken(token)).maybeSingle();
    if (!data || data.closed_at || Date.parse(String(data.expires_at)) < Date.now()) return null;
    return data as { id: string; tenant_id: string; section_id: string };
  }
  return {
    openLink,
    async sectionLabel(tenantId: string, sectionId: string): Promise<string> {
      const { data: s } = await db.from("sections").select("name, class_id").eq("tenant_id", tenantId).eq("id", sectionId).maybeSingle();
      if (!s) return "";
      const { data: c } = await db.from("classes").select("name").eq("tenant_id", tenantId).eq("id", s.class_id as string).maybeSingle();
      return `${c?.name ?? "Class"} ${s.name}`;
    },
    async submit(link: { id: string; tenant_id: string; section_id: string }, data: IntakeData, ipHash: string | null) {
      const { count } = await db.from("student_intake_submissions").select("id", { count: "exact", head: true }).eq("tenant_id", link.tenant_id).eq("link_id", link.id);
      if ((count ?? 0) >= MAX_PER_LINK) return { ok: false as const, message: "This form has reached its limit. Please ask the class teacher for a new link." };
      const { error } = await db.from("student_intake_submissions").insert({ tenant_id: link.tenant_id, link_id: link.id, section_id: link.section_id, data, ip_hash: ipHash });
      return error ? { ok: false as const, message: "Could not save the form. Please try again." } : { ok: true as const };
    },
  };
}

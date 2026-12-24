import { createScope } from "@/lib/modules/scope";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { createReceptionService } from "@/lib/modules/reception/service";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { detectOverstayVisitors, type ActiveVisitorRecord } from "./engine";
import {
  approveVisitorSchema,
  createStudentPassSchema,
  createVisitorSchema,
  denyVisitorSchema,
  exitStudentPassSchema,
} from "./schemas";

const GATE_ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const STUDENT_PASS_SAFE_COLS =
  "id, tenant_id, pass_no, student_id, guardian_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, status, approved_by, approved_at, exited_at, gate_officer_id, created_by, created_at, updated_at";

export function createGateService(db: SupabaseClient) {
  const reception = createReceptionService(db as never);
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  /** The campuses a staff member may act in: null for the whole school, [] for none. The database resolves it from their own membership. */
  async function campusesOf(actor: CampusOpsActor): Promise<string[] | null> {
    const { data, error } = await db.rpc("sis_campus_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId });
    if (error) throw new ApiError(500, "server_error");
    const sc = (data ?? { mode: "none", campus_ids: [] }) as { mode: string; campus_ids: string[] };
    return sc.mode === "school_wide" ? null : sc.mode === "scoped" ? sc.campus_ids : [];
  }

  return {
    // -----------------------------------------------------------------------
    // Visitors
    // -----------------------------------------------------------------------
    async listVisitors(
      actor: CampusOpsActor,
      filters: { status?: string } = {},
    ) {
      let query = db
        .from("gate_visitors")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (!GATE_ADMIN_ROLES.has(actor.role)) {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) return [];
        query = query.eq("host_staff_id", staffId);
      }

      const campuses = await campusesOf(actor);
      if (campuses?.length === 0) return [];
      if (campuses) query = query.in("campus_id", campuses);

      if (filters.status) {
        query = query.eq("status", filters.status);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async listActiveVisitors(actor: CampusOpsActor, maxHours = 4) {
      let query = db
        .from("gate_visitors")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("status", "checked_in")
        .order("checked_in_at", { ascending: true });

      if (!GATE_ADMIN_ROLES.has(actor.role)) {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) return { items: [], overstay_count: 0 };
        query = query.eq("host_staff_id", staffId);
      }

      const campuses = await campusesOf(actor);
      if (campuses?.length === 0) return { items: [], overstay_count: 0 };
      if (campuses) query = query.in("campus_id", campuses);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");

      const evaluated = detectOverstayVisitors(
        (data ?? []) as ActiveVisitorRecord[],
        new Date(),
        maxHours,
      );

      return {
        items: evaluated.map((e) => ({
          ...e.visitor,
          checked_in_minutes: e.checked_in_minutes,
          is_overstay: e.is_overstay,
          overstay_minutes: e.overstay_minutes,
        })),
        overstay_count: evaluated.filter((e) => e.is_overstay).length,
      };
    },

    async listStudentPasses(
      actor: CampusOpsActor,
      filters: { student_id?: string; status?: string } = {},
    ) {
      let query = db
        .from("student_gate_passes")
        .select(STUDENT_PASS_SAFE_COLS)
        .eq("tenant_id", actor.tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (GATE_ADMIN_ROLES.has(actor.role)) {
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "parent") {
        const wardIds = await createScope(db).studentIdsFor(actor);
        if (wardIds.length === 0) return [];
        const scoped = filters.student_id ? wardIds.filter((id) => id === filters.student_id) : wardIds;
        if (scoped.length === 0) return [];
        query = query.in("student_id", scoped);
      } else if (actor.role === "student") {
        const { data: student } = await db
          .from("students")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("user_id", actor.userId)
          .maybeSingle();
        if (!student) return [];
        if (filters.student_id && filters.student_id !== student.id) return [];
        query = query.eq("student_id", student.id as string);
      } else if (actor.role === "teacher") {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) return [];
        const { data: assignments } = await db
          .from("teacher_assignments")
          .select("section_id, academic_session_id")
          .eq("tenant_id", actor.tenantId)
          .eq("staff_id", staffId);
        if (!assignments || assignments.length === 0) return [];
        const sectionIds = [...new Set(assignments.map((a) => a.section_id as string))];
        const { data: enrollments } = await db
          .from("student_enrollments")
          .select("student_id")
          .eq("tenant_id", actor.tenantId)
          .in("section_id", sectionIds)
          .eq("enrollment_status", "enrolled");
        const taughtIds = [...new Set((enrollments ?? []).map((e) => e.student_id as string))];
        if (taughtIds.length === 0) return [];
        const scoped = filters.student_id ? taughtIds.filter((id) => id === filters.student_id) : taughtIds;
        if (scoped.length === 0) return [];
        query = query.in("student_id", scoped);
      } else {
        throw new ApiError(403, "forbidden");
      }

      if (filters.status) {
        query = query.eq("status", filters.status);
      }

      // S13: office staff and teachers see the passes of the campuses they may act in (the database resolves that from their own membership). A parent or a student is
      // limited to their own family above and is not subject to a staff campus scope.
      if (GATE_ADMIN_ROLES.has(actor.role) || actor.role === "teacher") {
        const { data: scope, error: scopeErr } = await db.rpc("sis_campus_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId });
        if (scopeErr) throw new ApiError(500, "server_error");
        const sc = (scope ?? { mode: "none", campus_ids: [] }) as { mode: string; campus_ids: string[] };
        if (sc.mode === "none") return [];
        if (sc.mode === "scoped") query = query.in("campus_id", sc.campus_ids);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    // Visitor and early-pickup writes go through the reception functions (campus scope, restrictions, verified guardians, handover record).
    async createVisitor(actor: CampusOpsActor, input: unknown) {
      const v = createVisitorSchema.parse(input);
      const out = await reception.visits.create(actor, {
        visit_kind: "walk_in", visitor_type: v.visitor_type, visitor_name: v.visitor_name, phone: v.phone, purpose: v.purpose, host_staff_id: v.host_staff_id ?? undefined,
        id_proof_type: v.id_proof_type, id_proof_last4: v.id_proof_last4 ?? undefined, vehicle_no: v.vehicle_no ?? undefined,
      });
      return out;
    },
    async approveVisitor(actor: CampusOpsActor, visitorId: string, input: unknown) {
      const v = approveVisitorSchema.parse(input ?? {});
      return (await reception.visits.decide(actor, visitorId, { decision: "approve", badge_no: v.badge_no ?? undefined })).visit;
    },
    async denyVisitor(actor: CampusOpsActor, visitorId: string, input: unknown) {
      const v = denyVisitorSchema.parse(input);
      return (await reception.visits.decide(actor, visitorId, { decision: "deny", note: v.denial_reason })).visit;
    },
    async checkoutVisitor(actor: CampusOpsActor, visitorId: string) {
      return (await reception.visits.checkOut(actor, visitorId)).visit;
    },
    async createStudentPass(actor: CampusOpsActor, input: unknown) {
      const v = createStudentPassSchema.parse(input);
      if (!v.guardian_id) throw new ApiError(422, "invalid_value", "Choose the guardian from the student's family list");
      return (await reception.pickups.request(actor, { student_id: v.student_id, guardian_id: v.guardian_id, reason: v.reason, verification_method: v.verification_method })).pass;
    },
    async approveStudentPass(actor: CampusOpsActor, passId: string) {
      return (await reception.pickups.decide(actor, passId, { decision: "approve" })).pass;
    },
    async exitStudentPass(actor: CampusOpsActor, passId: string, input: unknown) {
      const v = exitStudentPassSchema.parse(input ?? {});
      return (await reception.pickups.handover(actor, passId, { otp: v.otp, id_checked: v.verification_method === "guardian_in_person" })).pass;
    },
  };
}

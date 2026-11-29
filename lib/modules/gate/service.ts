import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  detectOverstayVisitors,
  formatStudentPassNo,
  formatVisitorPassNo,
  hashPickupOtp,
  transitionVisitorStatus,
  validateEarlyPickupExit,
  verifyPickupOtp,
  type ActiveVisitorRecord,
} from "./engine";
import {
  approveStudentPassSchema,
  approveVisitorSchema,
  createStudentPassSchema,
  createVisitorSchema,
  denyVisitorSchema,
  exitStudentPassSchema,
  type VisitorStatus,
} from "./schemas";

const GATE_ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const STUDENT_PASS_SAFE_COLS =
  "id, tenant_id, pass_no, student_id, guardian_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, status, approved_by, approved_at, exited_at, gate_officer_id, created_by, created_at, updated_at";

export function createGateService(db: SupabaseClient) {
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  async function nextDailyPassNo(
    table: "gate_visitors" | "student_gate_passes",
    tenantId: string,
    formatter: (ymd: string, seq: number) => string,
  ): Promise<string> {
    const ymd = new Date().toISOString().slice(0, 10);
    const prefix = formatter(ymd, 1).replace(/001$/, "");
    const { count, error } = await db
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .like("pass_no", `${prefix}%`);

    if (error) throw new ApiError(500, "server_error");
    return formatter(ymd, (count ?? 0) + 1);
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

    async createVisitor(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createVisitorSchema.parse(input);
      const passNo = await nextDailyPassNo("gate_visitors", actor.tenantId, formatVisitorPassNo);

      const { data, error } = await db
        .from("gate_visitors")
        .insert({
          tenant_id: actor.tenantId,
          pass_no: passNo,
          visitor_name: parsed.visitor_name,
          phone: parsed.phone,
          visitor_type: parsed.visitor_type,
          id_proof_type: parsed.id_proof_type,
          id_proof_last4: parsed.id_proof_last4 ?? null,
          purpose: parsed.purpose,
          host_staff_id: parsed.host_staff_id ?? null,
          vehicle_no: parsed.vehicle_no ?? null,
          badge_no: parsed.badge_no ?? null,
          photo_storage_key: parsed.photo_storage_key ?? null,
          status: "pending_host_approval",
          logged_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid host_staff_id");
        if (error.code === "23505") throw new ApiError(409, "conflict");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.visitor.logged",
        resourceType: "gate_visitors",
        resourceId: data.id as string,
        ipHash,
        metadata: { pass_no: passNo, visitor_type: parsed.visitor_type },
      });

      return data;
    },

    async approveVisitor(actor: CampusOpsActor, visitorId: string, input: unknown, ipHash?: string) {
      const parsed = approveVisitorSchema.parse(input ?? {});

      const { data: current, error: fetchErr } = await db
        .from("gate_visitors")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      if (!GATE_ADMIN_ROLES.has(actor.role)) {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId || current.host_staff_id !== staffId) {
          throw new ApiError(403, "forbidden", "Only gate staff or the assigned host may approve this visitor");
        }
      }

      const transition = transitionVisitorStatus(current.status as VisitorStatus, "approve");
      if (!transition.ok) {
        throw new ApiError(409, "invalid_transition", transition.reason);
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("gate_visitors")
        .update({
          status: transition.nextStatus,
          approved_by: actor.userId,
          checked_in_at: nowIso,
          badge_no: parsed.badge_no !== undefined ? parsed.badge_no : current.badge_no,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.visitor.approved",
        resourceType: "gate_visitors",
        resourceId: visitorId,
        ipHash,
      });

      return data;
    },

    async denyVisitor(actor: CampusOpsActor, visitorId: string, input: unknown, ipHash?: string) {
      const parsed = denyVisitorSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("gate_visitors")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      if (!GATE_ADMIN_ROLES.has(actor.role)) {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId || current.host_staff_id !== staffId) {
          throw new ApiError(403, "forbidden");
        }
      }

      const transition = transitionVisitorStatus(current.status as VisitorStatus, "deny");
      if (!transition.ok) {
        throw new ApiError(409, "invalid_transition", transition.reason);
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("gate_visitors")
        .update({
          status: transition.nextStatus,
          approved_by: actor.userId,
          denial_reason: parsed.denial_reason,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.visitor.denied",
        resourceType: "gate_visitors",
        resourceId: visitorId,
        ipHash,
        metadata: { denial_reason: parsed.denial_reason },
      });

      return data;
    },

    async checkoutVisitor(actor: CampusOpsActor, visitorId: string, ipHash?: string) {
      const { data: current, error: fetchErr } = await db
        .from("gate_visitors")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const transition = transitionVisitorStatus(current.status as VisitorStatus, "checkout");
      if (!transition.ok) {
        throw new ApiError(409, "invalid_transition", transition.reason);
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("gate_visitors")
        .update({
          status: transition.nextStatus,
          checked_out_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", visitorId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.visitor.checked_out",
        resourceType: "gate_visitors",
        resourceId: visitorId,
        ipHash,
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Student Gate Passes (Child-Safe Early Pickup)
    // -----------------------------------------------------------------------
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
        const { data: guardian } = await db
          .from("guardians")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("user_id", actor.userId)
          .maybeSingle();
        if (!guardian) return [];

        const { data: links } = await db
          .from("student_guardians")
          .select("student_id")
          .eq("tenant_id", actor.tenantId)
          .eq("guardian_id", guardian.id as string);

        const wardIds = (links ?? []).map((l) => l.student_id as string);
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

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createStudentPass(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createStudentPassSchema.parse(input);
      const passNo = await nextDailyPassNo(
        "student_gate_passes",
        actor.tenantId,
        formatStudentPassNo,
      );

      // If guardian_id is provided, confirm guardian belongs to this student and is authorized for pickup
      if (parsed.guardian_id) {
        const { data: link } = await db
          .from("student_guardians")
          .select("can_pickup")
          .eq("tenant_id", actor.tenantId)
          .eq("student_id", parsed.student_id)
          .eq("guardian_id", parsed.guardian_id)
          .maybeSingle();

        if (!link) {
          throw new ApiError(422, "invalid_reference", "Guardian is not linked to this student");
        }
        if (!link.can_pickup) {
          throw new ApiError(403, "pickup_not_authorized", "This guardian does not have pickup authorization");
        }
      }

      const otpHash = parsed.otp ? hashPickupOtp(parsed.otp) : null;

      const { data, error } = await db
        .from("student_gate_passes")
        .insert({
          tenant_id: actor.tenantId,
          pass_no: passNo,
          student_id: parsed.student_id,
          guardian_id: parsed.guardian_id ?? null,
          pickup_person_name: parsed.pickup_person_name,
          pickup_person_phone: parsed.pickup_person_phone,
          relationship: parsed.relationship,
          reason: parsed.reason,
          verification_method: parsed.verification_method,
          otp_hash: otpHash,
          status: "pending_approval",
          created_by: actor.userId,
        })
        .select(STUDENT_PASS_SAFE_COLS)
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid student or guardian reference");
        if (error.code === "23505") throw new ApiError(409, "conflict");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.student_pass.created",
        resourceType: "student_gate_passes",
        resourceId: data.id as string,
        ipHash,
        metadata: { pass_no: passNo, student_id: parsed.student_id, verification_method: parsed.verification_method },
      });

      return data;
    },

    async approveStudentPass(actor: CampusOpsActor, passId: string, input: unknown, ipHash?: string) {
      const parsed = approveStudentPassSchema.parse(input ?? {});

      const { data: current, error: fetchErr } = await db
        .from("student_gate_passes")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", passId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");
      if (current.status !== "pending_approval") {
        throw new ApiError(409, "invalid_transition", `Pass is '${current.status}', expected 'pending_approval'`);
      }

      const method = parsed.verification_method ?? (current.verification_method as string);
      if (current.otp_hash && method === "otp_verified") {
        if (!parsed.otp || !verifyPickupOtp(parsed.otp, current.otp_hash as string)) {
          throw new ApiError(422, "invalid_otp", "Pickup OTP verification failed");
        }
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("student_gate_passes")
        .update({
          status: "approved",
          verification_method: method,
          approved_by: actor.userId,
          approved_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", passId)
        .select(STUDENT_PASS_SAFE_COLS)
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.student_pass.approved",
        resourceType: "student_gate_passes",
        resourceId: passId,
        ipHash,
        metadata: { student_id: current.student_id, verification_method: method },
      });

      return data;
    },

    async exitStudentPass(actor: CampusOpsActor, passId: string, input: unknown, ipHash?: string) {
      const parsed = exitStudentPassSchema.parse(input ?? {});

      const { data: current, error: fetchErr } = await db
        .from("student_gate_passes")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", passId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const method = parsed.verification_method ?? (current.verification_method as string);
      const guard = validateEarlyPickupExit({
        status: current.status as string,
        verification_method: method,
        approved_by: current.approved_by as string | null,
        approved_at: current.approved_at as string | null,
      });

      if (!guard.ok) {
        throw new ApiError(409, "early_pickup_blocked", guard.reason);
      }

      if (current.otp_hash && method === "otp_verified" && parsed.otp) {
        if (!verifyPickupOtp(parsed.otp, current.otp_hash as string)) {
          throw new ApiError(422, "invalid_otp", "Pickup OTP does not match");
        }
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("student_gate_passes")
        .update({
          status: "exited",
          exited_at: nowIso,
          gate_officer_id: actor.userId,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", passId)
        .select(STUDENT_PASS_SAFE_COLS)
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "gate.student_pass.exited",
        resourceType: "student_gate_passes",
        resourceId: passId,
        ipHash,
        metadata: { student_id: current.student_id, exited_at: nowIso },
      });

      return data;
    },
  };
}

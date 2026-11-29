import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  calculateLeaveDays,
  canCancelLeaveRequest,
  checkLeaveBalanceSufficiency,
  hasLeaveDateOverlap,
  type LeaveDateRange,
} from "./engine";
import {
  createLeavePolicySchema,
  createLeaveRequestSchema,
  reviewLeaveRequestSchema,
  type LeaveType,
} from "./schemas";

const OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff"]);

export function createLeaveService(db: SupabaseClient) {
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  return {
    async listPolicies(tenantId: string, academicSessionId?: string) {
      let query = db
        .from("leave_policies")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("leave_type", { ascending: true });

      if (academicSessionId) query = query.eq("academic_session_id", academicSessionId);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async upsertPolicy(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createLeavePolicySchema.parse(input);

      const { data, error } = await db
        .from("leave_policies")
        .upsert(
          {
            tenant_id: actor.tenantId,
            academic_session_id: parsed.academic_session_id,
            leave_type: parsed.leave_type,
            name: parsed.name,
            annual_quota: parsed.annual_quota,
            max_carry_forward: parsed.max_carry_forward,
            requires_document_after_days: parsed.requires_document_after_days ?? null,
            is_paid: parsed.is_paid,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "tenant_id,academic_session_id,leave_type", ignoreDuplicates: false },
        )
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid academic_session_id");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.leave_policy.upserted",
        resourceType: "leave_policies",
        resourceId: data.id as string,
        ipHash,
        metadata: { leave_type: parsed.leave_type, annual_quota: parsed.annual_quota },
      });

      return data;
    },

    async listBalances(
      actor: CampusOpsActor,
      filters: { academic_session_id?: string; staff_id?: string } = {},
    ) {
      let query = db
        .from("staff_leave_balances")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("leave_type", { ascending: true });

      if (OFFICE_ROLES.has(actor.role)) {
        if (filters.staff_id) query = query.eq("staff_id", filters.staff_id);
      } else {
        const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!myStaffId) return [];
        query = query.eq("staff_id", myStaffId);
      }

      if (filters.academic_session_id) {
        query = query.eq("academic_session_id", filters.academic_session_id);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async listRequests(
      actor: CampusOpsActor,
      filters: { academic_session_id?: string; staff_id?: string; status?: string } = {},
    ) {
      let query = db
        .from("staff_leave_requests")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (OFFICE_ROLES.has(actor.role)) {
        if (filters.staff_id) query = query.eq("staff_id", filters.staff_id);
      } else {
        const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!myStaffId) return [];
        query = query.eq("staff_id", myStaffId);
      }

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createRequest(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createLeaveRequestSchema.parse(input);
      const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
      const targetStaffId = OFFICE_ROLES.has(actor.role) && parsed.staff_id ? parsed.staff_id : myStaffId;

      if (!targetStaffId) {
        throw new ApiError(422, "staff_profile_required", "Staff profile is required to apply for leave");
      }

      const calc = calculateLeaveDays(parsed.starts_on, parsed.ends_on, parsed.is_half_day);
      if (!calc.ok) {
        throw new ApiError(422, "invalid_value", calc.reason);
      }

      // Check existing pending/approved overlaps
      const { data: existingReqs, error: existErr } = await db
        .from("staff_leave_requests")
        .select("id, starts_on, ends_on, status")
        .eq("tenant_id", actor.tenantId)
        .eq("staff_id", targetStaffId)
        .in("status", ["pending", "approved"]);

      if (existErr) throw new ApiError(500, "server_error");

      if (
        hasLeaveDateOverlap(
          { starts_on: parsed.starts_on, ends_on: parsed.ends_on },
          (existingReqs ?? []) as LeaveDateRange[],
          { conflictStatuses: ["pending", "approved"] },
        )
      ) {
        throw new ApiError(409, "conflict", "Leave dates overlap with an existing pending or approved request");
      }

      // Check policy document requirement if defined
      const { data: policy } = await db
        .from("leave_policies")
        .select("requires_document_after_days")
        .eq("tenant_id", actor.tenantId)
        .eq("academic_session_id", parsed.academic_session_id)
        .eq("leave_type", parsed.leave_type)
        .maybeSingle();

      if (
        policy &&
        policy.requires_document_after_days != null &&
        calc.days > Number(policy.requires_document_after_days) &&
        !parsed.attachment_storage_key
      ) {
        throw new ApiError(
          422,
          "document_required",
          `Supporting attachment_storage_key is required for leave exceeding ${policy.requires_document_after_days} day(s)`,
        );
      }

      // Check quota balance for non-LWP types
      if (parsed.leave_type !== "lwp") {
        const { data: balance } = await db
          .from("staff_leave_balances")
          .select("allocated_days, carried_forward_days, used_days")
          .eq("tenant_id", actor.tenantId)
          .eq("academic_session_id", parsed.academic_session_id)
          .eq("staff_id", targetStaffId)
          .eq("leave_type", parsed.leave_type)
          .maybeSingle();

        if (!balance) {
          throw new ApiError(409, "no_leave_balance", `No '${parsed.leave_type}' balance allocated for this session`);
        }

        const check = checkLeaveBalanceSufficiency({
          leaveType: parsed.leave_type as LeaveType,
          requestedDays: calc.days,
          allocatedDays: Number(balance.allocated_days),
          carriedForwardDays: Number(balance.carried_forward_days),
          usedDays: Number(balance.used_days),
        });
        if (!check.ok) {
          throw new ApiError(409, "insufficient_balance", check.reason);
        }
      }

      const { data, error } = await db
        .from("staff_leave_requests")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          staff_id: targetStaffId,
          leave_type: parsed.leave_type,
          starts_on: parsed.starts_on,
          ends_on: parsed.ends_on,
          is_half_day: parsed.is_half_day,
          total_days: calc.days,
          reason: parsed.reason,
          attachment_storage_key: parsed.attachment_storage_key ?? null,
          status: "pending",
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.leave.requested",
        resourceType: "staff_leave_requests",
        resourceId: data.id as string,
        ipHash,
        metadata: { staff_id: targetStaffId, leave_type: parsed.leave_type, total_days: calc.days },
      });

      return data;
    },

    async approveRequest(actor: CampusOpsActor, requestId: string, input: unknown) {
      const parsed = reviewLeaveRequestSchema.parse(input ?? {});

      const { data, error } = await db.rpc("approve_staff_leave", {
        p_tenant_id: actor.tenantId,
        p_request_id: requestId,
        p_reviewer_user_id: actor.userId,
        p_review_note: parsed.review_note ?? null,
      });

      if (error) {
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "P0409") throw new ApiError(409, "conflict", error.message);
        throw new ApiError(500, "server_error");
      }

      return data;
    },

    async rejectRequest(actor: CampusOpsActor, requestId: string, input: unknown, ipHash?: string) {
      const parsed = reviewLeaveRequestSchema.parse(input ?? {});
      const nowIso = new Date().toISOString();

      const { data, error } = await db
        .from("staff_leave_requests")
        .update({
          status: "rejected",
          reviewed_by: actor.userId,
          review_note: parsed.review_note ?? null,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(409, "invalid_transition", "Pending leave request not found");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.leave.rejected",
        resourceType: "staff_leave_requests",
        resourceId: requestId,
        ipHash,
      });

      return data;
    },

    async cancelRequest(actor: CampusOpsActor, requestId: string, ipHash?: string) {
      const { data: current, error: fetchErr } = await db
        .from("staff_leave_requests")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
      const isOwner = Boolean(myStaffId && current.staff_id === myStaffId);

      const guard = canCancelLeaveRequest({
        status: current.status as string,
        isOwner,
        actorRole: actor.role,
      });
      if (!guard.ok) {
        throw new ApiError(
          guard.statusCode,
          guard.statusCode === 403 ? "forbidden" : "invalid_transition",
          guard.reason,
        );
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("staff_leave_requests")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      // Refund used_days if an approved non-LWP leave was cancelled by office
      if (current.status === "approved" && current.leave_type !== "lwp") {
        const { data: bal } = await db
          .from("staff_leave_balances")
          .select("id, used_days")
          .eq("tenant_id", actor.tenantId)
          .eq("academic_session_id", current.academic_session_id as string)
          .eq("staff_id", current.staff_id as string)
          .eq("leave_type", current.leave_type as string)
          .maybeSingle();

        if (bal) {
          const refundedUsed = Math.max(0, Number(bal.used_days) - Number(current.total_days));
          await db
            .from("staff_leave_balances")
            .update({ used_days: refundedUsed, updated_at: nowIso })
            .eq("tenant_id", actor.tenantId)
            .eq("id", bal.id as string);
        }
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.leave.cancelled",
        resourceType: "staff_leave_requests",
        resourceId: requestId,
        ipHash,
        metadata: { previous_status: current.status },
      });

      return data;
    },
  };
}

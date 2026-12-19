import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { createEventCertificateAdapterV1 } from "./certificates";
import {
  cancelEventSchema,
  createEventSchema,
  eventCheckInSchema,
  eventConsentSchema,
  eventDecisionSchema,
  patchEventSchema,
  recordParticipationSchema,
} from "./schemas";
import { summarizeEventParticipations } from "./engine";

type EventRow = Record<string, unknown> & {
  id: string;
  tenant_id: string;
  title: string;
  starts_on: string;
  ends_on: string;
  calendar_type: string;
  category: string;
  approval_status: string;
  status: string;
};

const EVENT_MANAGERS = new Set(["super_admin", "principal", "admin_staff", "teacher", "trustee", "accountant"]);

function throwRpcError(error: { code?: string } | null): never {
  switch (error?.code) {
    case "P0404": throw new ApiError(404, "not_found");
    case "P0413": throw new ApiError(409, "event_capacity_reached");
    case "P0415": throw new ApiError(422, "event_eligibility_failed");
    case "P0451": throw new ApiError(409, "guardian_consent_required");
    case "P0503": throw new ApiError(503, "module_adapter_unavailable");
    case "P0409":
    case "23505": throw new ApiError(409, "conflict");
    case "42501": throw new ApiError(403, "forbidden");
    case "23503": throw new ApiError(422, "invalid_reference");
    case "23514":
    case "22023":
    case "22P02":
    case "22007":
    case "22008": throw new ApiError(422, "invalid_value");
    default: throw new ApiError(500, "server_error");
  }
}

export function createActivitiesEventsV1(db: SupabaseClient) {
  const certificates = createEventCertificateAdapterV1(db);
  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.rpc(name, args);
    if (error) throwRpcError(error);
    return data as T;
  }

  return {
    async listEvents(
      tenantId: string,
      filters: {
        academic_session_id?: string;
        status?: string;
        approval_status?: string;
        calendar_type?: string;
        category?: string;
        from?: string;
        to?: string;
        viewer_role?: string;
      } = {},
    ): Promise<EventRow[]> {
      let query = db
        .from("school_events")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("starts_on", { ascending: true })
        .limit(500);

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.status) query = query.eq("status", filters.status);
      if (filters.calendar_type) query = query.eq("calendar_type", filters.calendar_type);
      if (filters.category) query = query.eq("category", filters.category);
      if (filters.from) query = query.gte("ends_on", filters.from);
      if (filters.to) query = query.lte("starts_on", filters.to);

      const isManager = filters.viewer_role ? EVENT_MANAGERS.has(filters.viewer_role) : true;
      if (!isManager) {
        query = query.eq("approval_status", "approved").neq("status", "cancelled");
      } else if (filters.approval_status) {
        query = query.eq("approval_status", filters.approval_status);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return (data ?? []) as EventRow[];
    },

    async getEvent(tenantId: string, eventId: string, viewerRole: string) {
      const events = await this.listEvents(tenantId, { viewer_role: viewerRole });
      const event = events.find((item) => item.id === eventId);
      if (!event) throw new ApiError(404, "not_found");
      return event;
    },

    async createEvent(actor: CampusOpsActor, input: unknown) {
      const parsed = createEventSchema.parse(input);
      return rpc<EventRow>("activities_event_create_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_input: {
          ...parsed,
          starts_at: parsed.starts_at?.length === 5 ? `${parsed.starts_at}:00` : parsed.starts_at,
          ends_at: parsed.ends_at?.length === 5 ? `${parsed.ends_at}:00` : parsed.ends_at,
        },
      });
    },

    async updateEvent(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = patchEventSchema.parse(input);
      const patch = {
        ...parsed,
        starts_at: parsed.starts_at?.length === 5 ? `${parsed.starts_at}:00` : parsed.starts_at,
        ends_at: parsed.ends_at?.length === 5 ? `${parsed.ends_at}:00` : parsed.ends_at,
      };
      return rpc<EventRow>("activities_event_update_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_patch: patch,
      });
    },

    async decideEvent(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventDecisionSchema.parse(input);
      return rpc<EventRow>("activities_event_decide_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_decision: parsed.decision,
        p_comments: parsed.comments ?? null,
      });
    },

    async setEventStatus(actor: CampusOpsActor, eventId: string, status: "registration_open" | "completed") {
      return rpc<EventRow>("activities_event_status_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_status: status,
      });
    },

    async cancelEvent(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = cancelEventSchema.parse(input);
      return rpc<EventRow>("activities_event_cancel_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_reason: parsed.reason,
      });
    },

    async listEventParticipations(actor: CampusOpsActor, eventId: string, page = { limit: 50, offset: 0 }) {
      const limit = Math.min(200, Math.max(1, page.limit));
      const offset = Math.min(100_000, Math.max(0, page.offset));
      const empty = () => ({
        items: [],
        summary: { ...summarizeEventParticipations([]), total_participants: 0 },
        pagination: { limit, offset, total: 0, has_more: false },
      });
      let query = db
        .from("event_participations")
        .select("*", { count: "exact" })
        .eq("tenant_id", actor.tenantId)
        .eq("event_id", eventId)
        .order("created_at", { ascending: true })
        .range(offset, offset + limit - 1);

      if (!EVENT_MANAGERS.has(actor.role)) {
        if (actor.role === "student") {
          const { data, error } = await db.from("students").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
          if (error) throw new ApiError(500, "server_error");
          const ids = (data ?? []).map((row) => row.id as string);
          if (!ids.length) return empty();
          query = query.in("student_id", ids);
        } else if (actor.role === "parent") {
          const { data: guardians, error: guardianError } = await db
            .from("guardians").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
          if (guardianError) throw new ApiError(500, "server_error");
          const guardianIds = (guardians ?? []).map((row) => row.id as string);
          if (!guardianIds.length) return empty();
          const { data: links, error: linkError } = await db
            .from("student_guardians").select("student_id").eq("tenant_id", actor.tenantId).in("guardian_id", guardianIds);
          if (linkError) throw new ApiError(500, "server_error");
          const studentIds = (links ?? []).map((row) => row.student_id as string);
          if (!studentIds.length) return empty();
          query = query.in("student_id", studentIds);
        } else {
          const { data: staff, error: staffError } = await db
            .from("staff_profiles").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
          if (staffError) throw new ApiError(500, "server_error");
          const staffIds = (staff ?? []).map((row) => row.id as string);
          if (!staffIds.length) return empty();
          query = query.in("staff_id", staffIds);
        }
      }

      const { data, error, count } = await query;
      if (error) throw new ApiError(500, "server_error");
      const items = data ?? [];
      const total = count ?? 0;
      return {
        items,
        summary: { ...summarizeEventParticipations(items), total_participants: total },
        pagination: { limit, offset, total, has_more: offset + items.length < total },
      };
    },

    async registerEventParticipation(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = recordParticipationSchema.parse(input);
      let staffId = parsed.staff_id ?? null;
      if (!parsed.student_id && !staffId && actor.role === "teacher") {
        const { data, error } = await db.from("staff_profiles").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
        if (error) throw new ApiError(500, "server_error");
        staffId = (data?.id as string | undefined) ?? null;
      }
      const personId = parsed.student_id ?? staffId;
      if (!personId) throw new ApiError(422, "invalid_request", "A participant is required");

      return rpc<Record<string, unknown>>("activities_event_register_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_student_id: parsed.student_id ?? null,
        p_staff_id: staffId,
        p_idempotency_key: parsed.idempotency_key ?? `m24:${eventId}:${personId}`,
        p_house_id: parsed.house_id ?? null,
        p_club_id: parsed.club_id ?? null,
        p_role_or_category: parsed.role_or_category ?? null,
        p_remarks: parsed.remarks ?? null,
      });
    },

    async recordEventParticipation(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = recordParticipationSchema.parse(input);
      if (parsed.position_awarded && parsed.position_awarded !== "participant") {
        if (!parsed.student_id) throw new ApiError(422, "invalid_request", "Awards require a student participant");
        return rpc<Record<string, unknown>>("activities_event_award_v1", {
          p_tenant_id: actor.tenantId,
          p_actor_id: actor.userId,
          p_event_id: eventId,
          p_student_id: parsed.student_id,
          p_position: parsed.position_awarded,
          p_remarks: parsed.remarks ?? null,
        });
      }
      return this.registerEventParticipation(actor, eventId, parsed);
    },

    async recordEventConsent(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventConsentSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_consent_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_student_id: parsed.student_id,
        p_action: parsed.action,
      });
    },

    async checkInParticipant(actor: CampusOpsActor, eventId: string, participationId: string, input: unknown = {}) {
      const parsed = eventCheckInSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_checkin_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_participation_id: participationId,
        p_present: parsed.present,
      });
    },

    async cancelParticipation(actor: CampusOpsActor, eventId: string, participationId: string) {
      return rpc<Record<string, unknown>>("activities_event_participation_cancel_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
        p_participation_id: participationId,
      });
    },

    async eventHistory(tenantId: string, eventId: string) {
      const { data, error } = await db.from("event_activity_history")
        .select("*").eq("tenant_id", tenantId).eq("event_id", eventId)
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async eventApprovals(tenantId: string, eventId: string) {
      const { data, error } = await db.from("event_approvals")
        .select("*").eq("tenant_id", tenantId).eq("event_id", eventId)
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async requestEventCertificate(actor: CampusOpsActor, eventId: string, participationId: string) {
      return certificates.request(actor, eventId, participationId);
    },

    async eventReport(actor: CampusOpsActor, eventId: string) {
      const report = await rpc<Record<string, unknown>>("activities_event_report_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_event_id: eventId,
      });
      const { data: items, error } = await db.from("event_participations")
        .select("*").eq("tenant_id", actor.tenantId).eq("event_id", eventId)
        .order("created_at", { ascending: true }).limit(1000);
      if (error) throw new ApiError(500, "server_error");
      const participants = items ?? [];
      const summary = report.summary as { total_participants?: number } | undefined;
      return { ...report, participants, participants_truncated: (summary?.total_participants ?? 0) > participants.length };
    },

    async analytics(actor: CampusOpsActor, range: { from?: string; to?: string }) {
      return rpc<Record<string, unknown>>("activities_event_analytics_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_from: range.from ?? null,
        p_to: range.to ?? null,
      });
    },
  };
}

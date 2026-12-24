import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { createEventCertificateAdapterV1 } from "./certificates";
import {
  cancelEventSchema,
  eventAuditQuerySchema,
  eventBudgetDecisionSchema,
  eventBudgetLineSchema,
  eventGuestSchema,
  eventRemindersSchema,
  eventResourceDecisionSchema,
  eventResourceSchema,
  eventSupportSchema,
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
    /** What this person may see: the database applies campus, audience, eligibility and approval; nothing is filtered here. */
    async listEvents(
      tenantId: string,
      viewerId: string,
      filters: {
        academic_session_id?: string;
        status?: string;
        approval_status?: string;
        calendar_type?: string;
        category?: string;
        campus_id?: string;
        from?: string;
        to?: string;
      } = {},
    ): Promise<EventRow[]> {
      return rpc<EventRow[]>("activities_event_list_v1", { p_tenant_id: tenantId, p_actor_id: viewerId, p: { ...filters, limit: 500 } });
    },

    async getEvent(tenantId: string, eventId: string, viewerId: string) {
      return rpc<EventRow>("activities_event_get_v1", { p_tenant_id: tenantId, p_actor_id: viewerId, p_event_id: eventId });
    },

    /** Throws 404 when the person cannot see the event, 403 when they can see it but not at this level. */
    async eventAccess(actor: CampusOpsActor, eventId: string, mode: "view" | "roster" | "manage" = "view") {
      return rpc<{ access: "manage" | "staff" | "family"; role: string; campus_id: string | null }>("activities_event_access_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p_mode: mode,
      });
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
      const { access } = await this.eventAccess(actor, eventId, "view");
      let query = db
        .from("event_participations")
        .select("*", { count: "exact" })
        .eq("tenant_id", actor.tenantId)
        .eq("event_id", eventId)
        .order("created_at", { ascending: true })
        .range(offset, offset + limit - 1);

      if (access === "family") {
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
          return empty();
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

    async eventHistory(actor: CampusOpsActor, eventId: string) {
      await this.eventAccess(actor, eventId, "roster");
      const { data, error } = await db.from("event_activity_history")
        .select("*").eq("tenant_id", actor.tenantId).eq("event_id", eventId)
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async eventApprovals(actor: CampusOpsActor, eventId: string) {
      await this.eventAccess(actor, eventId, "roster");
      const { data, error } = await db.from("event_approvals")
        .select("*").eq("tenant_id", actor.tenantId).eq("event_id", eventId)
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async requestEventCertificate(actor: CampusOpsActor, eventId: string, participationId: string) {
      return certificates.request(actor, eventId, participationId);
    },

    async eventReport(actor: CampusOpsActor, eventId: string) {
      await this.eventAccess(actor, eventId, "roster");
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

    // ---- resources, budget, support, guests, reminders and the audit list ----
    async listResources(actor: CampusOpsActor, eventId: string) {
      return rpc<{ items: unknown[] }>("activities_event_resource_list_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId });
    },

    async saveResource(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventResourceSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_resource_save_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p: parsed });
    },

    async decideResource(actor: CampusOpsActor, resourceId: string, input: unknown) {
      const parsed = eventResourceDecisionSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_resource_decide_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_resource_id: resourceId, p_decision: parsed.decision, p_note: parsed.note ?? null,
      });
    },

    async getBudget(actor: CampusOpsActor, eventId: string) {
      return rpc<Record<string, unknown>>("activities_event_budget_get_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId });
    },

    async saveBudgetLine(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventBudgetLineSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_budget_save_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p: parsed });
    },

    async decideBudget(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventBudgetDecisionSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_budget_decide_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p_action: parsed.action, p_note: parsed.note ?? null,
      });
    },

    async requestSupport(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventSupportSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_support_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p: parsed });
    },

    async inviteGuest(actor: CampusOpsActor, eventId: string, input: unknown) {
      const parsed = eventGuestSchema.parse(input);
      return rpc<Record<string, unknown>>("activities_event_guest_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId, p: parsed });
    },

    async eventExtras(actor: CampusOpsActor, eventId: string) {
      return rpc<{ support: unknown[]; guests: unknown[] }>("activities_event_extras_list_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_event_id: eventId });
    },

    async runReminders(actor: CampusOpsActor, input: unknown = {}) {
      const parsed = eventRemindersSchema.parse(input);
      return rpc<{ on: string; events: number; reminders_sent: number }>("activities_event_reminders_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_on: parsed.on ?? null });
    },

    async auditList(actor: CampusOpsActor, query: unknown) {
      const parsed = eventAuditQuerySchema.parse(query);
      return rpc<{ items: unknown[]; limit: number; offset: number }>("activities_event_audit_list_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p: parsed });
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

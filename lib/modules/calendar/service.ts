import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  calculateWorkingDaysRange,
  detectEventConflicts,
  generateIcsFeed,
  seedIndianNationalHolidays,
  type CalendarEventRecord,
  type CalendarPolicy,
} from "./engine";
import {
  createCalendarEventSchema,
  patchCalendarEventSchema,
  seedNationalHolidaysSchema,
  upsertCalendarPolicySchema,
  workingDaysQuerySchema,
} from "./schemas";

export interface CalendarActor {
  tenantId: string;
  userId: string;
  role: string;
}

const ADMIN_VIEW = new Set(["super_admin", "principal", "admin_staff"]);
/** Which calendar audiences a viewer role may see ('public' = the unauthenticated token feed). */
export function audienceAllows(viewerRole: string, audience: string): boolean {
  if (ADMIN_VIEW.has(viewerRole) || audience === "all") return true;
  if (viewerRole === "public") return false;
  if (viewerRole === "student") return audience === "students";
  if (viewerRole === "parent") return audience === "parents";
  return audience === "staff";
}

export function hashIcsToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createCalendarService(db: SupabaseClient) {
  return {
    async getPolicy(tenantId: string, academicYearLabel: string) {
      const { data, error } = await db
        .from("school_calendar_policies")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("academic_year_label", academicYearLabel)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (data) return data;

      return {
        tenant_id: tenantId,
        academic_year_label: academicYearLabel,
        weekly_off_days: [0],
        off_saturdays: [2, 4],
        default_start_time: "08:00:00",
        default_end_time: "14:00:00",
        ics_feed_token_hash: null,
      };
    },

    async upsertPolicy(actor: CalendarActor, input: unknown) {
      const parsed = upsertCalendarPolicySchema.parse(input);
      let rawToken: string | undefined;
      let tokenHash: string | undefined;

      if (parsed.rotate_ics_token) {
        rawToken = randomBytes(24).toString("base64url");
        tokenHash = hashIcsToken(rawToken);
      }

      const payload: Record<string, unknown> = {
        tenant_id: actor.tenantId,
        academic_year_label: parsed.academic_year_label,
        weekly_off_days: parsed.weekly_off_days,
        off_saturdays: parsed.off_saturdays,
        default_start_time: parsed.default_start_time,
        default_end_time: parsed.default_end_time,
        updated_at: new Date().toISOString(),
      };
      if (tokenHash) payload.ics_feed_token_hash = tokenHash;

      const { data, error } = await db
        .from("school_calendar_policies")
        .upsert(payload, { onConflict: "tenant_id,academic_year_label" })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "calendar.policy.upserted",
        resourceType: "school_calendar_policies",
        resourceId: data.id as string,
        metadata: { academic_year_label: parsed.academic_year_label },
      });

      return rawToken ? { ...data, ics_feed_token: rawToken } : data;
    },

    async listEvents(
      tenantId: string,
      filters: { academic_year?: string; event_type?: string; from?: string; to?: string; viewer_role?: string; viewer_id?: string },
    ) {
      let query = db
        .from("school_calendar_events")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("starts_on", { ascending: true });

      if (filters.academic_year) query = query.eq("academic_year_label", filters.academic_year);
      if (filters.event_type) query = query.eq("event_type", filters.event_type);
      if (filters.from) query = query.gte("ends_on", filters.from);
      if (filters.to) query = query.lte("starts_on", filters.to);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      const rows = data ?? [];
      let activityEvents: Array<Record<string, unknown>> = [];
      if (!filters.event_type || filters.event_type === "event") {
        let sessionQuery = db.from("academic_sessions").select("id, name").eq("tenant_id", tenantId);
        if (filters.academic_year) sessionQuery = sessionQuery.eq("name", filters.academic_year);
        const { data: sessions, error: sessionError } = await sessionQuery;
        if (sessionError) throw new ApiError(500, "server_error");
        const sessionNames = new Map((sessions ?? []).map((session) => [session.id as string, session.name as string]));
        if (sessionNames.size > 0) {
          // A signed-in viewer sees what the events module says they may see (campus, audience, eligibility). The public token feed
          // and internal callers see only school-wide, school-visible events.
          let scheduled: Array<Record<string, unknown>> = [];
          if (filters.viewer_id) {
            const { data: visible, error: visibleError } = await db.rpc("activities_event_list_v1", {
              p_tenant_id: tenantId,
              p_actor_id: filters.viewer_id,
              p: { from: filters.from ?? null, to: filters.to ?? null, limit: 500 },
            });
            if (visibleError) throw new ApiError(500, "server_error");
            scheduled = ((visible ?? []) as Array<Record<string, unknown>>).filter((event) =>
              event.approval_status === "approved" && event.status !== "cancelled" && sessionNames.has(event.academic_session_id as string));
          } else {
            let activityQuery = db.from("school_events")
              .select("id, academic_session_id, title, description, starts_on, ends_on, calendar_type, category")
              .eq("tenant_id", tenantId)
              .eq("approval_status", "approved")
              .neq("status", "cancelled")
              .eq("visibility", "school")
              .is("campus_id", null)
              .in("academic_session_id", [...sessionNames.keys()])
              .order("starts_on", { ascending: true })
              .limit(500);
            if (filters.from) activityQuery = activityQuery.gte("ends_on", filters.from);
            if (filters.to) activityQuery = activityQuery.lte("starts_on", filters.to);
            const { data: scheduledRows, error: activityError } = await activityQuery;
            if (activityError) throw new ApiError(500, "server_error");
            scheduled = (scheduledRows ?? []) as Array<Record<string, unknown>>;
          }
          activityEvents = scheduled.map((event) => ({
            id: `activity:${event.id}`,
            academic_year_label: sessionNames.get(event.academic_session_id as string) ?? "",
            title: event.title,
            description: event.description,
            event_type: "event",
            starts_on: event.starts_on,
            ends_on: event.ends_on,
            is_school_closed: false,
            audience: "all",
            target_tags: [],
            calendar_type: event.calendar_type,
            category: event.category,
            source: "school_event",
          }));
        }
      }
      // Staff-only, student-only and parent-only events are not shown to everyone else.
      return [...rows.filter((e) => !filters.viewer_role || audienceAllows(filters.viewer_role, String(e.audience))), ...activityEvents]
        .sort((a, b) => String(a.starts_on).localeCompare(String(b.starts_on)));
    },

    async createEvent(actor: CalendarActor, input: unknown) {
      const parsed = createCalendarEventSchema.parse(input);

      const existing = await this.listEvents(actor.tenantId, {
        academic_year: parsed.academic_year_label,
        from: parsed.starts_on,
        to: parsed.ends_on,
      });
      const warnings = detectEventConflicts(parsed, existing as CalendarEventRecord[]);

      const { data, error } = await db
        .from("school_calendar_events")
        .insert({
          tenant_id: actor.tenantId,
          academic_year_label: parsed.academic_year_label,
          title: parsed.title,
          title_hi: parsed.title_hi ?? null,
          description: parsed.description ?? null,
          event_type: parsed.event_type,
          starts_on: parsed.starts_on,
          ends_on: parsed.ends_on,
          is_school_closed: parsed.is_school_closed,
          audience: parsed.audience,
          target_tags: parsed.target_tags,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "calendar.event.created",
        resourceType: "school_calendar_events",
        resourceId: data.id as string,
        metadata: { event_type: parsed.event_type, starts_on: parsed.starts_on, ends_on: parsed.ends_on },
      });

      return { event: data, warnings };
    },

    async updateEvent(actor: CalendarActor, id: string, input: unknown) {
      const parsed = patchCalendarEventSchema.parse(input);
      const { data: existing, error: fetchErr } = await db
        .from("school_calendar_events")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");

      const nextStarts = parsed.starts_on ?? (existing.starts_on as string);
      const nextEnds = parsed.ends_on ?? (existing.ends_on as string);
      if (nextEnds < nextStarts) throw new ApiError(422, "invalid_value", "ends_on must be on or after starts_on");

      const { data, error } = await db
        .from("school_calendar_events")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "calendar.event.updated",
        resourceType: "school_calendar_events",
        resourceId: id,
      });

      return data;
    },

    async deleteEvent(actor: CalendarActor, id: string) {
      const { data, error } = await db
        .from("school_calendar_events")
        .delete()
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("id")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "calendar.event.deleted",
        resourceType: "school_calendar_events",
        resourceId: id,
      });

      return { deleted: true, id };
    },

    async seedNationalHolidays(actor: CalendarActor, input: unknown) {
      const parsed = seedNationalHolidaysSchema.parse(input);
      const holidays = seedIndianNationalHolidays(parsed.academic_year_label);
      const existing = await this.listEvents(actor.tenantId, { academic_year: parsed.academic_year_label });
      const existingKeys = new Set(
        (existing as CalendarEventRecord[]).map((e) => `${e.title.toLowerCase()}::${e.starts_on}`),
      );

      const toInsert = holidays
        .filter((h) => !existingKeys.has(`${h.title.toLowerCase()}::${h.starts_on}`))
        .map((h) => ({
          tenant_id: actor.tenantId,
          academic_year_label: h.academic_year_label,
          title: h.title,
          title_hi: h.title_hi ?? null,
          description: h.description ?? null,
          event_type: h.event_type,
          starts_on: h.starts_on,
          ends_on: h.ends_on,
          is_school_closed: h.is_school_closed,
          audience: h.audience,
          target_tags: h.target_tags ?? [],
          created_by: actor.userId,
        }));

      if (toInsert.length === 0) {
        return { inserted: 0, events: [] };
      }

      const { data, error } = await db.from("school_calendar_events").insert(toInsert).select("*");
      if (error) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "calendar.holidays.seeded",
        resourceType: "school_calendar_events",
        metadata: { academic_year_label: parsed.academic_year_label, inserted: data?.length ?? 0 },
      });

      return { inserted: data?.length ?? 0, events: data ?? [] };
    },

    async getWorkingDays(tenantId: string, queryInput: unknown) {
      const q = workingDaysQuerySchema.parse(queryInput);
      const yearLabel = q.academic_year ?? inferAcademicYearFromDate(q.from);
      const policy = (await this.getPolicy(tenantId, yearLabel)) as CalendarPolicy;
      const events = (await this.listEvents(tenantId, {
        from: q.from,
        to: q.to,
      })) as CalendarEventRecord[];

      return calculateWorkingDaysRange(q.from, q.to, policy, events);
    },

    /** `viewerRole` limits the feed to events that role may see; the token feed is public, so it only carries 'all' events. */
    async exportIcs(tenantId: string, academicYearLabel?: string, viewerRole?: string) {
      const { data: tenant } = await db.from("tenants").select("name").eq("id", tenantId).maybeSingle();
      const events = (await this.listEvents(tenantId, { academic_year: academicYearLabel, viewer_role: viewerRole })) as CalendarEventRecord[];
      return generateIcsFeed((tenant?.name as string) ?? "DronaIQ School", events);
    },

    async exportIcsByToken(rawToken: string, academicYearLabel?: string) {
      const tokenHash = hashIcsToken(rawToken);
      const { data: policy, error } = await db
        .from("school_calendar_policies")
        .select("tenant_id, academic_year_label")
        .eq("ics_feed_token_hash", tokenHash)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!policy) throw new ApiError(401, "invalid_token");

      return this.exportIcs(policy.tenant_id as string, academicYearLabel ?? (policy.academic_year_label as string), "public");
    },
  };
}

function inferAcademicYearFromDate(ymd: string): string {
  const [yStr, mStr] = ymd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

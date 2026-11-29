import { z } from "zod";
import type { TenantContext } from "@/lib/auth/rbac";
import { call, type Rpc } from "@/lib/db/rpc";
import type { ParentTransportSummary, TransportOperationsSnapshot } from "./types";

const uuid = z.string().uuid();
const routeData = z.object({
  route_code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  vehicle_id: uuid.nullable().optional(),
  driver_id: uuid,
  attendant_id: uuid.nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
  morning_start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  afternoon_start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
});
const routePatch = routeData.partial().refine((value) => Object.keys(value).length > 0);
const stopData = z.array(z.object({
  id: uuid.optional(),
  stop_order: z.number().int().min(1),
  name: z.string().trim().min(1).max(120),
  landmark: z.string().trim().max(250).nullable().optional(),
  scheduled_pickup_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  scheduled_drop_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
})).max(200);
const assignmentData = z.object({
  student_id: uuid,
  route_id: uuid,
  pickup_stop_id: uuid,
  drop_stop_id: uuid,
  effective_from: z.string().date().optional(),
  effective_to: z.string().date().nullable().optional(),
  status: z.enum(["active", "paused", "ended"]).optional(),
});
const assignmentPatch = assignmentData.partial().refine((value) => Object.keys(value).length > 0);
const tripData = z.object({
  route_id: uuid,
  vehicle_id: uuid.optional(),
  trip_date: z.string().date().optional(),
  direction: z.enum(["pickup", "drop"]),
});
const progressData = z.object({
  stop_id: uuid,
  delay_minutes: z.number().int().min(0).nullable().optional(),
  freshness_note: z.string().trim().max(500).nullable().optional(),
});
const boardingData = z.object({
  student_id: uuid,
  stop_id: uuid,
  event_type: z.enum(["boarded", "alighted", "absent"]),
});
const noticeData = z.object({
  route_id: uuid.nullable().optional(),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2000),
  severity: z.enum(["info", "delay", "urgent"]).optional(),
  expires_at: z.string().datetime({ offset: true }),
});

export function createTransportOperationsService(db: Rpc) {
  return {
    snapshot(ctx: TenantContext) {
      return call<TransportOperationsSnapshot>(db, "transport_principal_summary", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId,
      });
    },
    parentSummary(ctx: TenantContext) {
      return call<ParentTransportSummary>(db, "transport_parent_summary", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId,
      });
    },
    createRoute(ctx: TenantContext, input: unknown) {
      return call(db, "transport_route_upsert", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: routeData.parse(input),
      });
    },
    updateRoute(ctx: TenantContext, routeId: string, input: unknown) {
      return call(db, "transport_route_upsert", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: routePatch.parse(input), p_route_id: uuid.parse(routeId),
      });
    },
    replaceStops(ctx: TenantContext, routeId: string, input: unknown) {
      return call(db, "transport_stops_replace", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_route_id: uuid.parse(routeId), p_stops: stopData.parse(input),
      });
    },
    createAssignment(ctx: TenantContext, input: unknown) {
      return call(db, "transport_assignment_upsert", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: assignmentData.parse(input),
      });
    },
    updateAssignment(ctx: TenantContext, assignmentId: string, input: unknown) {
      return call(db, "transport_assignment_upsert", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: assignmentPatch.parse(input), p_assignment_id: uuid.parse(assignmentId),
      });
    },
    startTrip(ctx: TenantContext, input: unknown) {
      return call(db, "transport_trip_start", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: tripData.parse(input),
      });
    },
    progressTrip(ctx: TenantContext, tripId: string, input: unknown) {
      const value = progressData.parse(input);
      return call(db, "transport_trip_progress", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_trip_id: uuid.parse(tripId),
        p_stop_id: value.stop_id, p_delay_minutes: value.delay_minutes ?? null,
        p_freshness_note: value.freshness_note ?? null,
      });
    },
    completeTrip(ctx: TenantContext, tripId: string) {
      return call(db, "transport_trip_complete", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_trip_id: uuid.parse(tripId),
      });
    },
    recordBoarding(ctx: TenantContext, tripId: string, input: unknown) {
      const value = boardingData.parse(input);
      return call(db, "transport_boarding_record", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_trip_id: uuid.parse(tripId),
        p_student_id: value.student_id, p_stop_id: value.stop_id, p_event_type: value.event_type,
      });
    },
    createNotice(ctx: TenantContext, input: unknown) {
      return call(db, "transport_notice_upsert", {
        p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: noticeData.parse(input),
      });
    },
  };
}

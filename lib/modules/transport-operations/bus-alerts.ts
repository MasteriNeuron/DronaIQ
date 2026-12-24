import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import type { NotifyRequest, DispatchOutcome } from "@/core/notifications/types";
import { alertIdempotencyKey, alertsForStop, type StopAlert } from "./alerts";

export const stopReachedSchema = z.object({ stop_id: z.string().uuid() });
export type Notify = (req: NotifyRequest) => Promise<DispatchOutcome[]>;

export const BUS_EVENTS = { arrived: "transport.bus_arrived", approaching: "transport.bus_approaching" } as const;

/**
 * When the driver taps "reached stop", warn the parents of children waiting at that stop and the next one.
 * Pickup trips notify the pickup stop; drop trips notify the drop stop. Children already on or off the bus are skipped.
 * The channel (WhatsApp, SMS, push) is chosen by the school's notification routes, not here.
 */
export type BusPush = (tenantId: string, userIds: string[], payload: { title: string; body: string; url: string; tag: string }) => Promise<{ sent: number }>;

export function createBusAlertsService(db: SupabaseClient, deps: { notify: Notify; schoolName: (tenantId: string) => Promise<string>; /** Free phone alerts for parents who turned them on. Optional. */ push?: BusPush }) {
  return {
    async onStopReached(tenantId: string, tripId: string, input: unknown, opts: { leadStops?: number } = {}) {
      const { stop_id } = stopReachedSchema.parse(input);
      const { data: trip } = await db.from("transport_trips").select("id, route_id, vehicle_id, direction, status").eq("tenant_id", tenantId).eq("id", tripId).maybeSingle();
      if (!trip) throw new ApiError(404, "not_found");
      if (trip.status !== "in_progress") throw new ApiError(409, "trip_not_in_progress");

      const { data: stopRows, error } = await db.from("transport_stops").select("id, stop_order, name").eq("tenant_id", tenantId).eq("route_id", trip.route_id).order("stop_order");
      if (error) throw new ApiError(500, "server_error");
      const stops = (stopRows ?? []).map((s) => ({ id: s.id as string, sequence: s.stop_order as number, name: s.name as string }));
      const here = stops.find((s) => s.id === stop_id);
      if (!here) throw new ApiError(404, "not_found");
      const alerts = alertsForStop(stops, here.sequence, opts.leadStops ?? 1);
      if (!alerts.length) return { alerts: 0, notified: 0, skipped: 0 };

      const { data: vehicle } = await db.from("transport_vehicles").select("reg_no").eq("tenant_id", tenantId).eq("id", trip.vehicle_id).maybeSingle();
      const stopCol = trip.direction === "pickup" ? "pickup_stop_id" : "drop_stop_id";
      const byStop = new Map<string, StopAlert>(alerts.map((a) => [a.stopId, a]));

      const { data: assigned } = await db.from("student_transport_assignments").select(`student_id, ${stopCol}`)
        .eq("tenant_id", tenantId).eq("route_id", trip.route_id).eq("status", "active").in(stopCol, [...byStop.keys()]);
      const waiting = (assigned ?? []) as unknown as Record<string, string>[];
      if (!waiting.length) return { alerts: alerts.length, notified: 0, skipped: 0 };

      // Skip children who are already on (pickup) / off (drop) the bus, or marked absent today.
      const doneType = trip.direction === "pickup" ? "boarded" : "alighted";
      const { data: events } = await db.from("transport_boarding_events").select("student_id, event_type").eq("tenant_id", tenantId).eq("trip_id", tripId).in("event_type", [doneType, "absent"]);
      const skip = new Set((events ?? []).map((e) => e.student_id as string));
      const studentIds = waiting.map((w) => w.student_id!).filter((id) => !skip.has(id));
      if (!studentIds.length) return { alerts: alerts.length, notified: 0, skipped: waiting.length };

      const [{ data: students }, allowed] = await Promise.all([
        db.from("students").select("id, full_name").eq("tenant_id", tenantId).in("id", studentIds),
        // Only guardians Module 4 lets the school contact about this child's transport
        db.rpc("transport_alert_links_v1", { p_tenant_id: tenantId, p_student_ids: studentIds }),
      ]);
      if (allowed.error) throw new Error("guardian contact check failed");   // send nothing rather than to everyone linked
      const links = (allowed.data ?? []) as { student_id: string; guardian_id: string }[];
      const guardianIds = [...new Set((links ?? []).map((l) => l.guardian_id as string))];
      const { data: guardians } = guardianIds.length ? await db.from("guardians").select("id, phone, user_id").eq("tenant_id", tenantId).in("id", guardianIds) : { data: [] };
      const phoneOf = new Map((guardians ?? []).map((g) => [g.id as string, g.phone as string | null]));
      const userOf = new Map((guardians ?? []).map((g) => [g.id as string, (g as { user_id?: string | null }).user_id ?? null]));
      const nameOf = new Map((students ?? []).map((s) => [s.id as string, (s.full_name as string).split(/\s+/)[0]!]));

      const school = await deps.schoolName(tenantId);
      let notified = 0, pushed = 0, skipped = waiting.length - studentIds.length;
      for (const w of waiting) {
        const studentId = w.student_id!;
        if (skip.has(studentId)) continue;
        const alert = byStop.get(w[stopCol]!);
        if (!alert) continue;
        const gs = (links ?? []).filter((l) => l.student_id === studentId);
        let sent = false, fresh = false, noRoute = false;
        const pushUsers: string[] = [];
        for (const g of gs) {
          const uid = userOf.get(g.guardian_id as string);
          if (uid) pushUsers.push(uid);
          const phone = phoneOf.get(g.guardian_id as string);
          if (!phone) continue;
          const out = await deps.notify({
            tenantId, eventType: BUS_EVENTS[alert.kind], audience: "parent", recipientPhone: phone, studentId,
            variables: [school, nameOf.get(studentId) ?? "your child", (vehicle?.reg_no as string | undefined) ?? "bus", alert.stopName],
            idempotencyKey: `${alertIdempotencyKey(tripId, alert.stopId, alert.kind, studentId)}:${g.guardian_id}`,
          });
          if (out.some((o) => o.status === "sent" || o.status === "duplicate")) sent = true;
          // A repeat tap on the same stop must not buzz the phone again: push only when something new was sent, or nothing else is set up.
          if (out.length === 0 || out.some((o) => o.status !== "duplicate")) fresh = true;
          if (out.length === 0) noRoute = true;
        }
        if (deps.push && pushUsers.length && (fresh || noRoute || !gs.some((g) => phoneOf.get(g.guardian_id as string)))) {
          const child = nameOf.get(studentId) ?? "your child";
          const bus = (vehicle?.reg_no as string | undefined) ?? "bus";
          const body = alert.kind === "arrived" ? `${bus} is at ${alert.stopName} for ${child}.` : `${bus} will reach ${alert.stopName} shortly for ${child}.`;
          try {
            const r = await deps.push(tenantId, pushUsers, { title: school, body, url: "/portal/parent", tag: `bus:${tripId}:${alert.stopId}:${studentId}` });
            if (r.sent > 0) { pushed++; sent = true; }
          } catch { /* a push problem never blocks the driver's tap */ }
        }
        if (sent) notified++; else skipped++;
      }
      return deps.push ? { alerts: alerts.length, notified, skipped, pushed } : { alerts: alerts.length, notified, skipped };
    },
  };
}
export type BusAlertsService = ReturnType<typeof createBusAlertsService>;

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { computeFuelEfficiency, computeUtilizationPct, detectRouteConflicts, evaluateComplianceStatus } from "./engine";
import { getGpsProviderStatus, validateGpsPing } from "./gps-adapter";
import {
  allocateSeatSchema,
  applyForSeatSchema,
  createChargeScheduleSchema,
  createMaintenanceLogSchema,
  createZoneSchema,
  ingestGpsPingSchema,
  recordFeeClearanceSchema,
  recordFuelLogSchema,
  reportIncidentSchema,
  resolveIncidentSchema,
  upsertVehicleSpecSchema,
} from "./schemas";

export interface TransportActor {
  tenantId: string;
  userId: string;
  role: string;
}

const TRANSPORT_ADMIN = new Set(["super_admin", "principal", "admin_staff"]);
const FINANCE_OR_ADMIN = new Set(["super_admin", "principal", "admin_staff", "accountant"]);

function mapErr(error: { code?: string; message?: string }): never {
  const c = error.code ?? "";
  if (c === "P0404") throw new ApiError(404, "not_found", error.message);
  if (c === "P0403") throw new ApiError(403, "forbidden", error.message);
  if (c === "P0409" || c === "23505" || c === "23503") throw new ApiError(409, "conflict", error.message);
  if (c === "P0422" || c === "22023" || c === "23514" || c === "22P02") throw new ApiError(422, "invalid_value", error.message);
  throw new ApiError(500, "server_error");
}

export function createTransportFleetService(db: SupabaseClient) {
  async function assertGuardianOwnsStudent(tenantId: string, userId: string, studentId: string) {
    const { data: guardian, error: gErr } = await db
      .from("guardians")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    if (gErr || !guardian) throw new ApiError(403, "forbidden");
    const { data: link, error: lErr } = await db
      .from("student_guardians")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("guardian_id", guardian.id)
      .eq("student_id", studentId)
      .maybeSingle();
    if (lErr || !link) throw new ApiError(403, "forbidden");
  }

  return {
    // Zones & vehicle specs
    async listZones(tenantId: string) {
      const { data, error } = await db.from("transport_zones").select("*").eq("tenant_id", tenantId).order("min_distance_km");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createZone(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createZoneSchema.parse(input);
      const { data, error } = await db.from("transport_zones").insert({ tenant_id: actor.tenantId, ...parsed }).select("*").single();
      if (error) mapErr(error);
      return data;
    },
    async upsertVehicleSpec(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = upsertVehicleSpecSchema.parse(input);
      const { data, error } = await db
        .from("transport_vehicle_specs")
        .upsert({ tenant_id: actor.tenantId, ...parsed, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,vehicle_id" })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },

    // Applications & capacity-checked seat allocation
    async applyForSeat(actor: TransportActor, input: unknown) {
      const parsed = applyForSeatSchema.parse(input);
      if (actor.role === "parent") {
        await assertGuardianOwnsStudent(actor.tenantId, actor.userId, parsed.student_id);
      } else if (!TRANSPORT_ADMIN.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }
      const { data, error } = await db.rpc("transport_apply_for_seat", {
        p_tenant_id: actor.tenantId,
        p_actor: actor.userId,
        p_student_id: parsed.student_id,
        p_academic_session_id: parsed.academic_session_id,
        p_route_id: parsed.requested_route_id,
        p_pickup_stop_id: parsed.pickup_stop_id,
        p_drop_stop_id: parsed.drop_stop_id,
        p_needs_accessibility: parsed.needs_accessibility,
        p_idempotency_key: parsed.idempotency_key,
      });
      if (error) mapErr(error);
      return data;
    },
    async allocateSeat(actor: TransportActor, applicationId: string, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = allocateSeatSchema.parse(input ?? {});
      const { data, error } = await db.rpc("transport_allocate_seat", {
        p_tenant_id: actor.tenantId,
        p_actor: actor.userId,
        p_application_id: applicationId,
        p_allow_waitlist: parsed.allow_waitlist,
      });
      if (error) mapErr(error);
      return data;
    },

    // GPS ping ingestion & authorized child-level tracking
    getGpsStatus() {
      return getGpsProviderStatus();
    },
    async ingestGpsPing(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = ingestGpsPingSchema.parse(input);
      const check = validateGpsPing(parsed);
      if (!check.valid) throw new ApiError(422, "invalid_value", check.error);
      const { data, error } = await db
        .from("transport_gps_events")
        .insert({ tenant_id: actor.tenantId, ...parsed })
        .select("*")
        .single();
      if (error) mapErr(error);
      return { ping: data, overspeed: check.overspeed };
    },
    async getParentChildTracking(actor: TransportActor, studentId: string) {
      if (actor.role === "parent") {
        await assertGuardianOwnsStudent(actor.tenantId, actor.userId, studentId);
      } else if (!TRANSPORT_ADMIN.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }
      const { data: assign } = await db
        .from("student_transport_assignments")
        .select("route_id")
        .eq("tenant_id", actor.tenantId)
        .eq("student_id", studentId)
        .eq("status", "active")
        .maybeSingle();
      if (!assign) return { student_id: studentId, active_trip: null, latest_ping: null, provider: getGpsProviderStatus() };

      const { data: trip } = await db
        .from("transport_trips")
        .select("id, direction, status, delay_minutes, last_stop_id, last_ping_at")
        .eq("tenant_id", actor.tenantId)
        .eq("route_id", assign.route_id)
        .eq("status", "in_progress")
        .maybeSingle();
      if (!trip) return { student_id: studentId, active_trip: null, latest_ping: null, provider: getGpsProviderStatus() };

      const { data: ping } = await db
        .from("transport_gps_events")
        .select("latitude, longitude, speed_kmph, heading_deg, recorded_at")
        .eq("tenant_id", actor.tenantId)
        .eq("trip_id", trip.id)
        .gt("expires_at", new Date().toISOString())
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return { student_id: studentId, active_trip: trip, latest_ping: ping ?? null, provider: getGpsProviderStatus() };
    },

    // Incidents & emergency alerts
    async reportIncident(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = reportIncidentSchema.parse(input);
      const { data, error } = await db.rpc("transport_report_incident", {
        p_tenant_id: actor.tenantId,
        p_actor: actor.userId,
        p_incident_type: parsed.incident_type,
        p_severity: parsed.severity,
        p_summary: parsed.summary,
        p_idempotency_key: parsed.idempotency_key,
        p_route_id: parsed.route_id ?? null,
        p_trip_id: parsed.trip_id ?? null,
        p_vehicle_id: parsed.vehicle_id ?? null,
        p_student_id: parsed.student_id ?? null,
      });
      if (error) mapErr(error);
      return data;
    },
    async resolveIncident(actor: TransportActor, incidentId: string, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = resolveIncidentSchema.parse(input);
      const { data, error } = await db.rpc("transport_resolve_incident", {
        p_tenant_id: actor.tenantId,
        p_actor: actor.userId,
        p_incident_id: incidentId,
        p_resolution_note: parsed.resolution_note,
      });
      if (error) mapErr(error);
      return data;
    },

    // Maintenance & fuel logs
    async recordMaintenance(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createMaintenanceLogSchema.parse(input);
      const { data, error } = await db
        .from("transport_maintenance_logs")
        .insert({ tenant_id: actor.tenantId, ...parsed, recorded_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async recordFuelLog(actor: TransportActor, input: unknown) {
      if (!TRANSPORT_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = recordFuelLogSchema.parse(input);
      const { data, error } = await db.rpc("transport_record_fuel_log", {
        p_tenant_id: actor.tenantId,
        p_actor: actor.userId,
        p_vehicle_id: parsed.vehicle_id,
        p_fueled_on: parsed.fueled_on ?? null,
        p_fuel_type: parsed.fuel_type,
        p_quantity_units: parsed.quantity_units,
        p_total_cost_paise: parsed.total_cost_paise,
        p_odometer_km: parsed.odometer_km,
        p_vendor_name: parsed.vendor_name ?? null,
        p_receipt_vault_key: parsed.receipt_vault_key ?? null,
        p_idempotency_key: parsed.idempotency_key,
      });
      if (error) mapErr(error);
      const res = data as { log: Record<string, unknown>; delta_km: number | null; replayed: boolean };
      const eff = computeFuelEfficiency({
        deltaKm: res.delta_km === null ? null : Number(res.delta_km),
        quantityUnits: parsed.quantity_units,
        totalCostPaise: parsed.total_cost_paise,
      });
      return { ...res, ...eff };
    },

    // Charge schedules (Module 11 contract) & No-dues evidence (Module 25 contract)
    async createChargeSchedule(actor: TransportActor, input: unknown) {
      if (!FINANCE_OR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createChargeScheduleSchema.parse(input);
      const { data, error } = await db
        .from("transport_charge_schedules")
        .insert({ tenant_id: actor.tenantId, ...parsed, effective_to: parsed.effective_to ?? null, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async recordFeeClearance(actor: TransportActor, input: unknown) {
      if (!FINANCE_OR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = recordFeeClearanceSchema.parse(input);
      const { data, error } = await db
        .from("transport_fee_clearance_snapshots")
        .upsert(
          {
            tenant_id: actor.tenantId,
            ...parsed,
            source_invoice_ref: parsed.source_invoice_ref ?? null,
            reason: parsed.reason ?? null,
            verified_by: actor.userId,
            verified_at: new Date().toISOString(),
          },
          { onConflict: "tenant_id,student_id,academic_session_id" },
        )
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async checkNoDues(actor: TransportActor, studentId: string, academicSessionId?: string) {
      if (actor.role === "parent") {
        await assertGuardianOwnsStudent(actor.tenantId, actor.userId, studentId);
      } else if (!FINANCE_OR_ADMIN.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }
      const { data, error } = await db.rpc("transport_check_no_dues", {
        p_tenant_id: actor.tenantId,
        p_student_id: studentId,
        p_academic_session_id: academicSessionId ?? null,
      });
      if (error) mapErr(error);
      return data;
    },

    // Fleet analytics, compliance expiry & route-conflict detection
    async getFleetAnalytics(tenantId: string) {
      const today = new Date().toISOString().slice(0, 10);
      const [vehiclesRes, routesRes, assignsRes, docsRes, maintRes, fuelRes, incRes] = await Promise.all([
        db.from("transport_vehicles").select("id, seats, active").eq("tenant_id", tenantId),
        db.from("transport_routes").select("id, vehicle_id, driver_id, morning_start_time, afternoon_start_time, status").eq("tenant_id", tenantId).eq("status", "active"),
        db.from("student_transport_assignments").select("route_id, status").eq("tenant_id", tenantId).eq("status", "active"),
        db.from("transport_documents").select("doc_type, expires_on").eq("tenant_id", tenantId),
        db.from("transport_maintenance_logs").select("cost_paise, status").eq("tenant_id", tenantId),
        db.from("transport_fuel_logs").select("total_cost_paise, quantity_units").eq("tenant_id", tenantId),
        db.from("transport_incidents").select("status, severity").eq("tenant_id", tenantId).in("status", ["open", "acknowledged"]),
      ]);

      const vehicles = vehiclesRes.data ?? [];
      const routes = routesRes.data ?? [];
      const assigns = assignsRes.data ?? [];
      const totalSeats = vehicles.filter((v) => v.active).reduce((a, b) => a + Number(b.seats ?? 0), 0);
      const docs = docsRes.data ?? [];
      const compliance = docs.reduce(
        (acc, d) => {
          const s = evaluateComplianceStatus(String(d.expires_on), today);
          acc[s] += 1;
          return acc;
        },
        { compliant: 0, expiring_soon: 0, expired: 0 },
      );

      const conflicts = detectRouteConflicts(
        routes.map((r) => ({
          route_id: String(r.id),
          vehicle_id: r.vehicle_id ? String(r.vehicle_id) : null,
          driver_id: String(r.driver_id),
          morning_start_time: r.morning_start_time ? String(r.morning_start_time) : null,
          afternoon_start_time: r.afternoon_start_time ? String(r.afternoon_start_time) : null,
        })),
      );

      return {
        total_vehicles: vehicles.length,
        active_vehicles: vehicles.filter((v) => v.active).length,
        active_routes: routes.length,
        total_capacity_seats: totalSeats,
        active_assigned_students: assigns.length,
        utilization_pct: computeUtilizationPct(assigns.length, totalSeats),
        compliance,
        route_conflicts_count: conflicts.length,
        route_conflicts: conflicts,
        open_incidents_count: (incRes.data ?? []).length,
        total_maintenance_cost_paise: (maintRes.data ?? []).reduce((a, b) => a + Number(b.cost_paise ?? 0), 0),
        total_fuel_cost_paise: (fuelRes.data ?? []).reduce((a, b) => a + Number(b.total_cost_paise ?? 0), 0),
      };
    },
  };
}

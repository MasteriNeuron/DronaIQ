import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/auth/rbac";
import type { Role } from "@/lib/auth/rbac";
import { computeFuelEfficiency, computeUtilizationPct, detectRouteConflicts, evaluateComplianceStatus } from "./engine";
import { getGpsProviderStatus } from "./gps-adapter";
import { assertGuardianAccess, assertGuardianConsent } from "./guardian";
import {
  allocateSeatSchema,
  applyForSeatSchema,
  cancelApplicationSchema,
  createChargeScheduleSchema,
  createMaintenanceLogSchema,
  createZoneSchema,
  decideClearanceSchema,
  proposeClearanceSchema,
  recordFuelLogSchema,
  reportIncidentSchema,
  resolveIncidentSchema,
  upsertVehicleSpecSchema,
} from "./schemas";
import { gpsCredentialFor } from "./gps-device";
import { istToday } from "@/lib/admin/format";

export interface TransportActor {
  tenantId: string;
  userId: string;
  role: string;
}

type DbError = { code?: string; message?: string; hint?: string | null };

/** A trip still marked in_progress after this many hours is treated as stale (never closed) and is not shown as the live trip. */
export const ACTIVE_TRIP_MAX_AGE_HOURS = 16;

/**
 * Maps database errors to HTTP errors WITHOUT ever forwarding the database message (it can carry table, constraint and
 * value details). Only a short, fixed, human-safe text chosen from the machine hint is returned.
 */
const SAFE_HINTS: Record<string, string> = {
  route_has_no_vehicle: "the route has no vehicle assigned",
  vehicle_inactive: "the vehicle is not active",
  capacity_not_configured: "the vehicle's seating capacity is not configured",
  compliance_expired: "a vehicle or crew compliance document has expired",
  vehicle_not_accessible: "the vehicle is not wheelchair accessible",
  student_already_assigned: "the student already has an active transport assignment",
  duplicate_application: "an application for this student and session is already open",
  idempotency_key_reused: "this idempotency key was already used for a different request",
  weak_idempotency_key: "the idempotency key is too short or malformed",
  route_full: "no seat is available on this route",
  route_inactive: "the route is not active",
  application_not_open: "the application can no longer be changed",
  stop_route_mismatch: "the stops must belong to the requested route",
  odometer_regression: "the odometer reading is lower than the previous reading",
  odometer_write_forbidden: "the odometer can only be changed by a fuel log",
  trip_mismatch: "the trip does not match the route or vehicle",
  vehicle_route_mismatch: "the vehicle does not serve that route",
  student_route_mismatch: "the student is not assigned to that route",
  missing_context: "a student and a route are required for this incident type",
  incident_not_open: "the incident is not open",
  evidence_required: "evidence is required for this clearance",
  outstanding_required: "an outstanding amount is required",
  outstanding_must_be_zero: "the outstanding amount must be zero for this status",
  reason_required: "a reason is required",
  maker_checker: "a proposal must be decided by a different person",
  already_decided: "the proposal was already decided",
  zone_code_exists: "a zone with this code already exists with different values",
  schedule_exists: "a charge schedule already exists with different values",
  schedule_overlap: "the dates overlap an existing charge schedule",
  not_a_draft: "only draft schedules can be published",
  invalid_dates: "the end date is before the start date",
  outside_session: "the dates must fall inside the academic session",
};

export function mapErr(error: DbError): never {
  const c = error.code ?? "";
  const hint = error.hint ? SAFE_HINTS[error.hint] : undefined;
  if (c === "P0404") throw new ApiError(404, "not_found", "not found");
  if (c === "P0403") throw new ApiError(403, "forbidden", "forbidden");
  if (c === "P0429") throw new ApiError(429, "rate_limited");
  if (c === "P0409" || c === "23505" || c === "23503" || c === "55000") throw new ApiError(409, "conflict", hint ?? "conflict");
  if (c === "P0422" || c === "22023" || c === "23514" || c === "22P02") throw new ApiError(422, "invalid_value", hint ?? "invalid value");
  if (c === "42501") throw new ApiError(403, "forbidden", "forbidden");
  throw new ApiError(500, "server_error");
}

/** Staff authorization derives from the same RBAC table the routes use, so the service can never be wider than the route. */
function requirePermission(actor: TransportActor, permission: Permission) {
  if (!can(actor.role as Role, permission)) throw new ApiError(403, "forbidden");
}
const isParent = (actor: TransportActor) => actor.role === "parent";

export function createTransportFleetService(db: SupabaseClient) {
  const clearanceReader = (actor: TransportActor) => {
    if (!can(actor.role as Role, "transport:read")) throw new ApiError(403, "forbidden");
  };

  return {
    // ---- Zones & vehicle specs ------------------------------------------------------------------------------------------
    async listZones(tenantId: string) {
      const { data, error } = await db.from("transport_zones").select("*").eq("tenant_id", tenantId).order("min_distance_km");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createZone(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = createZoneSchema.parse(input);
      const { data, error } = await db.rpc("transport_create_zone", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_code: p.code, p_name: p.name,
        p_min_km: p.min_distance_km, p_max_km: p.max_distance_km, p_fee_paise: p.monthly_fee_paise, p_campus: p.campus_code,
      });
      if (error) mapErr(error);
      return data;
    },
    async upsertVehicleSpec(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = upsertVehicleSpecSchema.parse(input);
      const { data, error } = await db.rpc("transport_upsert_vehicle_spec", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_vehicle_id: p.vehicle_id, p_ownership: p.ownership_type, p_fuel_type: p.fuel_type,
        p_make_model: p.make_model ?? null, p_model_year: p.model_year ?? null, p_chassis_last4: p.chassis_last4 ?? null, p_engine_last4: p.engine_last4 ?? null,
        p_wheelchair: p.wheelchair_accessible, p_cctv: p.cctv_installed, p_gps_device_ref: p.gps_device_ref ?? null, p_zone_id: p.zone_id ?? null, p_campus: p.campus_code,
      });
      if (error) mapErr(error);
      return data;
    },

    // ---- GPS credential lifecycle (staff) --------------------------------------------------------------------------------
    /** Issues or rotates a vehicle's device credential. The token is returned ONCE and is never stored. */
    async issueGpsCredential(actor: TransportActor, vehicleId: string) {
      requirePermission(actor, "transport:manage");
      const { data, error } = await db.rpc("transport_issue_gps_credential", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_vehicle_id: vehicleId });
      if (error) mapErr(error);
      const r = data as { key_version: number };
      return { vehicle_id: vehicleId, key_version: r.key_version, credential: gpsCredentialFor(actor.tenantId, vehicleId, r.key_version), shown_once: true };
    },
    async disableGpsCredential(actor: TransportActor, vehicleId: string) {
      requirePermission(actor, "transport:manage");
      const { data, error } = await db.rpc("transport_disable_gps_credential", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_vehicle_id: vehicleId });
      if (error) mapErr(error);
      return data;
    },

    // ---- Applications & capacity-checked seat allocation -----------------------------------------------------------------
    async applyForSeat(actor: TransportActor, input: unknown) {
      const p = applyForSeatSchema.parse(input);
      if (isParent(actor)) {
        requirePermission(actor, "transport:parent_read");
        await assertGuardianAccess(db, { tenantId: actor.tenantId, userId: actor.userId, studentId: p.student_id, category: "transport", purpose: "apply for transport seat" });
        await assertGuardianConsent(db, { tenantId: actor.tenantId, studentId: p.student_id, purpose: "transport_service" });
      } else {
        requirePermission(actor, "transport:manage");
      }
      const { data, error } = await db.rpc("transport_apply_for_seat", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_student_id: p.student_id, p_academic_session_id: p.academic_session_id,
        p_route_id: p.requested_route_id, p_pickup_stop_id: p.pickup_stop_id, p_drop_stop_id: p.drop_stop_id,
        p_needs_accessibility: p.needs_accessibility, p_idempotency_key: p.idempotency_key,
      });
      if (error) mapErr(error);
      return data;
    },
    async allocateSeat(actor: TransportActor, applicationId: string, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = allocateSeatSchema.parse(input ?? {});
      const { data, error } = await db.rpc("transport_allocate_seat", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_application_id: applicationId, p_allow_waitlist: p.allow_waitlist });
      if (error) mapErr(error);
      return data;
    },
    async cancelApplication(actor: TransportActor, applicationId: string, input: unknown) {
      const p = cancelApplicationSchema.parse(input ?? {});
      const staff = can(actor.role as Role, "transport:manage");
      if (!staff) {
        // A guardian may only withdraw an application they filed themselves (enforced again in the database: requested_by = actor)
        // and only while Module 4 still authorizes them for the student the application concerns.
        requirePermission(actor, "transport:parent_read");
        const { data: app, error: aErr } = await db.from("transport_applications").select("student_id, requested_by").eq("tenant_id", actor.tenantId).eq("id", applicationId).maybeSingle();
        if (aErr) throw new ApiError(500, "server_error");
        if (!app || app.requested_by !== actor.userId) throw new ApiError(404, "not_found", "not found");
        await assertGuardianAccess(db, { tenantId: actor.tenantId, userId: actor.userId, studentId: String(app.student_id), category: "transport", purpose: "cancel transport application" });
      }
      const { data, error } = await db.rpc("transport_cancel_application", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_application_id: applicationId, p_is_staff: staff, p_reason: p.reason ?? null });
      if (error) mapErr(error);
      return data;
    },

    // ---- GPS status & authorized child-level tracking --------------------------------------------------------------------
    getGpsStatus() {
      return getGpsProviderStatus();
    },
    /**
     * Child-level tracking. Order matters and every step fails closed:
     *  1) authorization (guardian: Module 4 access + tracking consent; staff: transport:read),
     *  2) the student's own ACTIVE assignment, 3) that route's in-progress trip that started within ACTIVE_TRIP_MAX_AGE_HOURS (a never-closed stale trip is not shown),
     *  4) nothing once the student has been dropped off / absent, 5) only the latest UNEXPIRED ping of that trip.
     */
    async getParentChildTracking(actor: TransportActor, studentId: string) {
      if (isParent(actor)) {
        requirePermission(actor, "transport:parent_read");
        await assertGuardianAccess(db, { tenantId: actor.tenantId, userId: actor.userId, studentId, category: "transport", purpose: "live bus tracking" });
        await assertGuardianConsent(db, { tenantId: actor.tenantId, studentId, purpose: "transport_tracking" });
      } else {
        requirePermission(actor, "transport:read");
      }
      const none = { student_id: studentId, active_trip: null, latest_ping: null, provider: getGpsProviderStatus() };

      const { data: assigns, error: aErr } = await db.from("student_transport_assignments").select("route_id, drop_stop_id")
        .eq("tenant_id", actor.tenantId).eq("student_id", studentId).eq("status", "active").limit(2);
      if (aErr) throw new ApiError(500, "server_error");
      if (!assigns || assigns.length === 0) return none;
      if (assigns.length > 1) throw new ApiError(409, "conflict", "conflicting assignments");
      const assign = assigns[0]!;

      // The current trip is found by TIMESTAMP, never by calendar date: trip_date is written with the database session's current_date,
      // so comparing it with a date derived here mixed two time zones for several hours around midnight (UTC vs Asia/Kolkata).
      const startedSince = new Date(Date.now() - ACTIVE_TRIP_MAX_AGE_HOURS * 3_600_000).toISOString();
      const { data: trips, error: tErr } = await db.from("transport_trips").select("id, direction, status, delay_minutes, last_stop_id, last_ping_at")
        .eq("tenant_id", actor.tenantId).eq("route_id", assign.route_id).eq("status", "in_progress").gte("started_at", startedSince).order("started_at", { ascending: false }).limit(1);
      if (tErr) throw new ApiError(500, "server_error");
      const trip = trips?.[0];
      if (!trip) return none;

      // Stop sharing the bus's position once the child is off the bus (alighted) or was marked absent on this trip.
      const { data: events, error: eErr } = await db.from("transport_boarding_events").select("event_type")
        .eq("tenant_id", actor.tenantId).eq("trip_id", trip.id).eq("student_id", studentId).in("event_type", ["alighted", "absent"]).limit(1);
      if (eErr) throw new ApiError(500, "server_error");
      if (events && events.length > 0) return { ...none, student_status: events[0]!.event_type };

      const { data: pings, error: pErr } = await db.from("transport_gps_events").select("latitude, longitude, speed_kmph, heading_deg, recorded_at")
        .eq("tenant_id", actor.tenantId).eq("trip_id", trip.id).gt("expires_at", new Date().toISOString()).order("recorded_at", { ascending: false }).limit(1);
      if (pErr) throw new ApiError(500, "server_error");
      return { student_id: studentId, active_trip: trip, latest_ping: pings?.[0] ?? null, provider: getGpsProviderStatus() };
    },

    // ---- Incidents & emergency alerts ------------------------------------------------------------------------------------
    async reportIncident(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = reportIncidentSchema.parse(input);
      const { data, error } = await db.rpc("transport_report_incident", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_incident_type: p.incident_type, p_severity: p.severity, p_summary: p.summary,
        p_idempotency_key: p.idempotency_key, p_route_id: p.route_id ?? null, p_trip_id: p.trip_id ?? null, p_vehicle_id: p.vehicle_id ?? null, p_student_id: p.student_id ?? null,
      });
      if (error) mapErr(error);
      return data;
    },
    async acknowledgeIncident(actor: TransportActor, incidentId: string) {
      requirePermission(actor, "transport:manage");
      const { data, error } = await db.rpc("transport_acknowledge_incident", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_incident_id: incidentId });
      if (error) mapErr(error);
      return data;
    },
    async resolveIncident(actor: TransportActor, incidentId: string, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = resolveIncidentSchema.parse(input);
      const { data, error } = await db.rpc("transport_resolve_incident", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_incident_id: incidentId, p_resolution_note: p.resolution_note });
      if (error) mapErr(error);
      return data;
    },

    // ---- Maintenance & fuel logs -----------------------------------------------------------------------------------------
    async recordMaintenance(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = createMaintenanceLogSchema.parse(input);
      const { data, error } = await db.rpc("transport_record_maintenance", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_vehicle_id: p.vehicle_id, p_type: p.maintenance_type, p_description: p.description,
        p_vendor: p.vendor_name ?? null, p_cost_paise: p.cost_paise, p_odometer: p.odometer_km ?? null, p_started_on: p.started_on ?? null,
        p_completed_on: p.completed_on ?? null, p_next_due: p.next_service_due_on ?? null, p_receipt_key: p.receipt_vault_key ?? null, p_status: p.status, p_idempotency_key: p.idempotency_key,
      });
      if (error) mapErr(error);
      return data;
    },
    async recordFuelLog(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = recordFuelLogSchema.parse(input);
      const { data, error } = await db.rpc("transport_record_fuel_log", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_vehicle_id: p.vehicle_id, p_fueled_on: p.fueled_on ?? null, p_fuel_type: p.fuel_type,
        p_quantity_units: p.quantity_units, p_total_cost_paise: p.total_cost_paise, p_odometer_km: p.odometer_km, p_vendor_name: p.vendor_name ?? null,
        p_receipt_vault_key: p.receipt_vault_key ?? null, p_idempotency_key: p.idempotency_key,
      });
      if (error) mapErr(error);
      const res = data as { log: Record<string, unknown>; delta_km: number | null; replayed: boolean };
      const eff = computeFuelEfficiency({ deltaKm: res.delta_km === null ? null : Number(res.delta_km), quantityUnits: p.quantity_units, totalCostPaise: p.total_cost_paise });
      return { ...res, ...eff };
    },

    // ---- Charge schedules (consumed by a future Module 11 reader; no consumer exists yet) --------------------------------
    async createChargeSchedule(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = createChargeScheduleSchema.parse(input);
      const { data, error } = await db.rpc("transport_create_charge_schedule", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_session_id: p.academic_session_id, p_zone_id: p.zone_id, p_cycle: p.billing_cycle,
        p_amount_paise: p.amount_paise, p_from: p.effective_from, p_to: p.effective_to ?? null,
      });
      if (error) mapErr(error);
      return data;
    },
    async publishChargeSchedule(actor: TransportActor, scheduleId: string) {
      requirePermission(actor, "transport:manage");
      const { data, error } = await db.rpc("transport_publish_charge_schedule", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_schedule_id: scheduleId });
      if (error) mapErr(error);
      return data;
    },

    // ---- No-dues: propose (maker) -> decide (checker), session specific, evidence backed, append-only history ---------------
    async proposeClearance(actor: TransportActor, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = proposeClearanceSchema.parse(input);
      const { data, error } = await db.rpc("transport_propose_clearance", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_student_id: p.student_id, p_session_id: p.academic_session_id, p_status: p.clearance_status,
        p_outstanding_paise: p.outstanding_paise, p_evidence_ref: p.evidence_ref ?? null, p_reason: p.reason ?? null, p_idempotency_key: p.idempotency_key,
      });
      if (error) mapErr(error);
      return data;
    },
    async decideClearance(actor: TransportActor, proposalId: string, input: unknown) {
      requirePermission(actor, "transport:manage");
      const p = decideClearanceSchema.parse(input);
      const { data, error } = await db.rpc("transport_decide_clearance", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_proposal_id: proposalId, p_approve: p.approve, p_note: p.note ?? null });
      if (error) mapErr(error);
      return data;
    },
    async checkNoDues(actor: TransportActor, studentId: string, academicSessionId?: string) {
      if (isParent(actor)) {
        requirePermission(actor, "transport:parent_read");
        await assertGuardianAccess(db, { tenantId: actor.tenantId, userId: actor.userId, studentId, category: "transport", purpose: "view transport no-dues status" });
      } else {
        clearanceReader(actor);
      }
      const { data, error } = await db.rpc("transport_check_no_dues", { p_tenant_id: actor.tenantId, p_student_id: studentId, p_academic_session_id: academicSessionId ?? null });
      if (error) mapErr(error);
      return data;
    },

    // ---- Fleet analytics, compliance expiry & route-conflict detection ---------------------------------------------------
    async getFleetAnalytics(tenantId: string) {
      const today = istToday();
      const [vehiclesRes, routesRes, assignsRes, docsRes, maintRes, fuelRes, incRes] = await Promise.all([
        db.from("transport_vehicles").select("id, seats, active").eq("tenant_id", tenantId),
        db.from("transport_routes").select("id, vehicle_id, driver_id, morning_start_time, afternoon_start_time, status").eq("tenant_id", tenantId).eq("status", "active"),
        db.from("student_transport_assignments").select("route_id, status").eq("tenant_id", tenantId).eq("status", "active"),
        db.from("transport_documents").select("doc_type, expires_on").eq("tenant_id", tenantId),
        db.from("transport_maintenance_logs").select("cost_paise, status").eq("tenant_id", tenantId),
        db.from("transport_fuel_logs").select("total_cost_paise, quantity_units").eq("tenant_id", tenantId),
        db.from("transport_incidents").select("status, severity").eq("tenant_id", tenantId).in("status", ["open", "acknowledged"]),
      ]);
      for (const r of [vehiclesRes, routesRes, assignsRes, docsRes, maintRes, fuelRes, incRes]) if (r.error) throw new ApiError(500, "server_error");

      const vehicles = vehiclesRes.data ?? [];
      const routes = routesRes.data ?? [];
      const assigns = assignsRes.data ?? [];
      const totalSeats = vehicles.filter((v) => v.active).reduce((a, b) => a + Number(b.seats ?? 0), 0);
      const compliance = (docsRes.data ?? []).reduce(
        (acc, d) => { acc[evaluateComplianceStatus(String(d.expires_on), today)] += 1; return acc; },
        { compliant: 0, expiring_soon: 0, expired: 0 },
      );
      const conflicts = detectRouteConflicts(routes.map((r) => ({
        route_id: String(r.id), vehicle_id: r.vehicle_id ? String(r.vehicle_id) : null, driver_id: String(r.driver_id),
        morning_start_time: r.morning_start_time ? String(r.morning_start_time) : null, afternoon_start_time: r.afternoon_start_time ? String(r.afternoon_start_time) : null,
      })));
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

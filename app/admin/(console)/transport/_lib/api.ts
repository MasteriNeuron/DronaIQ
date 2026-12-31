import type {
  TransportAssignmentRow,
  TransportNoticeRow,
  TransportOperationsSnapshot,
  TransportRouteRow,
  TransportStopRow,
  TransportTripRow,
} from "@/lib/modules/transport-operations/types";

export interface TransportZoneRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  min_distance_km: number;
  max_distance_km: number;
  monthly_fee_paise: number;
  campus_code: string;
  created_at?: string;
}

export interface GpsProviderStatus {
  enabled: boolean;
  provider: string;
  mode: "disabled" | "live";
  reason?: string;
}

export interface RouteConflict {
  type: "vehicle_overlap" | "driver_overlap" | string;
  resource_id: string;
  route_ids: string[];
  window?: string;
}

export interface FleetAnalytics {
  total_vehicles: number;
  active_vehicles: number;
  active_routes: number;
  total_capacity_seats: number;
  active_assigned_students: number;
  utilization_pct: number;
  compliance: {
    compliant: number;
    expiring_soon: number;
    expired: number;
  };
  route_conflicts_count: number;
  route_conflicts: RouteConflict[];
  open_incidents_count: number;
  total_maintenance_cost_paise: number;
  total_fuel_cost_paise: number;
}

export interface IssuedGpsCredential {
  vehicle_id: string;
  key_version: number;
  credential: string;
  shown_once: boolean;
}

export interface ChildTrackingResult {
  student_id: string;
  active_trip: null | {
    id: string;
    direction: "pickup" | "drop";
    status: string;
    delay_minutes: number | null;
    last_stop_id: string | null;
    last_ping_at: string | null;
  };
  latest_ping: null | {
    latitude: number;
    longitude: number;
    speed_kmph: number | null;
    heading_deg: number | null;
    recorded_at: string;
  };
  student_status?: "alighted" | "absent" | string;
  provider: GpsProviderStatus;
}

export interface FuelLogResult {
  log?: Record<string, unknown>;
  delta_km: number | null;
  replayed?: boolean;
  km_per_unit?: number | null;
  cost_per_km_paise?: number | null;
}

export interface VehicleSpecInput {
  vehicle_id: string;
  ownership_type: "owned" | "leased" | "contracted";
  fuel_type: "diesel" | "petrol" | "cng" | "electric" | "hybrid";
  make_model?: string | null;
  model_year?: number | null;
  chassis_last4?: string | null;
  engine_last4?: string | null;
  wheelchair_accessible: boolean;
  cctv_installed: boolean;
  gps_device_ref?: string | null;
  zone_id?: string | null;
  campus_code: string;
}

export class TransportApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const IDEM_PATTERN = /^[A-Za-z0-9._:-]{16,160}$/;

/**
 * Generates an opaque, collision-resistant idempotency key that always satisfies
 * M15's strict regex: /^[A-Za-z0-9._:-]{16,160}$/.
 */
export function generateIdempotencyKey(prefix = "trn"): string {
  const safePrefix = prefix.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 24) || "trn";
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 10)}`;
  const key = `${safePrefix}:${randomPart}`.slice(0, 160);
  return IDEM_PATTERN.test(key) ? key : `trn:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 14)}`;
}

/** Validates private relative vault keys (no URLs, data URIs, leading slashes, or path traversal). */
export function isValidPrivateVaultKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length < 3 || trimmed.length > 300) return false;
  if (/^(https?:\/\/|data:|\/)/i.test(trimmed)) return false;
  if (trimmed.includes("..")) return false;
  return true;
}

/**
 * Sanitizes vehicle spec payload to strictly conform to M15's `.strict()` schema.
 * Deliberately strips any odometer fields since only fuel logs advance the odometer.
 */
export function buildVehicleSpecPayload(input: VehicleSpecInput & { current_odometer_km?: unknown }): VehicleSpecInput {
  return {
    vehicle_id: input.vehicle_id,
    ownership_type: input.ownership_type,
    fuel_type: input.fuel_type,
    make_model: input.make_model?.trim() ? input.make_model.trim() : null,
    model_year: typeof input.model_year === "number" && Number.isFinite(input.model_year) ? input.model_year : null,
    chassis_last4: input.chassis_last4?.trim() ? input.chassis_last4.trim().toUpperCase() : null,
    engine_last4: input.engine_last4?.trim() ? input.engine_last4.trim().toUpperCase() : null,
    wheelchair_accessible: Boolean(input.wheelchair_accessible),
    cctv_installed: Boolean(input.cctv_installed),
    gps_device_ref: input.gps_device_ref?.trim() ? input.gps_device_ref.trim() : null,
    zone_id: input.zone_id?.trim() ? input.zone_id.trim() : null,
    campus_code: (input.campus_code ?? "").trim(),
  };
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const safe = Number.isFinite(Number(paise)) ? Number(paise) : 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

export function csvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const code = typeof body?.error === "string" ? body.error : `http_${res.status}`;
    const msg =
      typeof body?.message === "string" && body.message.trim()
        ? body.message
        : typeof body?.detail === "string" && body.detail.trim()
          ? body.detail
          : `Request failed (${code})`;
    throw new TransportApiError(res.status, code, msg);
  }
  return body as unknown as T;
}

export const transportApi = {
  // Operations (existing M15 operations endpoints)
  getSnapshot: () => request<TransportOperationsSnapshot>("/api/v1/transport/routes"),

  createRoute: (payload: {
    route_code: string;
    name: string;
    vehicle_id?: string | null;
    driver_id: string;
    attendant_id?: string | null;
    status?: "active" | "inactive";
    morning_start_time?: string | null;
    afternoon_start_time?: string | null;
  }) =>
    request<TransportRouteRow>("/api/v1/transport/routes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateRoute: (
    routeId: string,
    patch: Partial<{
      route_code: string;
      name: string;
      vehicle_id: string | null;
      driver_id: string;
      attendant_id: string | null;
      status: "active" | "inactive";
      morning_start_time: string | null;
      afternoon_start_time: string | null;
    }>,
  ) =>
    request<TransportRouteRow>(`/api/v1/transport/routes/${encodeURIComponent(routeId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  replaceStops: (
    routeId: string,
    stops: Array<{
      id?: string;
      stop_order: number;
      name: string;
      landmark?: string | null;
      scheduled_pickup_time?: string | null;
      scheduled_drop_time?: string | null;
    }>,
  ) =>
    request<TransportStopRow[]>(`/api/v1/transport/routes/${encodeURIComponent(routeId)}/stops`, {
      method: "PUT",
      body: JSON.stringify(stops),
    }),

  listAssignments: () => request<TransportAssignmentRow[]>("/api/v1/transport/assignments"),

  createAssignment: (payload: {
    student_id: string;
    route_id: string;
    pickup_stop_id: string;
    drop_stop_id: string;
    effective_from?: string;
    effective_to?: string | null;
    status?: "active" | "paused" | "ended";
  }) =>
    request<TransportAssignmentRow>("/api/v1/transport/assignments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateAssignment: (
    assignmentId: string,
    patch: Partial<{
      route_id: string;
      pickup_stop_id: string;
      drop_stop_id: string;
      effective_from: string;
      effective_to: string | null;
      status: "active" | "paused" | "ended";
    }>,
  ) =>
    request<TransportAssignmentRow>("/api/v1/transport/assignments", {
      method: "POST",
      body: JSON.stringify({ assignment_id: assignmentId, ...patch }),
    }),

  listTrips: () => request<TransportTripRow[]>("/api/v1/transport/trips"),

  startTrip: (payload: {
    route_id: string;
    vehicle_id?: string;
    trip_date?: string;
    direction: "pickup" | "drop";
  }) =>
    request<TransportTripRow>("/api/v1/transport/trips", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  progressTrip: (
    tripId: string,
    payload: { stop_id: string; delay_minutes?: number | null; freshness_note?: string | null },
  ) =>
    request<TransportTripRow>(`/api/v1/transport/trips/${encodeURIComponent(tripId)}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "progress", ...payload }),
    }),

  completeTrip: (tripId: string) =>
    request<TransportTripRow>(`/api/v1/transport/trips/${encodeURIComponent(tripId)}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "complete" }),
    }),

  recordStopReached: (
    tripId: string,
    payload: { stop_id: string; delay_minutes?: number | null; freshness_note?: string | null },
  ) =>
    request<Record<string, unknown>>(`/api/v1/transport/trips/${encodeURIComponent(tripId)}/stop-reached`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  recordBoarding: (
    tripId: string,
    payload: { student_id: string; stop_id: string; event_type: "boarded" | "alighted" | "absent" },
  ) =>
    request<Record<string, unknown>>(`/api/v1/transport/trips/${encodeURIComponent(tripId)}/boarding`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listNotices: () => request<TransportNoticeRow[]>("/api/v1/transport/notices"),

  createNotice: (payload: {
    route_id?: string | null;
    title: string;
    body: string;
    severity?: "info" | "delay" | "urgent";
    expires_at: string;
  }) =>
    request<TransportNoticeRow>("/api/v1/transport/notices", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Fleet (remediated M15 fleet endpoints)
  getAnalytics: () => request<FleetAnalytics>("/api/v1/transport/fleet/analytics"),

  listZones: () => request<{ items: TransportZoneRow[] }>("/api/v1/transport/fleet/zones"),

  createZone: (payload: {
    code: string;
    name: string;
    min_distance_km: number;
    max_distance_km: number;
    monthly_fee_paise: number;
    campus_code: string;
  }) =>
    request<TransportZoneRow>("/api/v1/transport/fleet/zones", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  upsertVehicleSpec: (payload: VehicleSpecInput) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/vehicles/specs", {
      method: "POST",
      body: JSON.stringify(buildVehicleSpecPayload(payload)),
    }),

  issueGpsCredential: (vehicleId: string) =>
    request<IssuedGpsCredential>(
      `/api/v1/transport/fleet/vehicles/${encodeURIComponent(vehicleId)}/gps-credential`,
      { method: "POST" },
    ),

  disableGpsCredential: (vehicleId: string) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/vehicles/${encodeURIComponent(vehicleId)}/gps-credential`,
      { method: "DELETE" },
    ),

  applyForSeat: (payload: {
    student_id: string;
    academic_session_id: string;
    requested_route_id: string;
    pickup_stop_id: string;
    drop_stop_id: string;
    needs_accessibility: boolean;
    idempotency_key: string;
  }) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/applications", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  allocateSeat: (applicationId: string, allowWaitlist = true) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/applications/${encodeURIComponent(applicationId)}/allocate`,
      {
        method: "POST",
        body: JSON.stringify({ allow_waitlist: allowWaitlist }),
      },
    ),

  cancelApplication: (applicationId: string, reason?: string) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/applications/${encodeURIComponent(applicationId)}/cancel`,
      {
        method: "POST",
        body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
      },
    ),

  getGpsStatus: () => request<GpsProviderStatus>("/api/v1/transport/fleet/gps"),

  getChildTracking: (studentId: string) =>
    request<ChildTrackingResult>(`/api/v1/transport/fleet/tracking/${encodeURIComponent(studentId)}`),

  reportIncident: (payload: {
    route_id?: string;
    trip_id?: string;
    vehicle_id?: string;
    student_id?: string;
    incident_type:
      | "emergency"
      | "missed_pickup"
      | "breakdown"
      | "accident"
      | "delay"
      | "speeding"
      | "safety_complaint"
      | "other";
    severity: "low" | "medium" | "high" | "critical";
    summary: string;
    idempotency_key: string;
  }) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  acknowledgeIncident: (incidentId: string) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/incidents/${encodeURIComponent(incidentId)}/acknowledge`,
      { method: "POST" },
    ),

  resolveIncident: (incidentId: string, resolutionNote: string) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/incidents/${encodeURIComponent(incidentId)}/resolve`,
      {
        method: "POST",
        body: JSON.stringify({ resolution_note: resolutionNote }),
      },
    ),

  recordMaintenance: (payload: {
    vehicle_id: string;
    maintenance_type: "preventive" | "repair" | "breakdown" | "inspection" | "tyre" | "battery" | "other";
    description: string;
    vendor_name?: string;
    cost_paise: number;
    odometer_km?: number;
    started_on?: string;
    completed_on?: string;
    next_service_due_on?: string;
    receipt_vault_key?: string;
    status: "open" | "in_progress" | "completed" | "cancelled";
    idempotency_key: string;
  }) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/maintenance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  recordFuelLog: (payload: {
    vehicle_id: string;
    fueled_on?: string;
    fuel_type: "diesel" | "petrol" | "cng" | "electric";
    quantity_units: number;
    total_cost_paise: number;
    odometer_km: number;
    vendor_name?: string;
    receipt_vault_key?: string;
    idempotency_key: string;
  }) =>
    request<FuelLogResult>("/api/v1/transport/fleet/fuel", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createChargeSchedule: (payload: {
    academic_session_id: string;
    zone_id: string;
    billing_cycle: "monthly" | "quarterly" | "term" | "annual";
    amount_paise: number;
    effective_from: string;
    effective_to?: string;
  }) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/charge-schedules", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  publishChargeSchedule: (scheduleId: string) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/charge-schedules/${encodeURIComponent(scheduleId)}/publish`,
      { method: "POST" },
    ),

  proposeClearance: (payload: {
    student_id: string;
    academic_session_id: string;
    clearance_status: "cleared" | "pending_dues" | "waived" | "not_applicable";
    outstanding_paise: number;
    evidence_ref?: string;
    reason?: string;
    idempotency_key: string;
  }) =>
    request<Record<string, unknown>>("/api/v1/transport/fleet/no-dues", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideClearance: (proposalId: string, payload: { approve: boolean; note?: string }) =>
    request<Record<string, unknown>>(
      `/api/v1/transport/fleet/no-dues/proposals/${encodeURIComponent(proposalId)}/decide`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  checkNoDues: (studentId: string, academicSessionId?: string) => {
    const qs = academicSessionId?.trim()
      ? `?academic_session_id=${encodeURIComponent(academicSessionId.trim())}`
      : "";
    return request<Record<string, unknown>>(
      `/api/v1/transport/fleet/no-dues/${encodeURIComponent(studentId)}${qs}`,
    );
  },
};

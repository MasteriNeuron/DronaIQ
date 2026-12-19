import { z } from "zod";

/** Strong, opaque client-generated key (e.g. a UUID). Short or guessable keys are rejected. */
export const IDEM_KEY = z.string().trim().regex(/^[A-Za-z0-9._:-]{16,160}$/, "idempotency_key must be 16-160 characters of letters, digits . _ : -");

const privateVaultKey = z.string().trim().min(3).max(300).refine(
  (k) => !/^(https?:\/\/|data:|\/)/i.test(k) && !k.includes(".."),
  { message: "must be a private relative vault key" },
);

export const createZoneSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,32}$/),
  name: z.string().trim().min(2).max(100),
  min_distance_km: z.number().min(0).max(500).default(0),
  max_distance_km: z.number().positive().max(500),
  monthly_fee_paise: z.number().int().min(0).max(10_000_000).default(0),
  campus_code: z.string().trim().max(32).default(""),
}).strict().refine((v) => v.max_distance_km > v.min_distance_km, {
  message: "max_distance_km must be greater than min_distance_km",
});

export const upsertVehicleSpecSchema = z.object({
  vehicle_id: z.string().uuid(),
  ownership_type: z.enum(["owned", "leased", "contracted"]).default("owned"),
  fuel_type: z.enum(["diesel", "petrol", "cng", "electric", "hybrid"]).default("diesel"),
  make_model: z.string().trim().min(2).max(120).nullable().optional(),
  model_year: z.number().int().min(1990).max(2100).nullable().optional(),
  chassis_last4: z.string().trim().regex(/^[A-Z0-9]{4}$/).nullable().optional(),
  engine_last4: z.string().trim().regex(/^[A-Z0-9]{4}$/).nullable().optional(),
  // The odometer is deliberately NOT part of this schema: only a fuel log can advance it (strict() rejects the field).
  wheelchair_accessible: z.boolean().default(false),
  cctv_installed: z.boolean().default(false),
  gps_device_ref: z.string().trim().max(80).nullable().optional(),
  zone_id: z.string().uuid().nullable().optional(),
  campus_code: z.string().trim().max(32).default(""),
}).strict();

export const applyForSeatSchema = z.object({
  student_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
  requested_route_id: z.string().uuid(),
  pickup_stop_id: z.string().uuid(),
  drop_stop_id: z.string().uuid(),
  needs_accessibility: z.boolean().default(false),
  idempotency_key: IDEM_KEY,
}).strict();

export const allocateSeatSchema = z.object({
  allow_waitlist: z.boolean().default(true),
}).strict();

export const reportIncidentSchema = z.object({
  route_id: z.string().uuid().optional(),
  trip_id: z.string().uuid().optional(),
  vehicle_id: z.string().uuid().optional(),
  student_id: z.string().uuid().optional(),
  incident_type: z.enum(["emergency", "missed_pickup", "breakdown", "accident", "delay", "speeding", "safety_complaint", "other"]),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  summary: z.string().trim().min(3).max(500),
  idempotency_key: IDEM_KEY,
}).strict();

export const resolveIncidentSchema = z.object({
  resolution_note: z.string().trim().min(3).max(1000),
}).strict();

export const createMaintenanceLogSchema = z.object({
  vehicle_id: z.string().uuid(),
  maintenance_type: z.enum(["preventive", "repair", "breakdown", "inspection", "tyre", "battery", "other"]),
  description: z.string().trim().min(3).max(600),
  vendor_name: z.string().trim().max(120).optional(),
  cost_paise: z.number().int().min(0).max(100_000_000).default(0),
  odometer_km: z.number().min(0).max(2_000_000).optional(),
  started_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  completed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  next_service_due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  receipt_vault_key: privateVaultKey.optional(),
  status: z.enum(["open", "in_progress", "completed", "cancelled"]).default("open"),
  idempotency_key: IDEM_KEY,
}).strict();

export const recordFuelLogSchema = z.object({
  vehicle_id: z.string().uuid(),
  fueled_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fuel_type: z.enum(["diesel", "petrol", "cng", "electric"]).default("diesel"),
  quantity_units: z.number().positive().max(2000),
  total_cost_paise: z.number().int().positive().max(50_000_000),
  odometer_km: z.number().min(0).max(2_000_000),
  vendor_name: z.string().trim().max(120).optional(),
  receipt_vault_key: privateVaultKey.optional(),
  idempotency_key: IDEM_KEY,
}).strict();

export const createChargeScheduleSchema = z.object({
  academic_session_id: z.string().uuid(),
  zone_id: z.string().uuid(),
  billing_cycle: z.enum(["monthly", "quarterly", "term", "annual"]),
  amount_paise: z.number().int().min(0).max(50_000_000),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

export const proposeClearanceSchema = z.object({
  student_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
  clearance_status: z.enum(["cleared", "pending_dues", "waived", "not_applicable"]),
  outstanding_paise: z.number().int().min(0).max(100_000_000).default(0),
  /** Reference to the finance evidence (invoice / receipt number). Required to propose "cleared". */
  evidence_ref: z.string().trim().min(3).max(120).optional(),
  reason: z.string().trim().min(5).max(500).optional(),
  idempotency_key: IDEM_KEY,
}).strict();

export const decideClearanceSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
}).strict();

export const cancelApplicationSchema = z.object({
  reason: z.string().trim().max(500).optional(),
}).strict();

/** Body of a signed device ping. Vehicle and trip are NOT accepted here: they are derived server-side from the authenticated device. */
export const devicePingSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speed_kmph: z.number().min(0).max(200).nullable().optional(),
  heading_deg: z.number().min(0).max(360).nullable().optional(),
  recorded_at: z.string().datetime({ offset: true }),
  provider_ref: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9._:-]+$/).default("device"),
}).strict();

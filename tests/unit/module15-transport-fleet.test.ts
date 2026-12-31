import { describe, expect, it } from "vitest";
import {
  computeFuelEfficiency,
  computeUtilizationPct,
  detectRouteConflicts,
  evaluateComplianceStatus,
} from "@/lib/modules/transport-fleet/engine";
import { getGpsProviderStatus, validateGpsPing } from "@/lib/modules/transport-fleet/gps-adapter";
import {
  applyForSeatSchema,
  createMaintenanceLogSchema,
  createZoneSchema,
  devicePingSchema,
  proposeClearanceSchema,
  IDEM_KEY,
  recordFuelLogSchema,
  upsertVehicleSpecSchema,
} from "@/lib/modules/transport-fleet/schemas";
import { can } from "@/lib/auth/rbac";

describe("Module 15 Transport & Fleet engine", () => {
  it("computes fuel mileage and cost per km safely", () => {
    expect(computeFuelEfficiency({ deltaKm: null, quantityUnits: 50, totalCostPaise: 450_000 })).toEqual({
      mileage_km_per_unit: null,
      cost_per_km_paise: null,
    });
    expect(computeFuelEfficiency({ deltaKm: 250, quantityUnits: 50, totalCostPaise: 450_000 })).toEqual({
      mileage_km_per_unit: 5,
      cost_per_km_paise: 1800,
    });
  });

  it("evaluates compliance document expiry relative to today", () => {
    expect(evaluateComplianceStatus("2026-12-18", "2026-12-19")).toBe("expired");
    expect(evaluateComplianceStatus("2026-12-30", "2026-12-19")).toBe("expiring_soon");
    expect(evaluateComplianceStatus("2027-06-01", "2026-12-19")).toBe("compliant");
  });

  it("detects overlapping driver and vehicle conflicts in matching time slots", () => {
    const conflicts = detectRouteConflicts([
      { route_id: "r1", vehicle_id: "v1", driver_id: "d1", morning_start_time: "07:00", afternoon_start_time: "14:00" },
      { route_id: "r2", vehicle_id: "v1", driver_id: "d2", morning_start_time: "07:00", afternoon_start_time: "15:00" },
      { route_id: "r3", vehicle_id: "v3", driver_id: "d1", morning_start_time: "08:00", afternoon_start_time: "14:00" },
    ]);
    expect(conflicts).toEqual([
      { type: "vehicle", resource_id: "v1", slot: "morning", route_ids: ["r1", "r2"] },
      { type: "driver", resource_id: "d1", slot: "afternoon", route_ids: ["r1", "r3"] },
    ]);
  });

  it("computes utilization percentage safely", () => {
    expect(computeUtilizationPct(15, null)).toBeNull();
    expect(computeUtilizationPct(15, 0)).toBeNull();
    expect(computeUtilizationPct(30, 40)).toBe(75);
  });
});

describe("Module 15 GPS fail-safe adapter", () => {
  it("reports disabled fail-safe mode when provider env vars are absent", () => {
    const status = getGpsProviderStatus({});
    expect(status.enabled).toBe(false);
    expect(status.mode).toBe("disabled");
    expect(status.provider).toBe("none");
    expect(status.reason).toContain("not configured");
  });

  it("validates coordinate bounds and Indian school bus speed governor limit", () => {
    expect(validateGpsPing({ vehicle_id: "v", trip_id: "t", latitude: 95, longitude: 77 }).valid).toBe(false);
    expect(validateGpsPing({ vehicle_id: "v", trip_id: "t", latitude: 28.6, longitude: 200 }).valid).toBe(false);
    expect(validateGpsPing({ vehicle_id: "v", trip_id: "t", latitude: 28.6, longitude: 77.2, speed_kmph: 35 })).toEqual({
      valid: true,
      overspeed: false,
    });
    expect(validateGpsPing({ vehicle_id: "v", trip_id: "t", latitude: 28.6, longitude: 77.2, speed_kmph: 52 })).toEqual({
      valid: true,
      overspeed: true,
    });
  });
});

describe("Module 15 Zod schemas & privacy rules", () => {
  const ID = "11111111-1111-4111-8111-111111111111";

  it("rejects external URLs and path traversal in receipt vault keys", () => {
    for (const bad of ["https://evil.example/r.pdf", "http://x/y", "data:image/png;base64,AA", "/etc/passwd", "fuel/../secret.pdf"]) {
      expect(
        createMaintenanceLogSchema.safeParse({
          vehicle_id: ID,
          maintenance_type: "preventive",
          description: "Oil change",
          receipt_vault_key: bad,
        }).success,
      ).toBe(false);
      expect(
        recordFuelLogSchema.safeParse({
          vehicle_id: ID,
          quantity_units: 40,
          total_cost_paise: 360_000,
          odometer_km: 12000,
          receipt_vault_key: bad,
          idempotency_key: "fuel-bad-key-0000001",
        }).success,
      ).toBe(false);
    }
    expect(
      recordFuelLogSchema.safeParse({
        vehicle_id: ID,
        quantity_units: 40,
        total_cost_paise: 360_000,
        odometer_km: 12000,
        receipt_vault_key: "tenants/t1/transport/fuel-1.pdf",
        idempotency_key: "fuel-ok-key-00000001",
      }).success,
    ).toBe(true);
  });

  it("enforces strict schemas rejecting unknown fields like tenant_id and invalid distance/last4 values", () => {
    expect(createZoneSchema.safeParse({ code: "Z1", name: "Zone 1", min_distance_km: 5, max_distance_km: 3 }).success).toBe(false);
    expect(createZoneSchema.safeParse({ code: "Z1", name: "Zone 1", min_distance_km: 0, max_distance_km: 5, tenant_id: ID }).success).toBe(false);
    expect(upsertVehicleSpecSchema.safeParse({ vehicle_id: ID, chassis_last4: "FULLCHASSIS12345" }).success).toBe(false);
    expect(upsertVehicleSpecSchema.safeParse({ vehicle_id: ID, chassis_last4: "9X2A", engine_last4: "7K4B" }).success).toBe(true);
    const ping = { latitude: 28.6, longitude: 77.2, recorded_at: "2026-12-20T05:30:00.000Z" };
    expect(devicePingSchema.safeParse(ping).success).toBe(true);
    // identity and tenancy are never client supplied
    expect(devicePingSchema.safeParse({ ...ping, trip_id: ID }).success).toBe(false);
    expect(devicePingSchema.safeParse({ ...ping, vehicle_id: ID }).success).toBe(false);
    expect(devicePingSchema.safeParse({ ...ping, tenant_id: ID }).success).toBe(false);
    expect(devicePingSchema.safeParse({ ...ping, recorded_at: "yesterday" }).success).toBe(false);
    // H5: the spec schema cannot carry an odometer
    expect(upsertVehicleSpecSchema.safeParse({ vehicle_id: ID, current_odometer_km: 0 }).success).toBe(false);
    expect(
      applyForSeatSchema.safeParse({
        student_id: ID,
        academic_session_id: ID,
        requested_route_id: ID,
        pickup_stop_id: ID,
        drop_stop_id: ID,
        idempotency_key: "app-key-0000000001",
      }).success,
    ).toBe(true);
  });

  it("verifies existing transport RBAC permissions", () => {
    expect(can("super_admin", "transport:manage")).toBe(true);
    expect(can("principal", "transport:manage")).toBe(true);
    expect(can("admin_staff", "transport:manage")).toBe(true);
    expect(can("parent", "transport:manage")).toBe(false);
    expect(can("parent", "transport:parent_read")).toBe(true);
    expect(can("student", "transport:parent_read")).toBe(false);
    expect(can("teacher", "transport:manage")).toBe(false);
  });

  it("requires strong idempotency keys and evidence-shaped clearance proposals", () => {
    for (const bad of ["", "short", "a".repeat(15), "has space in the key 1234", "x".repeat(161), "emoji-key-\u{1F600}-0000"]) expect(IDEM_KEY.safeParse(bad).success).toBe(false);
    for (const good of ["0b7e3a52-9d41-4c1c-9a54-3d7a1f2b9c10", "client:2026-12-20.retry_1"]) expect(IDEM_KEY.safeParse(good).success).toBe(true);
    const base = { student_id: ID, academic_session_id: ID, clearance_status: "cleared", idempotency_key: "0b7e3a52-9d41-4c1c-9a54-3d7a1f2b9c10" };
    expect(proposeClearanceSchema.safeParse(base).success).toBe(true);
    expect(proposeClearanceSchema.safeParse({ ...base, tenant_id: ID }).success).toBe(false);
    expect(proposeClearanceSchema.safeParse({ ...base, approved_by: ID }).success).toBe(false);
  });

  it("keeps accountants out of fleet management (service derives permissions from the same RBAC table as the routes)", () => {
    expect(can("accountant", "transport:manage")).toBe(false);
    expect(can("accountant", "transport:read")).toBe(false);
  });
});

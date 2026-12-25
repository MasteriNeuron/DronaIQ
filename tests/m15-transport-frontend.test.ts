import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCsv,
  buildVehicleSpecPayload,
  csvCell,
  formatInrFromPaise,
  generateIdempotencyKey,
  isValidPrivateVaultKey,
  TransportApiError,
  transportApi,
} from "@/app/admin/(console)/transport/_lib/api";
import {
  filterAssignments,
  filterRoutes,
  summarizeRoutes,
} from "@/app/admin/(console)/transport/_lib/directory";
import type { TransportOperationsSnapshot } from "@/lib/modules/transport-operations/types";

describe("M15 Transport & Fleet Frontend helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("generates idempotency keys strictly matching M15 backend regex", () => {
    const regex = /^[A-Za-z0-9._:-]{16,160}$/;
    const k1 = generateIdempotencyKey("maint");
    const k2 = generateIdempotencyKey("fuel");
    const k3 = generateIdempotencyKey("bad prefix!@#");
    expect(k1).toMatch(regex);
    expect(k2).toMatch(regex);
    expect(k3).toMatch(regex);
    expect(k1).not.toBe(k2);
  });

  it("validates private relative vault keys and rejects URLs or traversal", () => {
    expect(isValidPrivateVaultKey("vault/transport/receipt-001.pdf")).toBe(true);
    expect(isValidPrivateVaultKey("https://evil.example/receipt.pdf")).toBe(false);
    expect(isValidPrivateVaultKey("http://example.com/a.pdf")).toBe(false);
    expect(isValidPrivateVaultKey("data:application/pdf;base64,AAA")).toBe(false);
    expect(isValidPrivateVaultKey("/etc/passwd")).toBe(false);
    expect(isValidPrivateVaultKey("vault/../secret.pdf")).toBe(false);
    expect(isValidPrivateVaultKey("ab")).toBe(false);
  });

  it("strips odometer fields from strict vehicle spec payloads", () => {
    const payload = buildVehicleSpecPayload({
      vehicle_id: "11111111-1111-4111-8111-111111111111",
      ownership_type: "owned",
      fuel_type: "diesel",
      make_model: "  Tata Starbus  ",
      model_year: 2024,
      chassis_last4: "ab12",
      engine_last4: "9x8y",
      wheelchair_accessible: true,
      cctv_installed: true,
      gps_device_ref: "GPS-01",
      zone_id: null,
      campus_code: "MAIN",
      current_odometer_km: 54321,
    });
    expect("current_odometer_km" in payload).toBe(false);
    expect(payload.make_model).toBe("Tata Starbus");
    expect(payload.chassis_last4).toBe("AB12");
    expect(payload.engine_last4).toBe("9X8Y");
  });

  it("formats INR from paise and neutralizes CSV formula injection", () => {
    expect(formatInrFromPaise(150000)).toContain("1,500");
    expect(csvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(csvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    const csv = buildCsv(["Route", "Note"], [["R-01", 'Delay, "rain"']]);
    expect(csv).toBe('Route,Note\r\nR-01,"Delay, ""rain"""');
  });

  it("summarizes and filters routes and assignments accurately", () => {
    const snapshot: TransportOperationsSnapshot = {
      routes: [
        {
          id: "r1",
          route_code: "R-01",
          name: "Gomti Nagar",
          status: "active",
          vehicle_id: "v1",
          vehicle_reg_no: "UP32AB1234",
          driver_id: "d1",
          driver_name: "Ramesh Kumar",
          attendant_id: null,
          attendant_name: null,
          morning_start_time: "07:00:00",
          afternoon_start_time: "14:30:00",
          stops: [
            {
              id: "s1",
              stop_order: 1,
              name: "Patrakarpuram",
              landmark: null,
              scheduled_pickup_time: "07:10:00",
              scheduled_drop_time: "14:50:00",
            },
          ],
        },
      ],
      assignments: [
        {
          id: "a1",
          student_id: "stu1",
          student_name: "Aarav Sharma",
          class_name: "5-A",
          route_id: "r1",
          route_code: "R-01",
          route_name: "Gomti Nagar",
          pickup_stop_id: "s1",
          pickup_stop_name: "Patrakarpuram",
          drop_stop_id: "s1",
          drop_stop_name: "Patrakarpuram",
          effective_from: "2026-04-01",
          effective_to: null,
          status: "active",
        },
      ],
      trips: [
        {
          id: "t1",
          route_id: "r1",
          route_code: "R-01",
          vehicle_id: "v1",
          trip_date: "2026-12-22",
          direction: "pickup",
          status: "in_progress",
          started_at: "2026-12-22T01:30:00Z",
          completed_at: null,
          last_stop_id: "s1",
          last_ping_at: null,
          freshness_note: null,
          delay_minutes: 0,
        },
      ],
      notices: [],
      students: [],
      vehicles: [],
      staff: [],
    };

    const summaries = summarizeRoutes(snapshot);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.activeStudents).toBe(1);
    expect(summaries[0]?.activeTrip?.id).toBe("t1");
    expect(filterRoutes(snapshot.routes, "patrakar", "active")).toHaveLength(1);
    expect(filterRoutes(snapshot.routes, "patrakar", "inactive")).toHaveLength(0);
    expect(filterAssignments(snapshot.assignments, "aarav", "r1", "active")).toHaveLength(1);
  });

  it("surfaces structured TransportApiError on non-OK API responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "conflict", message: "a proposal must be decided by a different person" }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(
      transportApi.decideClearance("22222222-2222-4222-8222-222222222222", { approve: true }),
    ).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      message: "a proposal must be decided by a different person",
    } satisfies Partial<TransportApiError>);
  });
});

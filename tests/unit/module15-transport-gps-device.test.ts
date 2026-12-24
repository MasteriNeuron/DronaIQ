import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authenticateGpsDevice, gpsCredentialFor, mapDeviceErr } from "@/lib/modules/transport-fleet/gps-device";
import { signBody } from "@/lib/security/integrationKeys";
import type { ApiError } from "@/lib/api/errors";

const T = "22222222-2222-4222-8222-222222222222";
const V = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const MASTER = "m".repeat(40);
const body = JSON.stringify({ latitude: 28.6, longitude: 77.2, recorded_at: "2026-12-20T05:30:00.000Z", provider_ref: "dev-1" });
const spec = (o: Record<string, unknown> = {}) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { tenant_id: T, gps_enabled: true, gps_key_version: 1, ...o }, error: null }) }) }) }) });
const req = (h: Record<string, string>) => new Request("https://dronaiq.test/api/device/transport-gps", { method: "POST", headers: h, body });
const signed = (vehicle: string, version = 1, ts = String(Math.floor(Date.now() / 1000))) => {
  const token = gpsCredentialFor(T, vehicle, version);
  return { "x-dronaiq-device": vehicle, "x-dronaiq-timestamp": ts, "x-dronaiq-signature": signBody(token, ts, body) };
};
const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as ApiError).status; } return 0; };

describe("Module 15 GPS device authentication (H2)", () => {
  const old = process.env.INTEGRATION_KEY_SECRET;
  beforeEach(() => { process.env.INTEGRATION_KEY_SECRET = MASTER; });
  afterEach(() => { process.env.INTEGRATION_KEY_SECRET = old; });

  it("accepts a correctly signed request for the vehicle and resolves the tenant from the database", async () => {
    expect(await authenticateGpsDevice(spec() as never, req(signed(V)), body)).toEqual({ tenantId: T, vehicleId: V });
  });
  it("rejects unsigned, bearer-only, wrong-vehicle, rotated-key, stale and disabled requests with a uniform 401", async () => {
    expect(await status(authenticateGpsDevice(spec() as never, req({ "x-dronaiq-device": V }), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec() as never, req({ "x-dronaiq-device": V, authorization: `Bearer ${gpsCredentialFor(T, V, 1)}` }), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec() as never, req({ ...signed(OTHER), "x-dronaiq-device": V }), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec({ gps_key_version: 2 }) as never, req(signed(V, 1)), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec() as never, req(signed(V, 1, String(Math.floor(Date.now() / 1000) - 3600))), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec({ gps_enabled: false }) as never, req(signed(V)), body))).toBe(401);
    expect(await status(authenticateGpsDevice(spec() as never, req(signed(V)), body.replace("28.6", "28.7")))).toBe(401);
  });
  it("is unavailable (503), not open, when the master secret is missing or short", async () => {
    const headers = signed(V);
    process.env.INTEGRATION_KEY_SECRET = "short";
    expect(await status(authenticateGpsDevice(spec() as never, req(headers), body))).toBe(503);
    delete process.env.INTEGRATION_KEY_SECRET;
    expect(await status(authenticateGpsDevice(spec() as never, req(headers), body))).toBe(503);
  });
  it("maps ingestion errors without database detail", () => {
    expect(mapDeviceErr({ code: "P0409", hint: "no_active_trip" }).status).toBe(409);
    expect(mapDeviceErr({ code: "P0429" }).status).toBe(429);
    expect(mapDeviceErr({ code: "XX000" }).status).toBe(500);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { gpsCredentialFor } from "@/lib/modules/transport-fleet/gps-device";
import { signBody } from "@/lib/security/integrationKeys";
import { ApiError } from "@/lib/api/errors";

/**
 * HTTP-level tests (real route handlers, real auth wrapper, real permission check, real service, real device authentication).
 * Only the outside world is faked: the signed-in user, the database client and the plugin registry. Synthetic ids only.
 * What they prove is the HTTP contract (status codes, who the database is asked about, no leakage); the decision that a guardian
 * may or may not see a child's transport data is made in PostgreSQL and is proven by tests/db/module15-guardian-*.pg.mjs.
 */
const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const PARENT = "22222222-2222-4222-8222-222222222222";
const VEHICLE = "33333333-3333-4333-8333-333333333333";
const VEHICLE_B = "44444444-4444-4444-8444-444444444444";

const state = {
  user: { id: PARENT } as { id: string } | null,
  memberships: [{ tenant_id: TENANT, role: "parent", status: "active" }] as Array<{ tenant_id: string; role: string; status: string }>,
  tenantStatus: "active",
  pluginError: null as Error | null,
  rpcResult: { data: null as unknown, error: null as null | { code?: string; message: string; hint?: string } },
  spec: { data: { tenant_id: TENANT, gps_enabled: true, gps_key_version: 1 } as Record<string, unknown> | null, error: null as unknown },
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
};

vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => state.user }));
vi.mock("@/lib/tenant/store", () => ({ supabaseTenantStore: { findTenantById: async (id: string) => (id ? { id, status: state.tenantStatus } : null) } }));
vi.mock("@/lib/plugins/registry", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/plugins/registry")>()), assertPluginEnabled: async () => { if (state.pluginError) throw state.pluginError; } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => table === "tenant_memberships"
          ? Promise.resolve({ data: state.memberships, error: null })
          : { maybeSingle: async () => state.spec },
      }),
    }),
    rpc: async (fn: string, args: Record<string, unknown> = {}) => { if (fn !== "iam_access_context_v1") state.rpcCalls.push({ fn, args }); /* Module 27 resolves access before every route; these tests assert the transport calls */ return state.rpcResult; },
  }),
}));

import { GET as parentSummary } from "@/app/api/v1/transport/parent/summary/route";
import { POST as devicePing } from "@/app/api/device/transport-gps/route";

const MASTER = "m".repeat(40);
beforeEach(() => {
  process.env.INTEGRATION_KEY_SECRET = MASTER;
  state.user = { id: PARENT };
  state.memberships = [{ tenant_id: TENANT, role: "parent", status: "active" }];
  state.tenantStatus = "active"; state.pluginError = null;
  state.rpcResult = { data: null, error: null };
  state.spec = { data: { tenant_id: TENANT, gps_enabled: true, gps_key_version: 1 }, error: null };
  state.rpcCalls = [];
});

const SUMMARY = { children: [{ student_id: "s1", student_name: "Synthetic Child" }], boarding_events: [], notices: [{ title: "Synthetic delay" }] };
const get = (headers: Record<string, string> = {}, url = "https://dronaiq.test/api/v1/transport/parent/summary") => parentSummary(new Request(url, { method: "GET", headers }));

describe("GET /api/v1/transport/parent/summary (HTTP)", () => {
  it("returns the database's summary for the signed-in parent and asks about exactly that parent and school", async () => {
    state.rpcResult = { data: SUMMARY, error: null };
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SUMMARY);
    expect(state.rpcCalls).toEqual([{ fn: "transport_parent_summary", args: { p_tenant_id: TENANT, p_actor: PARENT } }]);
  });
  it("cannot be pointed at another person or school: query string and headers never choose the actor, and a foreign school is refused", async () => {
    state.rpcResult = { data: SUMMARY, error: null };
    await get({ "x-user-id": "55555555-5555-4555-8555-555555555555" }, "https://dronaiq.test/api/v1/transport/parent/summary?actor=55555555-5555-4555-8555-555555555555&p_actor=x");
    expect(state.rpcCalls[0]!.args).toEqual({ p_tenant_id: TENANT, p_actor: PARENT });
    state.rpcCalls = [];
    const res = await get({ "x-tenant-id": OTHER_TENANT });
    expect([400, 403]).toContain(res.status);
    expect(state.rpcCalls).toEqual([]);
  });
  it("an anonymous caller gets 401 and nothing is asked of the database", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
    expect(state.rpcCalls).toEqual([]);
  });
  it("roles without parent transport access, inactive members, suspended schools and a disabled plugin are all refused before the database", async () => {
    state.memberships = [{ tenant_id: TENANT, role: "teacher", status: "active" }];
    expect((await get()).status).toBe(403);
    state.memberships = [{ tenant_id: TENANT, role: "parent", status: "suspended" }];
    expect((await get()).status).toBe(403);
    state.memberships = [{ tenant_id: TENANT, role: "parent", status: "active" }]; state.tenantStatus = "suspended";
    expect((await get()).status).toBe(403);
    state.tenantStatus = "active"; state.pluginError = new ApiError(403, "forbidden");
    expect((await get()).status).toBe(403);
    expect(state.rpcCalls).toEqual([]);
  });
  it("a guardian that Module 4 refuses gets an empty summary (200, no children, events or notices) rather than an error that reveals why", async () => {
    state.rpcResult = { data: { children: [], boarding_events: [], notices: [] }, error: null };
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ children: [], boarding_events: [], notices: [] });
  });
  it("database failures never leak their message: 42501 becomes a plain 403, anything unknown a plain 500", async () => {
    state.rpcResult = { data: null, error: { code: "42501", message: "forbidden: custody order CO-77 blocks guardian g-12" } };
    let res = await get(); let text = await res.text();
    expect(res.status).toBe(403); expect(text).not.toMatch(/custody|CO-77|g-12/);
    state.rpcResult = { data: null, error: { code: "XX000", message: 'relation "transport_notices" exploded at 10.0.0.5' } };
    res = await get(); text = await res.text();
    expect(res.status).toBe(500); expect(text).not.toMatch(/transport_notices|10\.0\.0\.5|exploded/);
  });
});

const PING = { latitude: 28.6139, longitude: 77.209, recorded_at: new Date().toISOString(), provider_ref: "dev-ref-1", speed_kmph: 31 };
const sign = (vehicle: string, body: string, o: { version?: number; ts?: string; tenant?: string } = {}) => {
  const ts = o.ts ?? String(Math.floor(Date.now() / 1000));
  return { "x-dronaiq-device": vehicle, "x-dronaiq-timestamp": ts, "x-dronaiq-signature": signBody(gpsCredentialFor(o.tenant ?? TENANT, vehicle, o.version ?? 1), ts, body), "content-type": "application/json" };
};
const post = (headers: Record<string, string>, body: string) => devicePing(new Request("https://dronaiq.test/api/device/transport-gps", { method: "POST", headers, body }));

describe("POST /api/device/transport-gps (HTTP, signed device)", () => {
  it("accepts a correctly signed ping: 201, and the school and vehicle come from the database row", async () => {
    state.rpcResult = { data: { accepted: true, duplicate: false, trip_id: "t-1" }, error: null };
    const body = JSON.stringify(PING);
    const res = await post(sign(VEHICLE, body), body);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ accepted: true, duplicate: false, trip_id: "t-1" });
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0]!.fn).toBe("transport_ingest_gps_ping");
    expect(state.rpcCalls[0]!.args).toMatchObject({ p_tenant_id: TENANT, p_vehicle_id: VEHICLE, p_latitude: PING.latitude, p_longitude: PING.longitude, p_provider_ref: "dev-ref-1" });
  });
  it("a signed body that tries to name another school, vehicle or trip is refused (400) and never stored", async () => {
    const body = JSON.stringify({ ...PING, tenant_id: OTHER_TENANT, vehicle_id: VEHICLE_B, trip_id: "forged" });
    const res = await post(sign(VEHICLE, body), body);
    expect(res.status).toBe(400);
    expect(state.rpcCalls).toEqual([]);
  });
  it("a ping the database declines to store is acknowledged with 200, not 201", async () => {
    state.rpcResult = { data: { accepted: false, duplicate: true, trip_id: "t-1" }, error: null };
    const body = JSON.stringify(PING);
    expect((await post(sign(VEHICLE, body), body)).status).toBe(200);
  });
  it("rejects with one uniform 401 and never reaches the ingestion function: unsigned, bearer-only, tampered body, stale, wrong vehicle key, rotated key, disabled device, unknown vehicle", async () => {
    const body = JSON.stringify(PING); const ok = sign(VEHICLE, body);
    const cases: Array<[string, Record<string, string>, string]> = [
      ["unsigned", { "x-dronaiq-device": VEHICLE }, body],
      ["bearer only", { "x-dronaiq-device": VEHICLE, authorization: `Bearer ${gpsCredentialFor(TENANT, VEHICLE, 1)}` }, body],
      ["tampered body", ok, body.replace("28.6139", "28.7")],
      ["stale timestamp", sign(VEHICLE, body, { ts: String(Math.floor(Date.now() / 1000) - 3600) }), body],
      ["another vehicle's key", { ...sign(VEHICLE_B, body), "x-dronaiq-device": VEHICLE }, body],
      ["not a vehicle id", { ...ok, "x-dronaiq-device": "not-a-uuid" }, body],
    ];
    for (const [name, headers, b] of cases) {
      const res = await post(headers, b);
      expect([name, res.status]).toEqual([name, 401]);
      expect(await res.json()).toEqual({ error: "unauthenticated" });
    }
    state.spec = { data: { tenant_id: TENANT, gps_enabled: true, gps_key_version: 2 }, error: null };       // key rotated after the device was provisioned
    expect((await post(ok, body)).status).toBe(401);
    state.spec = { data: { tenant_id: TENANT, gps_enabled: false, gps_key_version: 1 }, error: null };      // device disabled
    expect((await post(ok, body)).status).toBe(401);
    state.spec = { data: null, error: null };                                                              // unknown vehicle
    expect((await post(ok, body)).status).toBe(401);
    expect(state.rpcCalls).toEqual([]);
  });
  it("a credential minted for a different school does not authenticate the vehicle", async () => {
    const body = JSON.stringify(PING);
    expect((await post(sign(VEHICLE, body, { tenant: OTHER_TENANT }), body)).status).toBe(401);
    expect(state.rpcCalls).toEqual([]);
  });
  it("is unavailable (503), not open, when the server secret is missing or too short", async () => {
    const body = JSON.stringify(PING); const headers = sign(VEHICLE, body);
    process.env.INTEGRATION_KEY_SECRET = "short";
    expect((await post(headers, body)).status).toBe(503);
    delete process.env.INTEGRATION_KEY_SECRET;
    expect((await post(headers, body)).status).toBe(503);
  });
  it("refuses oversized bodies (413) before looking anything up, and bad JSON or out-of-range values with 422", async () => {
    const big = JSON.stringify({ ...PING, provider_ref: "x".repeat(5000) });
    expect((await post({ ...sign(VEHICLE, big), "content-length": String(big.length) }, big)).status).toBe(413);
    expect(state.rpcCalls).toEqual([]);
    const junk = "{not json";
    expect((await post(sign(VEHICLE, junk), junk)).status).toBe(422);
    const range = JSON.stringify({ ...PING, latitude: 123 });
    expect([422, 400]).toContain((await post(sign(VEHICLE, range), range)).status);
    expect(state.rpcCalls).toEqual([]);
  });
  it("maps database refusals to safe statuses with no database detail: no active trip 409, out of window 422, rate limited 429, unknown 500", async () => {
    const body = JSON.stringify(PING); const headers = sign(VEHICLE, body);
    for (const [error, status] of [[{ code: "P0409", message: "trip 7 not found for vehicle", hint: "no_active_trip" }, 409], [{ code: "P0422", message: "ts" }, 422], [{ code: "P0429", message: "x" }, 429], [{ code: "XX000", message: 'relation "transport_gps_events" broke' }, 500]] as const) {
      state.rpcResult = { data: null, error };
      const res = await post(headers, body); const text = await res.text();
      expect(res.status).toBe(status);
      expect(text).not.toMatch(/transport_gps_events|trip 7|relation/);
    }
  });
  it("throttles one noisy device (429) without affecting another vehicle", async () => {
    state.rpcResult = { data: { accepted: true, duplicate: false, trip_id: "t-1" }, error: null };
    const noisy = "55555555-5555-4555-8555-555555555555";
    state.spec = { data: { tenant_id: TENANT, gps_enabled: true, gps_key_version: 1 }, error: null };
    const body = JSON.stringify(PING);
    const statuses: number[] = [];
    for (let i = 0; i < 45; i++) statuses.push((await post(sign(noisy, body), body)).status);
    expect(statuses.slice(0, 40).every((s) => s === 201)).toBe(true);
    expect(statuses.slice(40).every((s) => s === 429)).toBe(true);
    expect((await post(sign(VEHICLE_B, body), body)).status).toBe(201);
  });
});

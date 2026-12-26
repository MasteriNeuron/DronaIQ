import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The daily job runs with the service role, so nothing may happen for a caller without the cron secret. */
const state = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/rpc", () => ({ call: async (_db: unknown, fn: string) => { state.calls.push(fn); return fn === "tenants_with_plugin" ? [] : {}; } }));
vi.mock("@/core/wiring", () => ({ adminDb: () => ({}), getDispatcher: () => ({ notify: async () => {} }), getVaultService: () => ({}) }));
vi.mock("@/lib/entitlements", () => ({ requirePlugin: async () => {} }));
vi.mock("@/modules/principal-pulse/job", () => ({ runPrincipalPulse: async () => ({}) }));

const run = async (authorization?: string) =>
  (await import("@/app/api/cron/daily/route")).GET(new Request("https://app.example.test/api/cron/daily", { headers: authorization ? { authorization } : {} }));

beforeEach(() => { state.calls = []; });
afterEach(() => { vi.unstubAllEnvs(); });

describe("GET /api/cron/daily", () => {
  it.each([undefined, "Bearer wrong", "synthetic-cron-secret"])("refuses %s without touching the database", async (header) => {
    vi.stubEnv("CRON_SECRET", "synthetic-cron-secret");
    expect((await run(header)).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("refuses everyone when no secret is configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await run("Bearer ")).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("runs both branches' jobs for the right secret", async () => {
    vi.stubEnv("CRON_SECRET", "synthetic-cron-secret");
    expect((await run("Bearer synthetic-cron-secret")).status).toBe(200);
    expect(state.calls).toEqual(expect.arrayContaining(["fee_run_daily", "transport_prune_gps_events", "billing_lifecycle_run", "authz_expire_sweep"]));
  });
});

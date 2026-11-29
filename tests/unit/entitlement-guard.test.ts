import { describe, expect, it } from "vitest";
import { createEntitlementGuard, EntitlementError, entitlementErrorResponse } from "@/lib/entitlements/guard";
import type { EntitlementRecord, TenantRecord, TenantStore } from "@/lib/tenant/types";

const tenant = (over: Partial<TenantRecord> = {}): TenantRecord => ({
  id: "t1", slug: "abc", customDomain: null, institutionType: "k12_school", board: "CBSE", name: "ABC",
  city: null, state: null, studentBand: null, status: "active", themeId: "royal-oxford", brandConfig: {}, ...over,
});
const ent = (over: Partial<EntitlementRecord> = {}): EntitlementRecord => ({
  pluginKey: "fee_recovery", enabled: true, planTier: "pro", config: {}, validUntil: null, ...over,
});
const store = (t: TenantRecord | null, rows: EntitlementRecord[]): TenantStore => ({
  findTenantById: async () => t, findTenantBySlug: async () => t, findTenantByCustomDomain: async () => t,
  listEntitlements: async () => rows,
});
const NOW = new Date("2026-11-28T00:00:00Z");
const guard = (t: TenantRecord | null, rows: EntitlementRecord[]) =>
  createEntitlementGuard({ store: store(t, rows), now: () => NOW, ttlMs: 0 });

describe("requirePlugin", () => {
  it("allows an enabled, unexpired plugin", async () => {
    await expect(guard(tenant(), [ent()]).requirePlugin("t1", "fee_recovery")).resolves.toMatchObject({ planTier: "pro" });
  });

  it("blocks a disabled plugin with 403", async () => {
    const err = await guard(tenant(), [ent({ enabled: false })]).requirePlugin("t1", "fee_recovery").catch((e) => e);
    expect(err).toBeInstanceOf(EntitlementError);
    expect(err.status).toBe(403);
    expect(entitlementErrorResponse(err)!.status).toBe(403);
  });

  it("blocks a plugin that was never granted (URL guessing)", async () => {
    await expect(guard(tenant(), [ent()]).requirePlugin("t1", "parent_ai")).rejects.toMatchObject({ status: 403, reason: "plugin_not_entitled" });
  });

  it("blocks an expired entitlement at call time", async () => {
    await expect(guard(tenant(), [ent({ validUntil: "2026-11-27T23:59:59Z" })]).requirePlugin("t1", "fee_recovery"))
      .rejects.toMatchObject({ status: 403, reason: "plugin_expired" });
  });

  it("blocks everything for suspended and unknown tenants", async () => {
    await expect(guard(tenant({ status: "suspended" }), [ent()]).requirePlugin("t1", "fee_recovery")).rejects.toMatchObject({ status: 403 });
    await expect(guard(null, []).requirePlugin("nope", "fee_recovery")).rejects.toMatchObject({ status: 403 });
  });

  it("403 body does not leak the denial reason", async () => {
    const res = entitlementErrorResponse(new EntitlementError("plugin_expired", "fee_recovery"))!;
    expect(await res.json()).toEqual({ error: "forbidden" });
  });

  it("ignores non-entitlement errors", () => {
    expect(entitlementErrorResponse(new Error("boom"))).toBeNull();
  });
});

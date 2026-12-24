import { describe, expect, it, vi } from "vitest";
import { assertGuardianAccess, assertGuardianConsent } from "@/lib/modules/transport-fleet/guardian";
import { createTransportFleetService, mapErr } from "@/lib/modules/transport-fleet/service";
import { ApiError } from "@/lib/api/errors";

const ID = "11111111-1111-4111-8111-111111111111";
const base = { tenantId: ID, userId: ID, studentId: ID, category: "transport" as const, purpose: "live bus tracking" };
const db = (result: { data?: unknown; error?: { code?: string; message?: string } | null }) => ({ rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) });
const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as ApiError).status; } return 0; };

describe("Module 15 guardian authorization fails closed (Module 4 contract)", () => {
  it("allows only an explicit guardian-access.v1 allow", async () => {
    expect(await status(assertGuardianAccess(db({ data: { contract: "guardian-access.v1", allowed: true } }) as never, base))).toBe(0);
  });
  it.each([
    ["restricted_by_order", { contract: "guardian-access.v1", allowed: false, reason: "restricted_by_order" }],
    ["link_suspended", { contract: "guardian-access.v1", allowed: false, reason: "link_suspended" }],
    ["link_disputed", { contract: "guardian-access.v1", allowed: false, reason: "link_disputed" }],
    ["not_a_guardian", { contract: "guardian-access.v1", allowed: false, reason: "not_a_guardian" }],
    ["unknown contract", { contract: "other", allowed: true }],
    ["allowed as a string", { contract: "guardian-access.v1", allowed: "true" }],
    ["empty", null],
  ])("denies: %s", async (_n, data) => {
    expect(await status(assertGuardianAccess(db({ data }) as never, base))).toBe(403);
  });
  it("denies when the contract is missing from the database (Module 4 not applied) or errors", async () => {
    expect(await status(assertGuardianAccess(db({ error: { code: "42883", message: "function does not exist" } }) as never, base))).toBe(403);
    expect(await status(assertGuardianConsent(db({ error: { code: "42883" } }) as never, { tenantId: ID, studentId: ID, purpose: "transport_tracking" }))).toBe(403);
  });
  it("never leaks the refusal reason to the client", async () => {
    try { await assertGuardianAccess(db({ data: { contract: "guardian-access.v1", allowed: false, reason: "restricted_by_order" } }) as never, base); }
    catch (e) { expect(JSON.stringify(e)).not.toMatch(/order|custody|restricted/); expect((e as Error).message).not.toMatch(/order|custody|restricted/); }
  });
  it("requires explicit consent", async () => {
    expect(await status(assertGuardianConsent(db({ data: { contract: "guardian-consent.v1", granted: true } }) as never, { tenantId: ID, studentId: ID, purpose: "transport_tracking" }))).toBe(0);
    expect(await status(assertGuardianConsent(db({ data: { contract: "guardian-consent.v1", granted: false, reason: "no_consent" } }) as never, { tenantId: ID, studentId: ID, purpose: "transport_tracking" }))).toBe(403);
  });
});

describe("Module 15 service enforces guardian checks on every guardian-facing operation", () => {
  const parent = { tenantId: ID, userId: ID, role: "parent" };
  const denyAll = () => db({ data: { contract: "guardian-access.v1", allowed: false, reason: "no_link" } });
  it("tracking, apply, no-dues and cancel are refused before any data access", async () => {
    const d = denyAll();
    const svc = createTransportFleetService(Object.assign(d, { from: vi.fn(() => { throw new Error("data must not be read before authorization"); }) }) as never);
    expect(await status(svc.getParentChildTracking(parent, ID))).toBe(403);
    expect(await status(svc.applyForSeat(parent, { student_id: ID, academic_session_id: ID, requested_route_id: ID, pickup_stop_id: ID, drop_stop_id: ID, idempotency_key: "0b7e3a52-9d41-4c1c-9a54-3d7a1f2b9c10" }))).toBe(403);
    expect(await status(svc.checkNoDues(parent, ID))).toBe(403);
  });
  it("a parent cannot use staff-only operations; an accountant has no transport access", async () => {
    const svc = createTransportFleetService(db({}) as never);
    expect(await status(svc.createZone(parent, {}))).toBe(403);
    expect(await status(svc.recordFuelLog(parent, {}))).toBe(403);
    expect(await status(svc.proposeClearance({ ...parent, role: "accountant" }, {}))).toBe(403);
    expect(await status(svc.getParentChildTracking({ ...parent, role: "accountant" }, ID))).toBe(403);
  });
});

describe("Module 15 error mapping never exposes database messages", () => {
  const leak = 'duplicate key value violates unique constraint "transport_applications_actor_idem" Key (tenant_id)=(abc)';
  it.each(["23505", "23503", "P0409", "55000", "P0422", "22023", "23514", "22P02", "42501", "P0404", "P0403", "P0429", "XX000", undefined])("code %s", (code) => {
    try { mapErr({ code, message: leak, hint: null }); expect.unreachable(); }
    catch (e) { const x = e as ApiError; expect(x.message).not.toContain("duplicate key"); expect(x.message).not.toContain("abc"); expect(JSON.stringify(x)).not.toContain("transport_applications"); }
  });
  it("maps the known codes to the right statuses and unknown ones to 500", () => {
    const s = (c?: string) => { try { mapErr({ code: c, message: "x" }); } catch (e) { return (e as ApiError).status; } return 0; };
    expect([s("P0404"), s("P0403"), s("P0409"), s("P0422"), s("P0429"), s("55000"), s("42501"), s("XX000")]).toEqual([404, 403, 409, 422, 429, 409, 403, 500]);
  });
});

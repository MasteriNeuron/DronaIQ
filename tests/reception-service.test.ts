import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createReceptionService } from "@/lib/modules/reception/service";

const C = { tenantId: "a0000000-0000-4000-8000-000000000001", userId: "b0000000-0000-4000-8000-000000000001", role: "admin_staff" };
const uuid = "c0000000-0000-4000-8000-000000000009";
const rpcOf = (impl: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: { code?: string; message: string } }) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Rpc = { async rpc(fn, args = {}) { calls.push({ fn, args }); const r = impl(fn, args); return { data: r.data ?? null, error: r.error ?? null }; } };
  return { db, calls };
};
const fail = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as ApiError; } throw new Error("expected an error"); };

describe("reception service", () => {
  it("maps database refusals to safe API errors, and never leaks the reason for a 403", async () => {
    for (const [code, status] of [["42501", 403], ["P0404", 404], ["P0409", 409], ["22023", 422], ["XX000", 500]] as const) {
      const { db } = rpcOf(() => ({ error: { code, message: "reception_access: guardian not verified (custody order 7)" } }));
      const e = await fail(createReceptionService(db).visits.get(C, uuid));
      expect(e.status).toBe(status);
      if (status === 403 || status === 500) expect(JSON.stringify({ m: e.message, c: e.code })).not.toMatch(/custody|guardian|verified/);
    }
  });
  it("always sends the tenant and person from the session, never from the body", async () => {
    const { db, calls } = rpcOf(() => ({ data: { blocked: false, visit: { id: uuid } } }));
    await createReceptionService(db).visits.create(C, { visit_kind: "walk_in", visitor_name: "Synthetic", phone: "9811100001", purpose: "Meet" });
    expect(calls[0]!.args).toMatchObject({ p_tenant_id: C.tenantId, p_actor_id: C.userId });
    const e = await fail(createReceptionService(db).visits.create(C, { visit_kind: "walk_in", purpose: "x1", tenant_id: "evil" }));
    expect(e).toBeTruthy(); expect(calls).toHaveLength(1);
  });
  it("a blocked visitor is a 409 that says nothing about why", async () => {
    const { db } = rpcOf(() => ({ data: { blocked: true } }));
    const e = await fail(createReceptionService(db).visits.create(C, { visit_kind: "walk_in", visitor_name: "Synthetic", phone: "9811100001", purpose: "Meet" }));
    expect(e).toMatchObject({ status: 409, code: "visitor_not_permitted" });
    const ci = await fail(createReceptionService(db).visits.checkIn(C, uuid, {}));
    expect(ci.status).toBe(409);
  });
  it("a pickup for someone who may not collect is a 403 pickup_not_authorized", async () => {
    const { db } = rpcOf(() => ({ data: { authorized: false } }));
    const e = await fail(createReceptionService(db).pickups.request(C, { student_id: uuid, guardian_id: uuid, reason: "Doctor" }));
    expect(e).toMatchObject({ status: 403, code: "pickup_not_authorized" });
  });
  it("a pickup needs exactly one person, and a handover with a wrong or expired code is a 422", async () => {
    const { db } = rpcOf((fn) => (fn === "reception_pickup_handover_v1" ? { data: { released: false, reason: "otp_mismatch" } } : { data: {} }));
    const s = createReceptionService(db);
    await expect(s.pickups.request(C, { student_id: uuid, reason: "Doctor" })).rejects.toThrow();
    await expect(s.pickups.request(C, { student_id: uuid, guardian_id: uuid, authorization_id: uuid, reason: "Doctor" })).rejects.toThrow();
    expect(await fail(s.pickups.handover(C, uuid, { otp: "123456" }))).toMatchObject({ status: 422, code: "invalid_otp" });
    const exp = rpcOf(() => ({ data: { released: false, reason: "otp_expired" } }));
    expect(await fail(createReceptionService(exp.db).pickups.handover(C, uuid, { otp: "123456" }))).toMatchObject({ status: 422, code: "otp_expired" });
    const chg = rpcOf(() => ({ data: { released: false, reason: "authorization_changed" } }));
    expect(await fail(createReceptionService(chg.db).pickups.handover(C, uuid, {}))).toMatchObject({ status: 403 });
    await expect(s.pickups.handover(C, uuid, { otp: "abc" })).rejects.toThrow();
  });
  it("validates ids, dates and reasons before calling the database", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const s = createReceptionService(db);
    await expect((async () => s.visits.get(C, "not-a-uuid"))()).rejects.toThrow();
    await expect((async () => s.visits.cancel(C, uuid, { reason: "x" }))()).rejects.toThrow();
    await expect((async () => s.visits.reschedule(C, uuid, { expected_start: "tomorrow" }))()).rejects.toThrow();
    await expect((async () => s.analytics(C, { from: "22-12-2026" }))()).rejects.toThrow();
    await expect((async () => s.restrictions.create(C, { person_name: "A", level: "blocked", reason: "r" }))()).rejects.toThrow();
    await expect((async () => s.visits.decide(C, uuid, { decision: "maybe" }))()).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

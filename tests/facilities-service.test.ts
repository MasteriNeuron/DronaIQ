import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createFacilitiesService } from "@/lib/modules/facilities/service";

const C = { tenantId: "a0000000-0000-4000-8000-000000000001", userId: "b0000000-0000-4000-8000-000000000001", role: "teacher" };
const uuid = "c0000000-0000-4000-8000-000000000009";
const rpcOf = (impl: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: { code?: string; message: string } }) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Rpc = { async rpc(fn, args = {}) { calls.push({ fn, args }); const r = impl(fn, args); return { data: r.data ?? null, error: r.error ?? null }; } };
  return { db, calls };
};
/** The route wrapper turns a ZodError into a 422, so a shape error counts as 422 here. */
const fail = async (f: () => unknown) => { try { await f(); } catch (e) { if (e instanceof ApiError) return e; if ((e as Error).name === "ZodError") return { status: 422 } as ApiError; throw e; } throw new Error("expected an error"); };

describe("facilities service", () => {
  it("maps database refusals to safe API errors and never leaks the reason for a 403 or 500", async () => {
    for (const [code, status] of [["42501", 403], ["P0404", 404], ["P0409", 409], ["P0414", 429], ["22023", 422], ["XX000", 500]] as const) {
      const { db } = rpcOf(() => ({ error: { code, message: "facility_access: vendor Acme is assigned to north campus boiler" } }));
      const e = await fail(() => createFacilitiesService(db).workOrders.get(C, uuid));
      expect(e.status).toBe(status);
      if (status === 403 || status === 500) expect(JSON.stringify({ m: e.message, c: e.code })).not.toMatch(/Acme|boiler|north/);
    }
  });
  it("always sends the school and person from the session, and refuses a body that tries to set them", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createFacilitiesService(db);
    await svc.locations.update(C, uuid, { name: "Room 12", expected_version: 3 });
    expect(calls[0]!.args).toMatchObject({ p_tenant_id: C.tenantId, p_actor_id: C.userId, p_expected_version: 3, p: { name: "Room 12", id: uuid } });
    expect((await fail(() => svc.locations.update(C, uuid, { name: "Room 12", tenant_id: "evil" }))).status).toBe(422);
    expect((await fail(() => svc.requests.submit(C, { idempotency_key: "retry-safe-key", category: "other", title: "Leak", actor_id: "evil", location_id: uuid }))).status).toBe(422);
    expect(calls).toHaveLength(1);
  });
  it("validates shapes before the database is called", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createFacilitiesService(db);
    for (const bad of [
      () => svc.requests.submit(C, { idempotency_key: "short", category: "other", title: "A leaking tap", location_id: uuid }),
      () => svc.requests.submit(C, { idempotency_key: "long-enough-key", category: "magic", title: "A leaking tap" }),
      () => svc.workOrders.create(C, { title: "No key here" }),
      () => svc.workOrders.transition(C, uuid, { action: "explode" }),
      () => svc.parts.request(C, { idempotency_key: "long-enough-key", wo_id: uuid, item_id: uuid, location_id: uuid, quantity: -2 }),
      () => svc.costs.add(C, { idempotency_key: "long-enough-key", wo_id: uuid, kind: "parts", amount_paise: 100 }),
      () => svc.costs.add(C, { idempotency_key: "long-enough-key", wo_id: uuid, kind: "other", amount_paise: 10.5 }),
      () => svc.documents.link(C, { entity_kind: "work_order", entity_id: uuid, document_ref: "https://example.test/x.pdf" }),
      () => svc.inspections.complete(C, uuid, { results: [{ result: "maybe" }] }),
      () => svc.budgets.save(C, { year_label: "2026", category: "other", amount_paise: 1 }),
      () => svc.workOrders.get(C, "not-a-uuid"),
    ]) expect((await fail(bad)).status).toBe(422);
    expect(calls).toHaveLength(0);
  });
  it("passes idempotency keys through so a retry is the same record", async () => {
    const { db, calls } = rpcOf(() => ({ data: { id: uuid } }));
    const svc = createFacilitiesService(db);
    await svc.workOrders.create(C, { idempotency_key: "retry-safe-key-1", location_id: uuid, title: "Fix the door" });
    await svc.parts.request(C, { idempotency_key: "retry-safe-key-2", wo_id: uuid, item_id: uuid, location_id: uuid, quantity: 2 });
    await svc.parts.return(C, uuid, { idempotency_key: "retry-safe-key-3", quantity: 1 });
    await svc.costs.add(C, { idempotency_key: "retry-safe-key-4", wo_id: uuid, kind: "vendor", amount_paise: 5000 });
    await svc.emergencies.declare(C, { idempotency_key: "retry-safe-key-5", location_id: uuid, title: "Ceiling collapse" });
    expect(calls.map((c) => (c.args.p as Record<string, unknown> | undefined)?.idempotency_key ?? c.args.p_idempotency_key)).toEqual(["retry-safe-key-1", "retry-safe-key-2", "retry-safe-key-3", "retry-safe-key-4", "retry-safe-key-5"]);
  });
  it("hands each action the right function name and arguments", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createFacilitiesService(db);
    await svc.workOrders.transition(C, uuid, { action: "complete", note: "All done and tested", expected_version: 4 });
    await svc.workOrders.approve(C, uuid, { decision: "approve" });
    await svc.parts.issue(C, uuid); await svc.costs.post(C, uuid, { expense_account_id: uuid, payable_account_id: "d0000000-0000-4000-8000-000000000001" });
    await svc.schedules.run(C, {}); await svc.maintenance(C, {});
    expect(calls.map((c) => c.fn)).toEqual(["facility_wo_transition_v1", "facility_wo_approve_v1", "facility_part_issue_v1", "facility_cost_post_v1", "facility_schedule_run_v1", "facility_maintenance_v1"]);
    expect(calls[0]!.args).toMatchObject({ p_action: "complete", p: { note: "All done and tested", expected_version: 4 } });
    expect(calls[1]!.args).toMatchObject({ p_decision: "approve", p_note: null });
  });
});

describe("facilities routes", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith("route.ts") ? [p] : []; });
  const files = walk(join(process.cwd(), "app", "api", "v1", "facilities"));
  it("every route is a tenant route with the staff permission, and takes no tenant or person from the request", () => {
    expect(files.length).toBeGreaterThanOrEqual(50);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/tenantRoute(<\{ id: string \}>)?\("campus_life:read", "core\.campus_life"/);
      expect(src, f).not.toMatch(/createAdminClient|tenantId:\s*[^c]|searchParams\.get\("(tenant|actor)/);
    }
  });
});

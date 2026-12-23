import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createCafeteriaService } from "@/lib/modules/cafeteria/service";
vi.mock("server-only", () => ({}));

/** The cafeteria service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity and route guards, not database rules (those are in tests/db). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createCafeteriaService(db) };
}
const line = { variant_id: ID, qty: 2 };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person, and a body cannot override them", async () => {
    const { svc, calls } = rec();
    await svc.createOrder(actor, ID, { customer_kind: "guest", guest_name: "Visiting Parent", lines: [line], idempotency_key: "idem-key-0001" });
    expect(calls[0]).toMatchObject({ fn: "caf_order_create_v1", args: { p_tenant_id: T, p_actor_id: U, p_facility_id: ID } });
    await expect((async () => svc.createOrder(actor, ID, { customer_kind: "guest", guest_name: "Visiting Parent", lines: [line], idempotency_key: "idem-key-0001", tenant_id: "x", cashier_id: "y" }))()).rejects.toThrow();
    await expect((async () => svc.saveFacility(actor, { code: "M1", name: "Main Mess", kind: "mess", p_tenant_id: ID }))()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.saveFacility(actor, { code: "bad code", name: "Main Mess", kind: "mess" }),
      () => svc.saveFacility(actor, { code: "M1", name: "Main Mess", kind: "restaurant" }),
      () => svc.saveFacility(actor, { code: "M1", name: "Main Mess", kind: "mess", settings: { gst: 18 } }),
      () => svc.saveWindow(actor, ID, { code: "LUNCH", name: "Lunch", starts_at: "noon", ends_at: "14:00" }),
      () => svc.saveVariant(actor, ID, { label: "Plate", price_paise: -1 }),
      () => svc.saveVariant(actor, ID, { label: "Plate", price_paise: 12.5 }),
      () => svc.createOrder(actor, ID, { customer_kind: "student", student_id: "not-a-uuid", lines: [line], idempotency_key: "idem-key-0001" }),
      () => svc.createOrder(actor, ID, { customer_kind: "student", student_id: ID2, lines: [], idempotency_key: "idem-key-0001" }),
      () => svc.createOrder(actor, ID, { customer_kind: "student", student_id: ID2, lines: [{ variant_id: ID, qty: 0 }], idempotency_key: "idem-key-0001" }),
      () => svc.createOrder(actor, ID, { customer_kind: "student", student_id: ID2, lines: [line], idempotency_key: "short" }),
      () => svc.createOrder(actor, ID, { customer_kind: "student", student_id: ID2, lines: [{ ...line, price_paise: 1 }], idempotency_key: "idem-key-0001" }),
      () => svc.payOrder(actor, ID, { payment_method: "card" }),
      () => svc.payOrder(actor, ID, { payment_method: "upi_manual", payment_reference: "no spaces allowed" }),
      () => svc.payOrder(actor, ID, { payment_method: "cash", card_number: "4111111111111111" }),
      () => svc.checkoutOrder(actor, ID, { payment_method: "cash" }),
      () => svc.requestRefund(actor, ID, { reason: "x", idempotency_key: "idem-key-0002" }),
      () => svc.decideRefund(actor, ID, {}),
      () => svc.openShift(actor, ID, { counter_id: ID2, opening_cash_paise: -5, idempotency_key: "idem-key-0003" }),
      () => svc.issueMeal(actor, ID, { window_id: ID2, subject_kind: "robot", idempotency_key: "idem-key-0004" }),
      () => svc.issueMeal(actor, ID, { window_id: ID2, subject_kind: "student", student_id: ID, idempotency_key: "idem-key-0004", price: 0 }),
      () => svc.enroll(actor, ID, { plan_id: ID2, subject_kind: "student", valid_from: "tomorrow" }),
      () => svc.orders(actor, { facility_id: ID, from: "2026-12-01", limit: "9999" }),
      () => svc.orders(actor, { from: "2026-12-01" }),
      () => svc.menu(actor, ID, { from: "yesterday" }),
      () => svc.advanceProduction(actor, ID, { to: "closed" }),
      () => svc.report(actor, "sales", { from: "yesterday" }),
      () => svc.report(actor, "sales", { from: "2026-12-01", group: "student" }),
      () => svc.saveRecipe(actor, { name: "Dal", lines: [{ ingredient_name: "Dal", qty_per_serving: 0, unit: "kg" }] }),
    ];
    for (const run of bad) await expect((async () => run())()).rejects.toMatchObject({ name: "ZodError" });
    expect(calls).toHaveLength(0);
  });
  it("maps good bodies to the database functions' arguments", async () => {
    const { svc, calls } = rec();
    await svc.checkoutOrder(actor, ID, { confirm_key: "confirm-key-1", payment_method: "upi_manual", payment_reference: "UTR12345678" });
    await svc.decideRefund(actor, ID, { approve: false, note: "Not valid" });
    await svc.closeShift(actor, ID, { counted_cash_paise: 12500, note: "Short by a coin" });
    await svc.menu(actor, ID, { from: "2026-12-24", window_id: ID2 });
    await svc.advanceProduction(actor, ID, { to: "ready", produced_servings: 80 });
    await svc.hostelMess(actor, ID2, { facility_id: ID, window_id: ID, on: "2026-12-24" });
    await svc.report(actor, "food_cost_margin", { from: "2026-12-01", to: "2026-12-31", facility_id: ID });
    await svc.saveVariant(actor, ID, { id: ID2, price_paise: 6000 });
    expect(calls.map((c) => c.fn)).toEqual(["caf_order_checkout_v1", "caf_refund_decide_v1", "caf_shift_close_v1", "caf_menu_v1", "caf_production_advance_v1", "caf_hostel_mess_v1", "caf_report_v1", "caf_variant_save_v1"]);
    expect(calls[0]!.args).toMatchObject({ p_order_id: ID, p: { confirm_key: "confirm-key-1", payment_method: "upi_manual", payment_reference: "UTR12345678" } });
    expect(calls[1]!.args).toMatchObject({ p_refund_id: ID, p_approve: false, p_note: "Not valid" });
    expect(calls[2]!.args).toMatchObject({ p_shift_id: ID, p_counted_cash_paise: 12500, p_note: "Short by a coin" });
    expect(calls[3]!.args).toMatchObject({ p_facility_id: ID, p_from: "2026-12-24", p_to: null, p_window_id: ID2 });
    expect(calls[4]!.args).toMatchObject({ p_production_id: ID, p_to: "ready", p_produced: 80 });
    expect(calls[5]!.args).toMatchObject({ p_facility_id: ID, p_hostel_id: ID2, p_window_id: ID, p_on: "2026-12-24" });
    expect(calls[6]!.args).toMatchObject({ p_report: "food_cost_margin", p_facility_id: ID, p_from: "2026-12-01", p_to: "2026-12-31", p_group: null });
  });
});

describe("a refused decision becomes HTTP 403, and database refusals pass through the shared error mapping", () => {
  it("turns the database's denied marker into 403 for every maker-checker and price action", async () => {
    const { svc } = rec({ denied: "self_approval" });
    for (const run of [
      () => svc.saveFacility(actor, { code: "M1", name: "Main Mess", kind: "mess" }), () => svc.saveVariant(actor, ID, { price_paise: 100 }),
      () => svc.createOrder(actor, ID, { customer_kind: "guest", guest_name: "Visiting Parent", lines: [line], idempotency_key: "idem-key-0001", discount_bps: 5000 }),
      () => svc.voidOrder(actor, ID, { reason: "Wrong order" }), () => svc.requestRefund(actor, ID, { reason: "Wrong order", idempotency_key: "idem-key-0002" }),
      () => svc.decideRefund(actor, ID, { approve: true }), () => svc.completeRefund(actor, ID, {}), () => svc.reviewShift(actor, ID, {}),
    ]) await expect((async () => run())()).rejects.toMatchObject({ status: 403 });
  });
  it("raises a database error as an RpcError the route layer maps", async () => {
    const db: Rpc = { rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "not allowed" } }) };
    await expect(createCafeteriaService(db).facilities(actor)).rejects.toMatchObject({ code: "42501" });
  });
  it("answers an unknown report kind with 404 and does not reach the database", async () => {
    const { svc, calls } = rec();
    await expect((async () => svc.report(actor, "payroll", { from: "2026-12-01" }))()).rejects.toBeInstanceOf(ApiError);
    await expect((async () => svc.report(actor, "payroll", { from: "2026-12-01" }))()).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe("no payment secret and no medical data has a way in", () => {
  it("the request schemas have no field for a card, CVV, UPI credential, provider token or dietary or medical record", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "cafeteria", "schemas.ts"), "utf8");
    expect(src).not.toMatch(/card_number|cvv|upi_pin|provider_token|access_token|secret|diagnos|medical|condition/i);
  });
  it("the service never reads another module's private tables", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "cafeteria", "service.ts"), "utf8");
    expect(src).not.toMatch(/\.from\(|med_|createAdminClient/);
  });
});

describe("every cafeteria route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const root = join(process.cwd(), "app", "api", "v1", "cafeteria");
  const files: string[] = [];
  (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(root);
  it("has the routes, each wrapped in tenantRoute with the cafeteria gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(55);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(CAFETERIA_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(65);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/cafeteria/route");
    expect((await GET(new Request("http://localhost/api/cron/cafeteria"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/cafeteria", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});

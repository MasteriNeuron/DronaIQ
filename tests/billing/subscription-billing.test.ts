import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { ZodError } from "zod";
import { as, createDb, denied } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { pgAuth, pgSeedDb, q } from "../demo/pgSeed";
import { pgSupabase } from "../payments/pgSupabase";
import { ApiError } from "@/lib/api/errors";
import { call, RpcError } from "@/lib/db/rpc";
import { runDemoSeed } from "@/lib/demo/runSeed";
import { createBillingService, createPlatformOrderChecker, createPlatformWebhook, SUBSCRIPTION_PURPOSE } from "@/lib/modules/billing/service";
import { failureRecorder } from "@/lib/modules/payments-refunds/dues";
import { createPlatformGatewayClient, resolvePlatformRazorpayCredentials, type GatewayClient } from "@/lib/modules/payments-refunds/gateway";
import { createPaymentsService, handleGatewayWebhook } from "@/lib/modules/payments-refunds/service";

const KEY_SECRET = "plat_key_secret_1", WEBHOOK_SECRET = "plat_whsec_2";
const TB = "00000000-0000-4000-8000-0000000000b9", UB = "10000000-0000-4000-8000-0000000000b9", UB_PARENT = "10000000-0000-4000-8000-0000000000b8";
const TC = "00000000-0000-4000-8000-0000000000ba", HQ = "10000000-0000-4000-8000-0000000000ba";
const BILLING = { legal_name: "Nalanda Education Society", address: "Plot 14, Gomti Nagar, Lucknow 226010", gstin: "09ABCDE1234F1Z5" };
let db: PGlite; let seeded: Awaited<ReturnType<typeof runDemoSeed>>; let clock = new Date("2026-12-07T06:00:00Z");
const gatewayCalls: Array<{ amountPaise: number; notes?: Record<string, string> }> = []; let seq = 0;
const gateway: GatewayClient = { async createOrder(i) { gatewayCalls.push({ amountPaise: i.amountPaise, notes: i.notes }); seq += 1; return { providerOrderId: `order_PLAT${seq}` }; } };
const ctxA = (key: string, role: string) => ({ tenantId: seeded.tenantId, userId: seeded.users.find((u) => u.key === key)!.id, role: role as never });
const ctxB = { tenantId: TB, userId: UB, role: "principal" as never };
const billing = () => createBillingService(pgliteRpc(db), { gateway, env: { RAZORPAY_KEY_ID: "rzp_live_platform", RAZORPAY_KEY_SECRET: KEY_SECRET }, now: () => clock });
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return String(e.status); throw e; } throw new Error("expected failure"); };
const sign = (raw: string, secret: string) => createHmac("sha256", secret).update(raw).digest("hex");
const webhook = (body: object, secret = WEBHOOK_SECRET) => {
  const raw = JSON.stringify(body);
  return handleGatewayWebhook(pgliteRpc(db), { provider: "razorpay", rawBody: raw, headers: { get: (n: string) => (n === "x-razorpay-signature" ? sign(raw, secret) : null) }, secrets: { razorpay: WEBHOOK_SECRET }, platformRazorpaySecret: WEBHOOK_SECRET, platform: createPlatformWebhook(pgliteRpc(db), () => clock), onFailed: failureRecorder(pgSupabase(db)) });
};
const captured = (order: string, pay: string, amount: number, id = `evt_c_${order}_${pay}`) => ({ id, event: "payment.captured", payload: { payment: { entity: { id: pay, order_id: order, amount, status: "captured" } } } });
const failedEv = (order: string, pay: string, id = `evt_f_${order}_${pay}`) => ({ id, event: "payment.failed", payload: { payment: { entity: { id: pay, order_id: order, error_code: "BAD_REQUEST_ERROR" } } } });
const refundEv = (pay: string, refund: string, amount: number, id = `evt_r_${refund}`) => ({ id, event: "refund.processed", payload: { refund: { entity: { id: refund, payment_id: pay, amount } } } });
const sig = (order: string, pay: string) => createHmac("sha256", KEY_SECRET).update(`${order}|${pay}`).digest("hex");
let n = 0;
const buy = async (c = ctxA("principal", "principal"), plan = "growth", interval: "monthly" | "annual" = "monthly") => billing().createOrder(c, { plan_key: plan, interval, idempotency_key: `idem-plat-${String(++n).padStart(6, "0")}`, billing: BILLING });
const orderRow = async (providerOrderId: string) => (await q<Record<string, unknown>>(db, `select * from public.platform_subscription_orders where provider_order_id=$1`, [providerOrderId]))[0]!;
const subOf = async (tenant: string) => (await q<Record<string, unknown>>(db, `select * from public.tenant_subscriptions where tenant_id=$1`, [tenant]))[0];
const plugins = async (tenant: string) => (await q<{ plugin_key: string; enabled: boolean }>(db, `select plugin_key, enabled from public.tenant_entitlements where tenant_id=$1 and config->>'granted_by'='dronaiq_subscription' order by plugin_key`, [tenant]));
const pay = async (prov: string, total: number, payId: string) => { expect((await webhook(captured(prov, payId, total))).body).toMatchObject({ ok: true, scope: SUBSCRIPTION_PURPOSE }); };

beforeAll(async () => {
  db = await createDb();
  seeded = await runDemoSeed({ db: pgSeedDb(db), auth: pgAuth(db), now: new Date() });
  await db.exec(`
    insert into auth.users (id) values ('${UB}'), ('${UB_PARENT}');
    insert into public.tenants (id, slug, board, name) values ('${TB}', 'school-b-bill', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TB}', '${UB}', 'principal', 'active'), ('${TB}', '${UB_PARENT}', 'parent', 'active');
    insert into public.tenants (id, slug, board, name) values ('${TC}', 'school-c-trial', 'CBSE', 'School C');
    insert into public.platform_admins (user_id, email) values ('${HQ}', 'hq-billing-test@example.invalid');
  `);
}, 300_000);

describe("the plan catalogue", () => {
  it("ships as a draft: nothing is sold, and supplier details are not invented", async () => {
    const cat = (await billing().plans()) as { plans: unknown[]; billing_ready: boolean };
    expect(cat.plans).toEqual([]);
    expect(cat.billing_ready).toBe(false);
    expect((await q(db, `select supplier_legal_name, supplier_address, supplier_gstin, gst_bps, recurring_enabled from public.platform_billing_config`))[0]).toEqual({ supplier_legal_name: null, supplier_address: null, supplier_gstin: null, gst_bps: 0, recurring_enabled: false });
    expect(await failCode(buy())).toBe("503");
    expect(gatewayCalls).toHaveLength(0);                         // refused before any call to Razorpay
  });

  it("lists active plans in whole paise once the business switches them on", async () => {
    await db.exec(`update public.platform_plans set is_active = true; update public.platform_billing_config set supplier_legal_name='DronaIQ Technologies (test)', supplier_address='Test supplier address, Lucknow', gst_bps = 1800`);
    const cat = (await billing().plans()) as { gst_bps: number; billing_ready: boolean; plans: Array<{ plan_key: string; prices: Array<{ interval: string; taxable_paise: number }> }> };
    expect(cat.billing_ready).toBe(true); expect(cat.gst_bps).toBe(1800);
    expect(cat.plans.map((p) => p.plan_key)).toEqual(["base_os", "growth", "operations", "enterprise"]);
    for (const p of cat.plans.filter((x) => x.plan_key !== "enterprise")) { expect(p.prices.map((x) => x.interval)).toEqual(["annual", "monthly"]); for (const x of p.prices) expect(Number.isInteger(x.taxable_paise)).toBe(true); }
    expect(cat.plans.find((p) => p.plan_key === "enterprise")!.prices).toEqual([]);
    expect(await q(db, `select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_class r on r.oid=c.confrelid where c.contype='f' and (t.relname like 'platform\\_%' or t.relname = 'tenant_subscriptions') and r.relname in ('student_invoices','fee_payments','fee_payment_allocations','students','journal_entries')`)).toHaveLength(0);
  });
});

describe("starting a payment", () => {
  it("works out the amount, GST included, on the server and tags the Razorpay order as a DronaIQ subscription", async () => {
    const r = await buy(ctxA("principal", "principal"), "base_os", "monthly");
    expect(r).toMatchObject({ amount_paise: 499900 + 89982, currency: "INR", key_id: "rzp_live_platform", breakdown: { taxable_paise: 499900, gst_paise: 89982, gst_bps: 1800 } });
    expect(gatewayCalls.at(-1)).toMatchObject({ amountPaise: 589882, notes: { purpose: "dronaiq_subscription", plan: "base_os", interval: "monthly" } });
    expect(JSON.stringify(r)).not.toContain(KEY_SECRET);
    expect(Object.keys(r).sort()).toEqual(["amount_paise", "breakdown", "currency", "internal_order_id", "key_id", "order_id"]);
    const row = await orderRow(String(r.order_id));
    expect(row).toMatchObject({ purpose: "dronaiq_subscription", status: "created", total_paise: 589882, amount_taxable_paise: 499900, gst_paise: 89982, provider: "razorpay" });
    expect((await subOf(seeded.tenantId))).toMatchObject({ status: "pending_payment" });
    expect(await plugins(seeded.tenantId)).toEqual([]);                      // nothing switched on by creating an order
  });

  it("refuses a client-chosen price, a bad plan, a bad GSTIN and anyone but the school's principal", async () => {
    const base = { plan_key: "growth", interval: "monthly", idempotency_key: "idem-bad-000001", billing: BILLING };
    for (const bad of [{ ...base, amount_paise: 100 }, { ...base, total_paise: 1 }, { ...base, tenant_id: TB }, { ...base, billing: { ...BILLING, gstin: "NOT-A-GSTIN" } }, { ...base, interval: "weekly" }, { ...base, billing: { legal_name: "X", address: "Y" } }]) await expect(billing().createOrder(ctxA("principal", "principal"), bad)).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(billing().createOrder(ctxA("principal", "principal"), { ...base, plan_key: "nope" }))).toBe("P0404");
    expect(await failCode(billing().createOrder(ctxA("principal", "principal"), { ...base, plan_key: "enterprise" }))).toBe("22023");
    for (const role of [["teacher", "teacher"], ["parent", "parent"]] as const) expect(await failCode(billing().createOrder(ctxA(role[0], role[1]), base)), role[0]).toBe("42501");
    expect(await failCode(billing().createOrder({ ...ctxB, userId: UB_PARENT, role: "parent" as never }, base))).toBe("42501");
  });

  it("replays the same request without a second Razorpay order, and refuses the key for a different plan", async () => {
    const c = ctxA("principal", "principal"), body = { plan_key: "operations", interval: "annual", idempotency_key: "idem-replay-00001", billing: BILLING };
    const before = gatewayCalls.length;
    const a = await billing().createOrder(c, body), b = await billing().createOrder(c, body);
    expect(b.order_id).toBe(a.order_id);
    expect(gatewayCalls.length).toBe(before + 1);
    expect(a.amount_paise).toBe(19999000 + Math.floor((19999000 * 1800 + 5000) / 10000));
    expect(await failCode(billing().createOrder(c, { ...body, plan_key: "growth" }))).toBe("409");
  });
});

describe("checkout return and the webhook", () => {
  it("verifies the return but never activates a plan", async () => {
    const r = await buy(); const ord = String(r.order_id);
    expect(await failCode(billing().verifyCheckout(ctxA("principal", "principal"), { razorpay_order_id: ord, razorpay_payment_id: "pay_PLAT00001", razorpay_signature: "f".repeat(64) }))).toBe("400");
    expect((await orderRow(ord)).status).toBe("created");
    expect(await failCode(billing().verifyCheckout(ctxB, { razorpay_order_id: ord, razorpay_payment_id: "pay_PLAT00001", razorpay_signature: sig(ord, "pay_PLAT00001") }))).toBe("P0404");
    const v = await billing().verifyCheckout(ctxA("principal", "principal"), { razorpay_order_id: ord, razorpay_payment_id: "pay_PLAT00001", razorpay_signature: sig(ord, "pay_PLAT00001") });
    expect(v).toMatchObject({ outcome: "pending_confirmation", status: "attempted" });
    expect(await plugins(seeded.tenantId)).toEqual([]);
    expect((await subOf(seeded.tenantId))!.status).toBe("pending_payment");
    expect(await billing().orderStatus(ctxA("principal", "principal"), r.internal_order_id)).toMatchObject({ outcome: "pending_confirmation" });
    expect(await failCode(billing().orderStatus(ctxB, r.internal_order_id))).toBe("P0404");
  });

  it("does not accept a school merchant signature for a platform-owned subscription order", async () => {
    const r = await buy();
    const raw = JSON.stringify(failedEv(String(r.order_id), "pay_SEPARATE1"));
    const send = (secret: string) => handleGatewayWebhook(pgliteRpc(db), {
      provider: "razorpay", rawBody: raw,
      headers: { get: (name: string) => name === "x-razorpay-signature" ? sign(raw, secret) : null },
      secrets: { razorpay: WEBHOOK_SECRET },
      platformRazorpaySecret: "different_platform_webhook_secret",
      platform: createPlatformWebhook(pgliteRpc(db), () => clock),
      platformOrderCheck: createPlatformOrderChecker(pgliteRpc(db)),
    });
    expect(await send(WEBHOOK_SECRET)).toMatchObject({ status: 401 });
    expect((await subOf(seeded.tenantId))?.status).toBe("pending_payment");
    expect(await send("different_platform_webhook_secret")).toMatchObject({ status: 200, body: { scope: "dronaiq_subscription", status: "failed" } });
    expect((await subOf(seeded.tenantId))?.status).toBe("pending_payment");
  });

  it("activates exactly once on a captured payment: subscription, entitlements, tenant status and a B2B invoice", async () => {
    const r = await buy(ctxA("principal", "principal"), "growth", "monthly"); const ord = String(r.order_id);
    const total = r.amount_paise;
    expect((await webhook(captured(ord, "pay_ACT000001", total), "wrong")).status).toBe(401);
    expect((await subOf(seeded.tenantId))!.status).toBe("pending_payment");
    const first = await webhook(captured(ord, "pay_ACT000001", total));
    expect(first).toMatchObject({ status: 200, body: { ok: true, scope: "dronaiq_subscription", status: "paid", activated: true, replayed: false } });
    const sub = (await subOf(seeded.tenantId))!;
    expect(sub).toMatchObject({ status: "active", billing_interval: "monthly", renewal_count: 0 });
    expect(new Date(sub.current_period_end as Date).toISOString()).toBe("2027-01-07T06:00:00.000Z");
    const ents = await plugins(seeded.tenantId);
    expect(ents.map((e) => e.plugin_key)).toEqual(["admission_crm", "attendance_adms", "cbse_disclosure", "dpdp_vault", "fee_recovery", "principal_pulse", "website_core"]);
    expect(ents.every((e) => e.enabled)).toBe(true);
    expect((await q<{ plan_tier: string; valid_until: Date }>(db, `select plan_tier, valid_until from public.tenant_entitlements where tenant_id=$1 and plugin_key='fee_recovery'`, [seeded.tenantId]))[0]).toMatchObject({ plan_tier: "pro" });
    const inv = await q<Record<string, unknown>>(db, `select * from public.platform_subscription_invoices where tenant_id=$1`, [seeded.tenantId]);
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ plan_name: "Growth", taxable_paise: 999900, gst_paise: 179982, total_paise: 1179882, customer_legal_name: BILLING.legal_name, customer_gstin: BILLING.gstin, payment_reference: "pay_ACT000001", status: "issued" });
    expect(String(inv[0]!.invoice_no)).toMatch(/^DQ\/26-27\/\d{6}$/);
    expect(inv[0]!.supplier_json).toMatchObject({ legal_name: "DronaIQ Technologies (test)", gstin: null });
    // redelivery, the same event or a new id for the same payment, changes nothing
    expect(await webhook(captured(ord, "pay_ACT000001", total))).toMatchObject({ body: { replayed: true, activated: false } });
    expect(await webhook(captured(ord, "pay_ACT000001", total, "evt_other_id"))).toMatchObject({ body: { replayed: true } });
    expect((await q(db, `select 1 from public.platform_subscription_invoices where tenant_id=$1`, [seeded.tenantId]))).toHaveLength(1);
    expect((await subOf(seeded.tenantId))!.renewal_count).toBe(0);
    expect(await billing().verifyCheckout(ctxA("principal", "principal"), { razorpay_order_id: ord, razorpay_payment_id: "pay_ACT000001", razorpay_signature: sig(ord, "pay_ACT000001") })).toMatchObject({ outcome: "confirmed" });
    expect((await q<{ status: string }>(db, `select status from public.tenants where id=$1`, [seeded.tenantId]))[0]!.status).toBe("active");
    expect((await q(db, `select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='billing.subscription_activated'`, [seeded.tenantId]))).toHaveLength(1);
  });

  it("renews by extending the paid period, and a plan change starts a fresh one", async () => {
    const r = await buy(ctxA("principal", "principal"), "growth", "monthly");
    await pay(String(r.order_id), r.amount_paise, "pay_REN000001");
    const sub = (await subOf(seeded.tenantId))!;
    expect(new Date(sub.current_period_end as Date).toISOString()).toBe("2027-02-07T06:00:00.000Z");   // 7 Jan + 1 month: the unused month is not lost
    expect(sub.renewal_count).toBe(1);
    const down = await buy(ctxA("principal", "principal"), "base_os", "monthly");
    await pay(String(down.order_id), down.amount_paise, "pay_DWN000001");
    const after = (await subOf(seeded.tenantId))!;
    expect(new Date(after.current_period_end as Date).toISOString()).toBe("2027-01-07T06:00:00.000Z");  // no proration: it starts now
    const ents = await plugins(seeded.tenantId);
    expect(ents.filter((e) => e.enabled).map((e) => e.plugin_key)).toEqual(["cbse_disclosure", "dpdp_vault", "website_core"]);
    expect(ents.filter((e) => !e.enabled).map((e) => e.plugin_key).sort()).toEqual(["admission_crm", "attendance_adms", "fee_recovery", "principal_pulse"]);
  });

  it("rejects a captured amount that differs from the order, and never moves a paid order back", async () => {
    const r = await buy(); const ord = String(r.order_id);
    expect(await webhook(captured(ord, "pay_MIS000001", r.amount_paise - 100))).toMatchObject({ body: { status: "failed", activated: false } });
    expect((await orderRow(ord))).toMatchObject({ status: "failed", failure_reason: "amount_mismatch" });
    const ok = await buy(); await pay(String(ok.order_id), ok.amount_paise, "pay_OKK000001");
    expect(await webhook(failedEv(String(ok.order_id), "pay_OKK000001"))).toMatchObject({ body: { scope: "dronaiq_subscription", recorded: false, status: "paid" } });
    expect((await orderRow(String(ok.order_id))).status).toBe("paid");
  });

  it("records payment.failed once, and a retry on the same order can still succeed", async () => {
    const r = await buy(); const ord = String(r.order_id);
    expect(await webhook(failedEv(ord, "pay_F00000001"))).toMatchObject({ body: { recorded: true, status: "failed" } });
    expect(await webhook(failedEv(ord, "pay_F00000001"))).toMatchObject({ body: { recorded: false } });
    expect((await orderRow(ord))).toMatchObject({ status: "failed", failure_reason: "BAD_REQUEST_ERROR" });
    await pay(ord, r.amount_paise, "pay_F00000002");
    expect((await orderRow(ord)).status).toBe("paid");
  });
});

describe("cancellation, lifecycle and refunds", () => {
  it("keeps paid access to the end of the period, deletes nothing, then ends it by date", async () => {
    clock = new Date("2027-03-01T06:00:00Z");
    const r = await buy(ctxB, "base_os", "monthly");
    await pay(String(r.order_id), r.amount_paise, "pay_B0000001");
    expect(await failCode(billing().cancel({ ...ctxB, userId: UB_PARENT, role: "parent" as never }, {}))).toBe("42501");
    const c = (await billing().cancel(ctxB, { reason: "Switching to another system" })) as Record<string, unknown>;
    expect(c).toMatchObject({ status: "active", cancel_at_period_end: true, cancel_reason: "Switching to another system" });
    expect((await plugins(TB)).every((e) => e.enabled)).toBe(true);
    expect((await q(db, `select 1 from public.tenants where id=$1`, [TB]))).toHaveLength(1);
    clock = new Date("2027-04-02T06:00:00Z");
    expect(await billing().lifecycle()).toMatchObject({ cancelled: 1 });
    expect((await subOf(TB))!.status).toBe("cancelled");
    expect((await plugins(TB)).every((e) => !e.enabled)).toBe(true);
    expect(await billing().lifecycle()).toMatchObject({ cancelled: 0, past_due: 0, suspended: 0, expired: 0 });
  });

  it("moves an unpaid renewal through past due, suspended and expired by date, and is repeatable", async () => {
    clock = new Date("2027-05-01T06:00:00Z");
    const r = await buy(ctxB, "growth", "monthly"); await pay(String(r.order_id), r.amount_paise, "pay_B0000002");
    clock = new Date("2027-06-01T06:00:00Z");                                // period ended 1 June 06:00
    expect(await billing().lifecycle()).toMatchObject({ past_due: 1 });
    expect((await subOf(TB))).toMatchObject({ status: "past_due" });
    expect((await plugins(TB)).every((e) => e.enabled)).toBe(true);            // still inside the grace window
    expect(await billing().lifecycle()).toMatchObject({ past_due: 0 });
    clock = new Date("2027-06-09T06:00:00Z");
    expect(await billing().lifecycle()).toMatchObject({ suspended: 1 });
    expect((await subOf(TB))!.status).toBe("suspended");
    expect((await plugins(TB)).every((e) => !e.enabled)).toBe(true);
    clock = new Date("2027-08-20T06:00:00Z");
    expect(await billing().lifecycle()).toMatchObject({ expired: 1 });
    expect((await subOf(TB))!.status).toBe("expired");
    const again = await buy(ctxB, "base_os", "monthly"); await pay(String(again.order_id), again.amount_paise, "pay_B0000003");
    expect((await subOf(TB))).toMatchObject({ status: "active" });             // paying again brings an expired school back
  });

  it("records partial and full refunds as credit notes, once, and ends access on a full refund", async () => {
    clock = new Date("2027-09-01T06:00:00Z");
    const r = await buy(ctxB, "growth", "annual"); const ord = String(r.order_id);
    await pay(ord, r.amount_paise, "pay_REF000001");
    const half = Math.floor(r.amount_paise / 4);
    expect(await webhook(refundEv("pay_REF000001", "rfnd_1", half))).toMatchObject({ body: { scope: "dronaiq_subscription", status: "partially_refunded", replayed: false } });
    expect(await webhook(refundEv("pay_REF000001", "rfnd_1", half))).toMatchObject({ body: { replayed: true } });
    expect((await orderRow(ord))).toMatchObject({ status: "partially_refunded", refunded_paise: half });
    const inv = (await q<Record<string, unknown>>(db, `select * from public.platform_subscription_invoices where order_id=$1`, [(await orderRow(ord)).id]))[0]!;
    expect(inv).toMatchObject({ status: "credited", credit_note_paise: half, credit_note_ref: "rfnd_1" });
    expect(String(inv.credit_note_no)).toMatch(/^DQ\/CN\/\d{2}-\d{2}\/\d{6}$/);
    expect((await subOf(TB))!.status).toBe("active");
    expect((await webhook(refundEv("pay_REF000001", "rfnd_2", r.amount_paise))).status).toBe(500);          // more than was paid: refused, will be retried and flagged
    expect(await webhook(refundEv("pay_REF000001", "rfnd_3", r.amount_paise - half))).toMatchObject({ body: { status: "refunded" } });
    expect((await subOf(TB))).toMatchObject({ status: "cancelled", cancel_reason: "refunded" });
    expect((await plugins(TB)).every((e) => !e.enabled)).toBe(true);
    expect(await webhook(refundEv("pay_UNKNOWN", "rfnd_9", 100))).toMatchObject({ status: 200 });         // not ours: handed to the school handler, which ignores the unknown payment
  });
});

describe("isolation between schools, and from school fees", () => {
  it("shows each school only its own subscription, orders and invoices", async () => {
    const a = (await billing().subscription(ctxA("principal", "principal"))) as { subscription: { tenant_id: string }; orders: Array<{ tenant_id: string }>; invoices: Array<{ tenant_id: string }> };
    const b = (await billing().subscription(ctxB)) as { subscription: { tenant_id: string }; orders: Array<{ tenant_id: string }>; invoices: Array<{ tenant_id: string }> };
    expect(a.subscription.tenant_id).toBe(seeded.tenantId); expect(b.subscription.tenant_id).toBe(TB);
    expect([...a.orders, ...a.invoices].every((x) => x.tenant_id === seeded.tenantId)).toBe(true);
    expect([...b.orders, ...b.invoices].every((x) => x.tenant_id === TB)).toBe(true);
    expect(JSON.stringify(a)).not.toContain("billing_json");
    expect(await failCode(billing().subscription(ctxA("teacher", "teacher")))).toBe("42501");
    const aOrder = (await q<{ id: string }>(db, `select id from public.platform_subscription_orders where tenant_id=$1 limit 1`, [seeded.tenantId]))[0]!.id;
    expect(await failCode(billing().orderStatus(ctxB, aOrder))).toBe("P0404");
  });

  it("is read-only to signed-in clients, hides supplier details and webhook bookkeeping, and shows only active plans", async () => {
    const asUser = <T>(id: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId: id }, fn);
    for (const t of ["platform_billing_config", "platform_plans", "platform_plan_prices", "tenant_subscriptions", "platform_subscription_orders", "platform_subscription_invoices", "platform_webhook_events", "platform_billing_audit"]) {
      expect(await q(db, `select relrowsecurity r, relforcerowsecurity f from pg_class where oid='public.${t}'::regclass`), t).toEqual([{ r: true, f: true }]);
      for (const stmt of [`delete from public.${t}`, `update public.${t} set id = id`]) expect(await denied(asUser(UB, () => db.query(stmt))), `${t} ${stmt}`).toBe("42501");
    }
    expect(await q(db, `select policyname from pg_policies where schemaname='public' and tablename in ('platform_billing_config','platform_plans','platform_plan_prices','tenant_subscriptions','platform_subscription_orders','platform_subscription_invoices','platform_webhook_events') and cmd <> 'SELECT'`)).toEqual([]);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_billing_config`))).rows).toHaveLength(0);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_webhook_events`))).rows).toHaveLength(0);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_subscription_orders where tenant_id <> $1`, [TB]))).rows).toHaveLength(0);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_subscription_orders where tenant_id = $1`, [TB]))).rows.length).toBeGreaterThan(0);
    expect((await asUser(UB_PARENT, () => db.query(`select 1 from public.platform_subscription_orders`))).rows).toHaveLength(0);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_plans`))).rows.length).toBe(4);
    await db.exec(`update public.platform_plans set is_active=false where plan_key='enterprise'`);
    expect((await asUser(UB, () => db.query(`select 1 from public.platform_plans`))).rows.length).toBe(3);
    await db.exec(`update public.platform_plans set is_active=true`);
  });

  it("exposes every billing function to service_role only, with a pinned search_path", async () => {
    const fns = await q<{ proname: string; proconfig: string[] | null; anon: boolean; auth: boolean; svc: boolean }>(db, `select p.proname, p.proconfig, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') svc
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname like 'billing\\_%'`);
    expect(fns.length).toBe(19);
    for (const f of fns) { expect(f, f.proname).toMatchObject({ anon: false, auth: false, svc: true }); expect((f.proconfig ?? []).some((c) => /search_path=/.test(c)), f.proname).toBe(true); }
  });

  it("never lets a subscription payment touch student fees, and never lets a fee payment touch a subscription", async () => {
    const counts = async () => (await q<Record<string, number>>(db, `select (select count(*)::int from public.student_invoices) inv, (select coalesce(sum(paid_paise),0)::int from public.student_invoices) paid, (select count(*)::int from public.fee_payments) pay, (select count(*)::int from public.fee_payment_allocations) alloc, (select count(*)::int from public.payment_gateway_orders) orders, (select count(*)::int from public.journal_entries) je, (select count(*)::int from public.domain_events where event_type='payment.captured') captured_events`))[0]!;
    const before = await counts();
    const r = await buy(ctxA("principal", "principal"), "operations", "monthly");
    await pay(String(r.order_id), r.amount_paise, "pay_ISO000001");
    await webhook(failedEv(String((await buy()).order_id), "pay_ISO000002"));
    expect(await counts()).toEqual(before);
    // a school fee order is still handled by the fee ledger, and is not claimed by billing
    const kids = await q<{ id: string }>(db, `select id from public.students where tenant_id=$1 and full_name='Aarav Sharma'`, [seeded.tenantId]);
    const feeOrder = (await createPaymentsService(pgliteRpc(db), { gateway: { async createOrder() { return { providerOrderId: "order_SCHOOLFEE1" }; } } }).createOrder({ tenantId: seeded.tenantId, userId: seeded.users.find((u) => u.key === "principal")!.id, role: "principal" as never }, { student_id: kids[0]!.id, amount_paise: 500_000, provider: "razorpay", idempotency_key: "school-fee-iso-0001" })) as Record<string, unknown>;
    expect((await q(db, `select public.billing_owns_order('order_SCHOOLFEE1', null) o`))[0]).toEqual({ o: false });
    const subBefore = await subOf(seeded.tenantId);
    expect(await webhook(captured(String(feeOrder.provider_order_id), "pay_SCHOOL0001", 500_000))).toMatchObject({ body: { ok: true, status: "captured" } });
    expect((await counts()).pay).toBe(before.pay! + 1);
    expect(await subOf(seeded.tenantId)).toEqual(subBefore);
    expect((await q(db, `select 1 from public.platform_subscription_orders where provider_payment_id='pay_SCHOOL0001'`))).toHaveLength(0);
  });
});

describe("platform HQ numbers", () => {
  it("come from the records: paying schools, revenue net of refunds, failures, plan mix", async () => {
    clock = new Date("2027-09-02T06:00:00Z");
    const o = (await billing().hqOverview()) as { paying_schools: number; revenue_paise: number; refunded_paise: number; by_status: Record<string, number>; plan_distribution: Array<{ plan_key: string; schools: number }>; failed_payments_30d: number; upcoming_renewals: unknown[] };
    const paid = (await q<{ s: number; r: number }>(db, `select coalesce(sum(total_paise - refunded_paise),0)::bigint s, coalesce(sum(refunded_paise),0)::bigint r from public.platform_subscription_orders where status in ('paid','partially_refunded','refunded')`))[0]!;
    expect(o.revenue_paise).toBe(Number(paid.s)); expect(o.refunded_paise).toBe(Number(paid.r));
    expect(o.paying_schools).toBe(1);                                          // School A is paying; School B was fully refunded
    expect(o.by_status).toMatchObject({ active: 1, cancelled: 1 });
    expect(o.plan_distribution).toEqual([{ plan_key: "operations", name: "Operations", schools: 1 }]);
    expect(o.failed_payments_30d).toBeGreaterThanOrEqual(0);
    expect((await createBillingService(pgliteRpc(db), { now: () => clock }).hqOverview()) as unknown).toEqual(o);
  });
});

describe("HQ billing controls and trials", () => {
  it("validates and audits supplier configuration and plan prices, and rejects non-admin RPC callers", async () => {
    const rpc = pgliteRpc(db);
    const payload = { supplier_legal_name: "DronaIQ Billing LLP", supplier_address: "Office 4, Lucknow", supplier_gstin: null, gst_bps: 5000 };
    expect(await failCode(call(rpc, "billing_hq_config_set", { p_actor: UB, p_data: payload }))).toBe("42501");
    const config = await call<Record<string, unknown>>(rpc, "billing_hq_config_set", { p_actor: HQ, p_data: payload });
    expect(config).toMatchObject({ supplier_legal_name: payload.supplier_legal_name, supplier_address: payload.supplier_address, gst_bps: 5000 });
    expect(await failCode(call(rpc, "billing_hq_config_set", { p_actor: HQ, p_data: { ...payload, gst_bps: 5001 } }))).toBe("22023");
    expect(await failCode(call(rpc, "billing_hq_config_set", { p_actor: HQ, p_data: { ...payload, supplier_gstin: "INVALID" } }))).toBe("22023");
    expect(await q(db, `select action, actor_user_id from public.platform_billing_audit where resource_type='platform_billing_config'`)).toEqual([{ action: "billing.config.updated", actor_user_id: HQ }]);

    await call(rpc, "billing_hq_plan_set", { p_actor: HQ, p_plan_key: "enterprise", p_data: { is_active: true, monthly_price_paise: 123456 } });
    expect(await q(db, `select billing_interval, amount_paise from public.platform_plan_prices x join public.platform_plans p on p.id=x.plan_id where p.plan_key='enterprise'`)).toEqual([{ billing_interval: "monthly", amount_paise: 123456 }]);
    expect(await failCode(call(rpc, "billing_hq_plan_set", { p_actor: HQ, p_plan_key: "enterprise", p_data: { annual_price_paise: 1.5 } }))).toBe("22023");
    await call(rpc, "billing_hq_plan_set", { p_actor: HQ, p_plan_key: "enterprise", p_data: { monthly_price_paise: null } });
    expect(await q(db, `select 1 from public.platform_plan_prices x join public.platform_plans p on p.id=x.plan_id where p.plan_key='enterprise'`)).toHaveLength(0);
    expect((await q(db, `select count(*)::int n from public.platform_billing_audit where resource_type='platform_plan'`))[0]).toEqual({ n: 2 });
  });

  it("creates one deterministic trial, grants its plan entitlements, and advances through lifecycle expiry", async () => {
    const rpc = pgliteRpc(db);
    const start = new Date("2027-10-01T06:00:00.000Z");
    const trial = await call<Record<string, unknown>>(rpc, "billing_create_trial", { p_actor: HQ, p_tenant_id: TC, p_plan_key: "base_os", p_now: start.toISOString() });
    expect(trial).toMatchObject({ tenant_id: TC, status: "trial", plan_key: "base_os" });
    expect(new Date(String(trial.trial_ends_at)).toISOString()).toBe("2027-10-15T06:00:00.000Z");
    expect(await failCode(call(rpc, "billing_create_trial", { p_actor: HQ, p_tenant_id: TC, p_plan_key: "growth", p_now: start.toISOString() }))).toBe("P0409");
    expect((await plugins(TC)).filter((e) => e.enabled).map((e) => e.plugin_key)).toEqual(["cbse_disclosure", "dpdp_vault", "website_core"]);
    expect(await call(rpc, "billing_lifecycle_run", { p_now: "2027-10-15T06:00:01.000Z" })).toMatchObject({ trial_lapsed: 1 });
    expect((await subOf(TC))?.status).toBe("grace_period");
    expect(await call(rpc, "billing_lifecycle_run", { p_now: "2027-10-22T06:00:01.000Z" })).toMatchObject({ suspended: 1 });
    await db.exec(`update public.platform_billing_config set expiry_days_after_suspend=0`);
    expect(await call(rpc, "billing_lifecycle_run", { p_now: "2027-10-22T06:00:02.000Z" })).toMatchObject({ expired: 2 });
    expect((await subOf(TC))?.status).toBe("expired");
  });

  it("returns only an invoice for the owning tenant and keeps platform invoices separate from school fee receipts", async () => {
    const invoice = (await q<{ id: string }>(db, `select id from public.platform_subscription_invoices where tenant_id=$1 limit 1`, [seeded.tenantId]))[0]!;
    const rpc = pgliteRpc(db);
    expect(await call<Record<string, unknown>>(rpc, "billing_invoice_get", { p_tenant_id: seeded.tenantId, p_actor: ctxA("principal", "principal").userId, p_invoice_id: invoice.id })).toHaveProperty("invoice_no");
    expect(await failCode(call(rpc, "billing_invoice_get", { p_tenant_id: TB, p_actor: UB, p_invoice_id: invoice.id }))).toBe("P0404");
    expect(await q(db, `select 1 from public.student_invoices where id=$1`, [invoice.id])).toHaveLength(0);
  });
});

describe("secrets and wiring", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
  it("never sends the key secret or webhook secret to a client, and keeps them out of components and tables", () => {
    for (const f of [...walk(join(process.cwd(), "components")), ...walk(join(process.cwd(), "app"))].filter((p) => /[\\/]components[\\/]|\.tsx$/.test(p))) expect(readFileSync(f, "utf8"), f).not.toMatch(/RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET/);
    const service = readFileSync(join(process.cwd(), "lib/modules/billing/service.ts"), "utf8");
    expect(service).not.toMatch(/key_secret\s*:/i); expect(service).toMatch(/key_id: keyId/);
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261129000039_platform_subscription_billing.sql"), "utf8").replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/secret/i);
    expect(sql).not.toMatch(/student_invoices|fee_payments|fee_payment_allocations/);
  });
  it("routes platform events before the school fee handler, and the daily cron runs the lifecycle", () => {
    const hook = readFileSync(join(process.cwd(), "app/api/v1/payments/webhooks/[provider]/route.ts"), "utf8");
    expect(hook).toMatch(/platform: createPlatformWebhook\(admin\)/);
    const svc = readFileSync(join(process.cwd(), "lib/modules/payments-refunds/service.ts"), "utf8");
    expect(svc.indexOf("req.platform")).toBeGreaterThan(0); expect(svc.indexOf("req.platform")).toBeLessThan(svc.indexOf('"record_gateway_capture"'));
    expect(readFileSync(join(process.cwd(), "app/api/cron/daily/route.ts"), "utf8")).toMatch(/billing_lifecycle_run/);
    expect(readFileSync(join(process.cwd(), "lib/modules/billing/service.ts"), "utf8")).not.toMatch(/subscriptions\.create|subscription_id|mandate/i);   // one-time orders only; no silent AutoPay
  });
  it("uses dedicated platform Razorpay credentials first and keeps billing pages and invoices mounted behind server guards", async () => {
    expect(resolvePlatformRazorpayCredentials({
      PLATFORM_RAZORPAY_KEY_ID: "platform-id", PLATFORM_RAZORPAY_KEY_SECRET: "platform-secret", PLATFORM_RAZORPAY_WEBHOOK_SECRET: "platform-hook",
      RAZORPAY_KEY_ID: "school-id", RAZORPAY_KEY_SECRET: "school-secret", RAZORPAY_WEBHOOK_SECRET: "school-hook",
    })).toEqual({ keyId: "platform-id", keySecret: "platform-secret", webhookSecret: "platform-hook" });
    expect(resolvePlatformRazorpayCredentials({ RAZORPAY_KEY_ID: "shared-id", RAZORPAY_KEY_SECRET: "shared-secret", RAZORPAY_WEBHOOK_SECRET: "shared-hook" }))
      .toEqual({ keyId: "shared-id", keySecret: "shared-secret", webhookSecret: "shared-hook" });
    expect(resolvePlatformRazorpayCredentials({ PLATFORM_RAZORPAY_KEY_ID: "only-platform-id", RAZORPAY_KEY_ID: "school-id", RAZORPAY_KEY_SECRET: "school-secret" }))
      .toMatchObject({ keyId: "only-platform-id", keySecret: undefined });
    const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    expect(source("app/portal/principal/billing/page.tsx")).toMatch(/billing:read/);
    expect(source("app/hq/billing/page.tsx")).toMatch(/requireHqPermission\("hq:billing\.read"\)/);
    expect(source("app/(marketing)/pricing/page.tsx")).toMatch(/billing_ready/);
    expect(source("app/portal/principal/billing/invoices/[id]/page.tsx")).toMatch(/billing_invoice_get/);
    expect(source("app/api/v1/hq/billing/config/route.ts")).toMatch(/requireHqPermissionApi\("hq:billing\./);
    expect(source("app/api/v1/hq/billing/plans/[planKey]/route.ts")).toMatch(/billing_hq_plan_set/);
    expect(source("app/api/v1/hq/billing/trials/route.ts")).toMatch(/billing_create_trial/);
    expect(source("app/portal/principal/billing/invoices/[id]/page.tsx")).toMatch(/isPlatformAdminUser/);
    const schoolUi = source("components/billing-ui/SchoolBillingWorkspace.tsx");
    for (const endpoint of ["/api/v1/billing/subscription", "/api/v1/billing/plans", "/api/v1/billing/checkout/order", "/api/v1/billing/checkout/verify", "/api/v1/billing/orders/", "/api/v1/billing/subscription/cancel"]) {
      expect(schoolUi).toContain(endpoint);
    }
    expect(schoolUi).toMatch(/Awaiting confirmation/);
    const hqUi = source("components/billing-ui/PlatformHqBillingDashboard.tsx");
    for (const endpoint of ["/api/v1/hq/billing/overview", "/api/v1/hq/billing/config", "/api/v1/hq/billing/plans", "/api/v1/hq/billing/trials"]) {
      expect(hqUi).toContain(endpoint);
    }

    let seen: RequestInit | null = null;
    const fake = (async (_url: string, init: RequestInit) => { seen = init; return new Response(JSON.stringify({ id: "order_platform" }), { status: 200 }); }) as unknown as typeof fetch;
    await createPlatformGatewayClient({
      PLATFORM_RAZORPAY_KEY_ID: "platform-id", PLATFORM_RAZORPAY_KEY_SECRET: "platform-secret",
      RAZORPAY_KEY_ID: "school-id", RAZORPAY_KEY_SECRET: "school-secret",
    }, fake).createOrder({ provider: "razorpay", amountPaise: 100, receipt: "platform-order" });
    expect((seen!.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("platform-id:platform-secret").toString("base64")}`);
  });
});

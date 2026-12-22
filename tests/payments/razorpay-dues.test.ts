import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { ZodError } from "zod";
import { createDb } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { pgAuth, pgSeedDb, q } from "../demo/pgSeed";
import { pgSupabase } from "./pgSupabase";
import { ApiError } from "@/lib/api/errors";
import { runDemoSeed } from "@/lib/demo/runSeed";
import { createDuesService, failureRecorder, planPayment, toDueItem, type InvoiceRow } from "@/lib/modules/payments-refunds/dues";
import { parseRazorpayEvent, verifyRazorpayCheckoutSignature, type GatewayClient } from "@/lib/modules/payments-refunds/gateway";
import { createPaymentsService, handleGatewayWebhook } from "@/lib/modules/payments-refunds/service";
import { buildCsp } from "@/lib/security/csp";
import { printHref } from "@/lib/print/documents";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const KEY_SECRET = "test_key_secret_123", WEBHOOK_SECRET = "whsec_test_456";
const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");
const inv = (o: Partial<InvoiceRow> & { id: string }): InvoiceRow => ({ invoice_no: o.id, period_label: "Term", due_date: "2026-10-10", gross_paise: 1_000_000, sibling_discount_paise: 0, late_fee_paise: 0, paid_paise: 0, balance_paise: 1_000_000, status: "open", created_at: "2026-04-01T00:00:00Z", ...o });

describe("planning a payment from the invoices (pure)", () => {
  const list = [inv({ id: "b", due_date: "2026-10-10", balance_paise: 1_300_000 }), inv({ id: "a", due_date: "2026-04-10", balance_paise: 500_000, status: "partial" }), inv({ id: "p", due_date: "2026-03-10", balance_paise: 0, status: "paid" }), inv({ id: "v", status: "void", balance_paise: 900_000 })];
  it("takes everything outstanding, oldest first, and ignores paid and void invoices", () => {
    expect(planPayment(list)).toEqual({ amount_paise: 1_800_000, invoice_ids: ["a", "b"] });
  });
  it("paying a later fee includes every older balance, because the ledger clears oldest first", () => {
    expect(planPayment(list, "a")).toEqual({ amount_paise: 500_000, invoice_ids: ["a"] });
    expect(planPayment(list, "b")).toEqual({ amount_paise: 1_800_000, invoice_ids: ["a", "b"] });
  });
  it("refuses a fee that has nothing to pay or does not exist", () => {
    for (const id of ["p", "v", "missing"]) expect(() => planPayment(list, id)).toThrow(ApiError);
    expect(planPayment([])).toEqual({ amount_paise: 0, invoice_ids: [] });
  });
  it("marks a due as overdue only while it is unpaid and past its date", () => {
    expect(toDueItem(inv({ id: "x", due_date: "2026-12-01" }), "2026-12-07").overdue).toBe(true);
    expect(toDueItem(inv({ id: "x", due_date: "2026-12-07" }), "2026-12-07").overdue).toBe(false);
    expect(toDueItem(inv({ id: "x", due_date: "2026-01-01", status: "paid", balance_paise: 0 }), "2026-12-07").overdue).toBe(false);
  });
});

describe("Razorpay signatures and events (pure)", () => {
  it("verifies the checkout return with the key secret over order_id|payment_id", () => {
    const sig = createHmac("sha256", KEY_SECRET).update("order_A|pay_B").digest("hex");
    expect(verifyRazorpayCheckoutSignature("order_A", "pay_B", sig, KEY_SECRET)).toBe(true);
    expect(verifyRazorpayCheckoutSignature("order_A", "pay_B", sig.toUpperCase(), KEY_SECRET)).toBe(true);
    for (const bad of [[ "order_A", "pay_X", sig, KEY_SECRET], ["order_X", "pay_B", sig, KEY_SECRET], ["order_A", "pay_B", sig, "other"], ["order_A", "pay_B", "", KEY_SECRET], ["order_A", "pay_B", sig, undefined], ["order_A", "pay_B", sig.slice(1), KEY_SECRET]] as const) expect(verifyRazorpayCheckoutSignature(bad[0], bad[1], bad[2], bad[3])).toBe(false);
  });
  it("reads payment.failed and ignores a malformed one", () => {
    const ev = (e: unknown) => parseRazorpayEvent({ event: "payment.failed", payload: { payment: { entity: e } } }, "evt_1");
    expect(ev({ id: "pay_1", order_id: "order_1", error_code: "BAD_REQUEST_ERROR" })).toEqual({ kind: "failed", providerOrderId: "order_1", providerPaymentId: "pay_1", reason: "BAD_REQUEST_ERROR", eventId: "evt_1" });
    expect(ev({ id: "pay_1", order_id: "order_1", error_code: "has spaces and <script>" })).toMatchObject({ kind: "failed", reason: null });
    expect(parseRazorpayEvent({ event: "payment.failed", payload: {} })).toMatchObject({ kind: "ignored" });
  });
  it("lets Razorpay Checkout in, and nothing else, in the content security policy", () => {
    const csp = buildCsp("abc");
    expect(csp).toMatch(/frame-src https:\/\/api\.razorpay\.com https:\/\/checkout\.razorpay\.com https:\/\/www\.google\.com\/maps(;|$)/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/api\.razorpay\.com/);
    expect(csp).toMatch(/frame-ancestors 'none'/);
  });
});

describe("itemized dues and the payment flow on a real schema", () => {
  let db: PGlite; let seeded: Awaited<ReturnType<typeof runDemoSeed>>;
  let orderSeq = 0;
  const gateway: GatewayClient = { async createOrder() { orderSeq += 1; return { providerOrderId: `order_TEST${orderSeq}` }; } };
  const svc = () => { const client = pgSupabase(db); const payments = createPaymentsService(pgliteRpc(db), { gateway }); return { client, payments, dues: createDuesService(client, { payments, env: { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: KEY_SECRET }, now: () => new Date() }) }; };
  const ctx = (userKey: string, role: string) => ({ tenantId: seeded.tenantId, userId: seeded.users.find((u) => u.key === userKey)!.id, role: role as never });
  const kid = async (name: string) => String((await q<{ id: string }>(db, `select id from public.students where tenant_id=$1 and full_name=$2`, [seeded.tenantId, name]))[0]!.id);
  const failStatus = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return e.status; throw e; } throw new Error("expected failure"); };
  const webhook = async (body: object, opts: { secret?: string; failures?: boolean } = {}) => {
    const raw = JSON.stringify(body);
    return handleGatewayWebhook(pgliteRpc(db), { provider: "razorpay", rawBody: raw, headers: { get: (n: string) => (n === "x-razorpay-signature" ? sign(raw, opts.secret ?? WEBHOOK_SECRET) : null) }, secrets: { razorpay: WEBHOOK_SECRET }, onFailed: opts.failures === false ? undefined : failureRecorder(pgSupabase(db)) });
  };
  const captured = (orderId: string, paymentId: string, amount: number) => ({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId, amount, status: "captured" } } } });
  const failed = (orderId: string, paymentId: string) => ({ event: "payment.failed", payload: { payment: { entity: { id: paymentId, order_id: orderId, error_code: "BAD_REQUEST_ERROR" } } } });

  beforeAll(async () => {
    db = await createDb();
    seeded = await runDemoSeed({ db: pgSeedDb(db), auth: pgAuth(db), now: new Date() });
  }, 300_000);

  it("shows a parent each child's itemized invoices, with money in whole paise, and nobody else's", async () => {
    const { dues } = svc();
    const r = (await dues.listDues(ctx("parent", "parent"), await kid("Aarav Sharma"))) as { items: Array<{ invoice_no: string; gross_paise: number; balance_paise: number; status: string; overdue: boolean }>; totals: { outstanding_paise: number }; student: { full_name: string } };
    expect(r.student.full_name).toBe("Aarav Sharma");
    expect(r.items).toHaveLength(2);
    expect(r.items.every((i) => Number.isInteger(i.gross_paise) && Number.isInteger(i.balance_paise))).toBe(true);
    expect(r.totals.outstanding_paise).toBe(r.items.filter((i) => i.status !== "paid").reduce((s, i) => s + i.balance_paise, 0));
    expect((await dues.listDues(ctx("parent", "parent"), await kid("Diya Sharma")) as { student: { full_name: string } }).student.full_name).toBe("Diya Sharma");
    expect(await failStatus(dues.listDues(ctx("parent", "parent"), await kid("Kabir Singh")))).toBe(404);          // not their child
    expect(await failStatus(dues.listDues({ ...ctx("parent", "parent"), tenantId: "00000000-0000-4000-8000-0000000000ff" }, await kid("Aarav Sharma")))).toBe(404);   // another school
    expect(await failStatus(dues.listDues(ctx("teacher", "teacher"), await kid("Aarav Sharma")))).toBe(404);
    expect((await dues.listDues(ctx("principal", "principal"), await kid("Kabir Singh")) as { items: unknown[] }).items).toHaveLength(2);
    await expect(dues.listDues(ctx("parent", "parent"), "not-a-uuid")).rejects.toBeInstanceOf(ZodError);
  });

  it("works the amount out on the server and refuses any amount in the request", async () => {
    const { dues } = svc();
    const diya = await kid("Diya Sharma");
    const all = (await q<{ id: string; balance_paise: number }>(db, `select id, balance_paise from public.student_invoices where tenant_id=$1 and student_id=$2 and status in ('open','partial') order by due_date`, [seeded.tenantId, diya]));
    const expected = all.reduce((s, i) => s + Number(i.balance_paise), 0);
    const start = (await dues.startPayment(ctx("parent", "parent"), { student_id: diya, idempotency_key: "idem-diya-all-0001" }) as unknown) as { amount_paise: number; invoice_count: number; checkout: { key_id: string; provider_order_id: string; amount_paise: number } };
    expect(start.amount_paise).toBe(expected);
    expect(start.invoice_count).toBe(all.length);
    expect(start.checkout).toMatchObject({ key_id: "rzp_test_abc", amount_paise: expected });
    expect(JSON.stringify(start)).not.toContain(KEY_SECRET);
    await expect(dues.startPayment(ctx("parent", "parent"), { student_id: diya, idempotency_key: "idem-diya-all-0002", amount_paise: 100 })).rejects.toBeInstanceOf(ZodError);
    expect(await failStatus(dues.startPayment(ctx("parent", "parent"), { student_id: await kid("Kabir Singh"), idempotency_key: "idem-kabir-000001" }))).toBe(404);
    const row = (await q<{ amount_paise: number; status: string }>(db, `select amount_paise, status from public.payment_gateway_orders where provider_order_id=$1`, [start.checkout.provider_order_id]))[0]!;
    expect(row).toMatchObject({ amount_paise: expected, status: "created" });
    // paying only the newest fee still covers the older balance first
    const upTo = all[all.length - 1]!;
    const two = (await dues.startPayment(ctx("parent", "parent"), { student_id: diya, up_to_invoice_id: upTo.id, idempotency_key: "idem-diya-upto-0001" }) as unknown) as { amount_paise: number };
    expect(two.amount_paise).toBe(expected);
  });

  it("verifies the checkout return but only reports a payment confirmed once the webhook has captured it", async () => {
    const { dues } = svc();
    const aarav = await kid("Aarav Sharma");
    const start = (await dues.startPayment(ctx("parent", "parent"), { student_id: aarav, idempotency_key: "idem-aarav-pay-0001" }) as unknown) as { order_id: string; amount_paise: number; checkout: { provider_order_id: string } };
    const orderId = start.checkout.provider_order_id, paymentId = "pay_ABC123456";
    const goodSig = createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
    expect(await failStatus(dues.verifyCheckout(ctx("parent", "parent"), { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: "f".repeat(64) }))).toBe(400);
    expect((await q<{ status: string }>(db, `select status from public.payment_gateway_orders where provider_order_id=$1`, [orderId]))[0]!.status).toBe("created");   // a bad signature changes nothing
    expect(await failStatus(dues.verifyCheckout(ctx("teacher", "teacher"), { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: goodSig }))).toBe(404);
    const pending = await dues.verifyCheckout(ctx("parent", "parent"), { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: goodSig });
    expect(pending).toMatchObject({ outcome: "pending_confirmation", status: "created" });
    expect((await q<{ status: string; provider_payment_id: string }>(db, `select status, provider_payment_id from public.payment_gateway_orders where provider_order_id=$1`, [orderId]))[0]).toEqual({ status: "attempted", provider_payment_id: paymentId });
    expect(await dues.orderStatus(ctx("parent", "parent"), start.order_id)).toMatchObject({ outcome: "pending_confirmation" });
    expect(await failStatus(dues.orderStatus(ctx("principal", "principal"), "00000000-0000-4000-8000-000000000999"))).toBe(404);

    const before = (await q<{ paid: number }>(db, `select coalesce(sum(paid_paise),0)::int paid from public.student_invoices where tenant_id=$1 and student_id=$2`, [seeded.tenantId, aarav]))[0]!.paid;
    expect(await webhook(captured(orderId, paymentId, start.amount_paise), { secret: "wrong" })).toMatchObject({ status: 401 });
    const first = await webhook(captured(orderId, paymentId, start.amount_paise));
    expect(first).toMatchObject({ status: 200, body: { ok: true, replayed: false, status: "captured", credited: true } });
    const sumAfter = async () => (await q<{ paid: number }>(db, `select coalesce(sum(paid_paise),0)::int paid from public.student_invoices where tenant_id=$1 and student_id=$2`, [seeded.tenantId, aarav]))[0]!.paid;
    expect(await sumAfter()).toBe(before + start.amount_paise);
    const again = await webhook(captured(orderId, paymentId, start.amount_paise));
    expect(again).toMatchObject({ status: 200, body: { replayed: true } });
    expect(await sumAfter()).toBe(before + start.amount_paise);                                   // a redelivery never double counts
    expect((await q(db, `select 1 from public.fee_payments where tenant_id=$1 and student_id=$2 and provider_txn_id=$3`, [seeded.tenantId, aarav, paymentId]))).toHaveLength(1);
    expect((await q(db, `select 1 from public.domain_events where tenant_id=$1 and event_type='payment.captured'`, [seeded.tenantId]))).toHaveLength(1);
    expect(await dues.verifyCheckout(ctx("parent", "parent"), { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: goodSig })).toMatchObject({ outcome: "confirmed" });
    const after = (await dues.listDues(ctx("parent", "parent"), aarav)) as { totals: { outstanding_paise: number }; payments: Array<{ id: string }> };
    expect(after.totals.outstanding_paise).toBe(0);
    expect(after.payments.length).toBeGreaterThan(0);
    expect(printHref("fee-receipt", after.payments[0]!.id)).toMatch(/^\/portal\/print\/fee-receipt\//);
  });

  it("does not credit a captured amount that differs from the order", async () => {
    const { dues } = svc();
    const diya = await kid("Diya Sharma");
    const start = (await dues.startPayment(ctx("parent", "parent"), { student_id: diya, idempotency_key: "idem-diya-mismatch-1" }) as unknown) as { amount_paise: number; checkout: { provider_order_id: string } };
    const before = (await q<{ n: number }>(db, `select count(*)::int n from public.fee_payments where tenant_id=$1 and student_id=$2`, [seeded.tenantId, diya]))[0]!.n;
    const r = await webhook(captured(start.checkout.provider_order_id, "pay_MISMATCH01", start.amount_paise - 100));
    expect(r.body).toMatchObject({ ok: true, status: "failed", credited: false });
    expect((await q<{ n: number }>(db, `select count(*)::int n from public.fee_payments where tenant_id=$1 and student_id=$2`, [seeded.tenantId, diya]))[0]!.n).toBe(before);
  });

  it("records payment.failed once, never against a captured order, and allows a later capture on the same order", async () => {
    const { dues } = svc();
    const diya = await kid("Diya Sharma");
    const start = (await dues.startPayment(ctx("parent", "parent"), { student_id: diya, idempotency_key: "idem-diya-failed-0001" }) as unknown) as { amount_paise: number; checkout: { provider_order_id: string } };
    const o = start.checkout.provider_order_id;
    expect(await webhook(failed(o, "pay_FAIL000001"))).toMatchObject({ status: 200, body: { ok: true, recorded: true } });
    expect((await q<{ status: string }>(db, `select status from public.payment_gateway_orders where provider_order_id=$1`, [o]))[0]!.status).toBe("failed");
    expect(await webhook(failed(o, "pay_FAIL000001"))).toMatchObject({ status: 200, body: { recorded: false, replayed: true } });
    expect(await webhook(failed("order_UNKNOWN", "pay_x"), {})).toMatchObject({ status: 200, body: { recorded: false } });
    expect(await webhook(failed(o, "pay_FAIL000001"), { secret: "nope" })).toMatchObject({ status: 401 });
    const status = await dues.verifyCheckout(ctx("parent", "parent"), { razorpay_order_id: o, razorpay_payment_id: "pay_RETRY000001", razorpay_signature: createHmac("sha256", KEY_SECRET).update(`${o}|pay_RETRY000001`).digest("hex") });
    expect(status).toMatchObject({ outcome: "failed" });
    expect(await webhook(captured(o, "pay_RETRY000001", start.amount_paise))).toMatchObject({ body: { status: "captured", credited: true } });   // the customer retried and it worked
    expect(await webhook(failed(o, "pay_LATEFAIL01"))).toMatchObject({ body: { recorded: false } });
    expect((await q<{ status: string }>(db, `select status from public.payment_gateway_orders where provider_order_id=$1`, [o]))[0]!.status).toBe("captured");
    expect(await webhook(failed(o, "pay_FAIL000001"), { failures: false })).toMatchObject({ body: { ignored: "failure_not_tracked" } });
  });
});

describe("wiring", () => {
  it("keeps the client from choosing an amount, and parents on the dues route", () => {
    const orders = src("app/api/v1/payments/orders/route.ts");
    expect(orders).toMatch(/ctx\.role === "parent"[\s\S]*ApiError\(403/);
    const client = src("app/portal/parent/fees/ParentFeesClient.tsx");
    expect(client).toMatch(/body: \{ student_id: w\.studentId, up_to_invoice_id: item\.id, idempotency_key: newKey\(\) \}/);
    expect(client).not.toMatch(/amount_paise:\s*\w+\.amount/);
    expect(client).toMatch(/outcome: "confirmed"/); expect(client).toMatch(/pending_confirmation/);
    for (const f of ["dues/route.ts", "dues/pay/route.ts", "verify/route.ts", "orders/[id]/route.ts"]) expect(src(`app/api/v1/payments/${f}`), f).toMatch(/tenantRoute(?:<[^>]*>)?\(WHO, "core\.payments_refunds"/);
    expect(src("app/api/v1/payments/webhooks/[provider]/route.ts")).toMatch(/onFailed: failureRecorder\(admin\)/);
    expect(src("app/portal/parent/fees/page.tsx")).toMatch(/sis_children_for_user/);
    expect(src("components/portal-nav/parentNav.tsx")).toContain("/portal/parent/fees");
  });
});

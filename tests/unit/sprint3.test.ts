import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { can, PERMISSIONS, RBAC_MATRIX, ROLES } from "@/lib/auth/rbac";
import { CORE_PLUGINS } from "@/lib/plugins/registry";
import {
  createGatewayClient, GatewayNotConfigured, parseCashfreeEvent, parseRazorpayEvent, safeEqual, verifyCashfreeSignature, verifyRazorpaySignature,
} from "@/lib/modules/payments-refunds/gateway";
import { handleGatewayWebhook, orderInput, refundInput, rejectInput } from "@/lib/modules/payments-refunds/service";
import { conversationInput, isQuietHours, messageInput } from "@/lib/modules/messaging/service";
import { PORTAL_ROLES } from "@/lib/modules/portals/service";
import { createMisService } from "@/lib/modules/mis/service";
import type { Rpc } from "@/lib/db/rpc";

const SECRET = "whsec_unit";
const hmacHex = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("hex");
const id = () => crypto.randomUUID();

describe("RBAC and plugins for payments, messaging, MIS and portals", () => {
  it("declares the new permissions and manifests", () => {
    for (const p of ["payments:gateway_manage", "payments:refund_request", "payments:refund_approve", "messaging:participate", "messaging:moderate", "notifications:read", "mis:read", "portal:read"]) expect(PERMISSIONS).toContain(p);
    for (const k of ["core.payments_refunds", "core.messaging", "core.mis_reports", "core.portals"]) expect(CORE_PLUGINS.map((m) => m.key)).toContain(k);
    for (const r of ROLES) for (const p of RBAC_MATRIX[r]) expect(PERMISSIONS).toContain(p);
  });
  it("makes refund approval principal-only", () => {
    for (const r of ["principal", "super_admin"]) expect(can(r, "payments:refund_approve")).toBe(true);
    for (const r of ["admin_staff", "accountant", "teacher", "trustee", "parent", "student"]) expect(can(r, "payments:refund_approve"), r).toBe(false);
    for (const r of ["principal", "admin_staff", "accountant", "super_admin"]) expect(can(r, "payments:refund_request"), r).toBe(true);
    for (const r of ["teacher", "parent", "student", "trustee"]) expect(can(r, "payments:refund_request"), r).toBe(false);
  });
  it("lets only parents and teachers write messages; moderators read; students have no messaging at all", () => {
    expect(can("parent", "messaging:participate")).toBe(true);
    expect(can("teacher", "messaging:participate")).toBe(true);
    for (const r of ["principal", "admin_staff", "super_admin"]) { expect(can(r, "messaging:moderate")).toBe(true); expect(can(r, "messaging:participate")).toBe(false); }
    for (const p of ["messaging:participate", "messaging:moderate"] as const) { expect(can("student", p)).toBe(false); expect(can("accountant", p)).toBe(false); }
  });
  it("scopes MIS and portals", () => {
    for (const r of ["principal", "admin_staff", "accountant", "trustee", "super_admin"]) expect(can(r, "mis:read"), r).toBe(true);
    for (const r of ["teacher", "parent", "student"]) expect(can(r, "mis:read"), r).toBe(false);
    for (const r of ["student", "parent", "teacher"]) expect(can(r, "notifications:read")).toBe(true);
    expect(PORTAL_ROLES.parent).toEqual(["parent"]);
    expect(PORTAL_ROLES.student).toEqual(["student"]);
    expect(PORTAL_ROLES.teacher).toEqual(["teacher"]);
    expect(PORTAL_ROLES.principal).not.toContain("teacher");
  });
});

describe("webhook signatures", () => {
  const body = JSON.stringify({ event: "payment.captured" });
  it("accepts the right HMAC and refuses everything else (Razorpay)", () => {
    expect(verifyRazorpaySignature(body, hmacHex(body), SECRET)).toBe(true);
    expect(verifyRazorpaySignature(body, hmacHex(body).toUpperCase(), SECRET)).toBe(true);
    expect(verifyRazorpaySignature(body + " ", hmacHex(body), SECRET)).toBe(false);
    expect(verifyRazorpaySignature(body, hmacHex(body, "other"), SECRET)).toBe(false);
    expect(verifyRazorpaySignature(body, "abc", SECRET)).toBe(false); // length mismatch must not throw
    expect(verifyRazorpaySignature(body, "", SECRET)).toBe(false);
    expect(verifyRazorpaySignature(body, null, SECRET)).toBe(false);
    expect(verifyRazorpaySignature(body, hmacHex(body), "")).toBe(false);
  });
  it("checks Cashfree's timestamped signature and its window", () => {
    const now = new Date("2026-12-01T05:00:00Z");
    const ts = String(Math.floor(now.getTime() / 1000));
    const sig = createHmac("sha256", SECRET).update(ts + body).digest("base64");
    expect(verifyCashfreeSignature(body, sig, ts, SECRET, now)).toBe(true);
    expect(verifyCashfreeSignature(body, sig, String(Number(ts) + 1), SECRET, now)).toBe(false); // timestamp is part of what is signed
    expect(verifyCashfreeSignature(body, sig, ts, SECRET, new Date(now.getTime() + 6 * 60_000))).toBe(false); // stale
    expect(verifyCashfreeSignature(body, sig, "yesterday", SECRET, now)).toBe(false);
    expect(verifyCashfreeSignature(body, null, ts, SECRET, now)).toBe(false);
    expect(verifyCashfreeSignature(body, sig, ts, "wrong", now)).toBe(false);
  });
  it("compares in constant time without throwing on odd input", () => {
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "ab")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});

describe("provider event parsing", () => {
  it("reads a Razorpay capture and refund", () => {
    const cap = { event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 50000, status: "captured" } } } };
    expect(parseRazorpayEvent(cap, "evt_9")).toEqual({ kind: "capture", providerOrderId: "order_1", providerPaymentId: "pay_1", amountPaise: 50000, eventId: "evt_9" });
    const ref = { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 100 } } } };
    expect(parseRazorpayEvent(ref)).toMatchObject({ kind: "refund_processed", providerRefundId: "rfnd_1", amountPaise: 100 });
  });
  it("ignores incomplete, uncaptured or foreign events instead of crediting them", () => {
    expect(parseRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "o", amount: 50000, status: "authorized" } } } }).kind).toBe("ignored");
    expect(parseRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "o", amount: -5, status: "captured" } } } }).kind).toBe("ignored");
    expect(parseRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "o", amount: 1.5, status: "captured" } } } }).kind).toBe("ignored");
    expect(parseRazorpayEvent({ event: "order.paid" }).kind).toBe("ignored");
    expect(parseRazorpayEvent("nope").kind).toBe("ignored");
    expect(parseRazorpayEvent(null).kind).toBe("ignored");
  });
  it("converts Cashfree rupees to paise exactly", () => {
    const mk = (amount: unknown, status = "SUCCESS") => ({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "cf_1" }, payment: { cf_payment_id: 5, payment_status: status, payment_amount: amount } } });
    expect(parseCashfreeEvent(mk(1234.56))).toMatchObject({ kind: "capture", amountPaise: 123456, providerPaymentId: "5" });
    expect(parseCashfreeEvent(mk(0.1))).toMatchObject({ amountPaise: 10 });
    expect(parseCashfreeEvent(mk(1.005)).kind).toBe("ignored"); // sub-paisa amounts are not money
    expect(parseCashfreeEvent(mk(-1)).kind).toBe("ignored");
    expect(parseCashfreeEvent(mk(100, "FAILED")).kind).toBe("ignored");
    expect(parseCashfreeEvent({ type: "OTHER" }).kind).toBe("ignored");
  });
});

describe("webhook handler without a database", () => {
  const never: Rpc = { async rpc() { throw new Error("must not reach the database"); } };
  const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });
  it("refuses unsigned, wrongly signed and unconfigured deliveries before touching the database", async () => {
    const body = JSON.stringify({ event: "payment.captured" });
    expect((await handleGatewayWebhook(never, { provider: "razorpay", rawBody: body, headers: headers({}), secrets: { razorpay: SECRET } })).status).toBe(401);
    expect((await handleGatewayWebhook(never, { provider: "razorpay", rawBody: body, headers: headers({ "x-razorpay-signature": hmacHex(body, "bad") }), secrets: { razorpay: SECRET } })).status).toBe(401);
    expect((await handleGatewayWebhook(never, { provider: "razorpay", rawBody: body, headers: headers({ "x-razorpay-signature": hmacHex(body) }), secrets: {} })).status).toBe(503);
    expect((await handleGatewayWebhook(never, { provider: "stripe", rawBody: body, headers: headers({}), secrets: {} })).status).toBe(404);
    expect((await handleGatewayWebhook(never, { provider: "razorpay", rawBody: "x".repeat(200_001), headers: headers({}), secrets: { razorpay: SECRET } })).status).toBe(413);
  });
  it("asks the provider to retry on a transient database failure, and stops retries for unknown references", async () => {
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "o", amount: 100, status: "captured" } } } });
    const h = headers({ "x-razorpay-signature": hmacHex(body) });
    const failing = (code: string): Rpc => ({ async rpc() { return { data: null, error: { code, message: "boom" } }; } });
    expect((await handleGatewayWebhook(failing("XX000"), { provider: "razorpay", rawBody: body, headers: h, secrets: { razorpay: SECRET } })).status).toBe(500);
    expect((await handleGatewayWebhook(failing("P0404"), { provider: "razorpay", rawBody: body, headers: h, secrets: { razorpay: SECRET } })).status).toBe(200);
  });
});

describe("gateway client", () => {
  it("makes local UPI orders, and refuses real providers that are not configured", async () => {
    const c = createGatewayClient({});
    expect((await c.createOrder({ provider: "upi_direct", amountPaise: 100, receipt: "r" })).providerOrderId).toMatch(/^upi_[0-9a-f]{18}$/);
    await expect(c.createOrder({ provider: "razorpay", amountPaise: 100, receipt: "r" })).rejects.toBeInstanceOf(GatewayNotConfigured);
    await expect(c.createOrder({ provider: "cashfree", amountPaise: 100, receipt: "r" })).rejects.toBeInstanceOf(GatewayNotConfigured);
  });
  it("calls Razorpay with basic auth and the amount in paise", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fake = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ id: "order_RZP1" }), { status: 200 }); }) as unknown as typeof fetch;
    const c = createGatewayClient({ RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" }, fake);
    expect((await c.createOrder({ provider: "razorpay", amountPaise: 12345, receipt: "idem-1" })).providerOrderId).toBe("order_RZP1");
    expect(seen!.url).toBe("https://api.razorpay.com/v1/orders");
    expect(JSON.parse(String(seen!.init.body))).toMatchObject({ amount: 12345, currency: "INR", receipt: "idem-1" });
    expect((seen!.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("k:s").toString("base64")}`);
  });
});

describe("input schemas", () => {
  it("bounds amounts and requires an idempotency key", () => {
    const ok = { student_id: id(), amount_paise: 50000, provider: "razorpay", idempotency_key: "order-2026-0001" };
    expect(orderInput.safeParse(ok).success).toBe(true);
    for (const bad of [{ amount_paise: 99 }, { amount_paise: 1.5 }, { amount_paise: 100_000_001 }, { provider: "paypal" }, { idempotency_key: "short" }, { idempotency_key: "has space in it" }, { tenant_id: id() }]) {
      expect(orderInput.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(refundInput.safeParse({ gateway_order_id: id(), amount_paise: 100, reason: "ok" }).success).toBe(false);
    expect(refundInput.safeParse({ gateway_order_id: id(), amount_paise: 100, reason: "Duplicate payment" }).success).toBe(true);
    expect(rejectInput.safeParse({ reason: "no" }).success).toBe(false);
  });
  it("limits message bodies and attachments to internal keys", () => {
    expect(messageInput.safeParse({ body: "hi" }).success).toBe(true);
    expect(messageInput.safeParse({ body: "   " }).success).toBe(false);
    expect(messageInput.safeParse({ body: "x".repeat(2001) }).success).toBe(false);
    const att = (storage_key: string) => ({ body: "hi", attachments: [{ name: "f", storage_key, mime_type: "image/png", size_bytes: 5 }] });
    expect(messageInput.safeParse(att("tenants/a/f.png")).success).toBe(true);
    for (const k of ["http://x/y", "//x/y", "../../etc/passwd", "/etc/passwd", "a%2e%2e/b", "data:text/html,x"]) expect(messageInput.safeParse(att(k)).success, k).toBe(false);
    expect(messageInput.safeParse({ body: "hi", attachments: Array.from({ length: 6 }, () => att("a/b.png").attachments[0]) }).success).toBe(false);
    expect(conversationInput.safeParse({ student_id: id(), subject: "Maths", body: "Hello" }).success).toBe(true);
    expect(conversationInput.safeParse({ student_id: id(), subject: "", body: "Hello" }).success).toBe(false);
    expect(conversationInput.safeParse({ student_id: id(), subject: "x", body: "Hello", sender_role: "principal" }).success).toBe(false);
    expect(() => conversationInput.parse({})).toThrow(ZodError);
  });
});

describe("quiet hours (IST)", () => {
  const ist = (h: number, m = 0): Date => new Date(Date.UTC(2026, 11, 1, h - 6, m + 30));
  it("covers 20:00 to 07:00 and nothing else", () => {
    for (const [h, m] of [[20, 0], [21, 30], [23, 59], [0, 0], [3, 0], [6, 59]] as [number, number][]) expect(isQuietHours(ist(h < 6 ? h + 24 : h, m)), `${h}:${m}`).toBe(true);
    for (const [h, m] of [[7, 0], [7, 1], [12, 0], [19, 59]] as [number, number][]) expect(isQuietHours(ist(h, m)), `${h}:${m}`).toBe(false);
  });
  it("is configurable and handles a window that does not cross midnight", () => {
    expect(isQuietHours(ist(13), 12, 14)).toBe(true);
    expect(isQuietHours(ist(14), 12, 14)).toBe(false);
    expect(isQuietHours(ist(22), 22, 6)).toBe(true);
  });
});

describe("MIS service (no database)", () => {
  const rpc: Rpc = {
    async rpc(fn) {
      if (fn === "academics_list") return { data: { items: [{ id: "s1", is_active: true, starts_on: "2026-04-01", ends_on: "2027-03-31" }] }, error: null };
      return { data: { billed_paise: 100, collected_paise: 50, pending_paise: 50, refunded_paise: 0, by_payment_mode: [], by_class: [{ class: "=cmd|' /C calc'!A0", billed_paise: 100, collected_paise: 50, pending_paise: 50 }], defaulter_aging: [] }, error: null };
    },
  };
  it("defuses spreadsheet formulas in CSV exports", async () => {
    const csv = (await createMisService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") }).financialSummary(id(), { format: "csv" })).csv();
    expect(csv).toContain("'=cmd");
    expect(csv).not.toMatch(/(^|,)=cmd/m);
    expect(csv.split("\r\n")[0]).toBe("section,label,value,extra");
  });
  it("rejects malformed query values before querying", async () => {
    const svc = createMisService(rpc);
    await expect(svc.financialSummary(id(), { from: "01-12-2026" })).rejects.toBeInstanceOf(ZodError);
    await expect(svc.financialSummary(id(), { from: "2026-12-02", to: "2026-12-01" })).rejects.toBeInstanceOf(ZodError);
    await expect(svc.financialSummary(id(), { format: "xml" })).rejects.toBeInstanceOf(ZodError);
  });
});

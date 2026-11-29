import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const PROVIDERS = ["razorpay", "cashfree", "payu", "upi_direct"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const WEBHOOK_PROVIDERS = ["razorpay", "cashfree"] as const;
export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];

/** Constant-time string comparison that never throws on a length mismatch. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Razorpay: hex HMAC-SHA256 of the RAW body with the webhook secret, in `x-razorpay-signature`. */
export function verifyRazorpaySignature(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  return safeEqual(createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"), signature.trim().toLowerCase());
}

/**
 * Razorpay Checkout return: hex HMAC-SHA256 of "order_id|payment_id" with the API key SECRET (not the webhook secret).
 * It proves the browser handed back what Razorpay produced; it does not prove the money arrived, so it never credits anything.
 */
export function verifyRazorpayCheckoutSignature(orderId: string, paymentId: string, signature: string | null | undefined, keySecret: string | undefined): boolean {
  if (!signature || !keySecret || !orderId || !paymentId) return false;
  return safeEqual(createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`, "utf8").digest("hex"), signature.trim().toLowerCase());
}

/** Cashfree: base64 HMAC-SHA256 of `timestamp + rawBody`, in `x-webhook-signature`, with `x-webhook-timestamp` inside a 5-minute window. */
export function verifyCashfreeSignature(rawBody: string, signature: string | null | undefined, timestamp: string | null | undefined, secret: string, now: Date = new Date(), toleranceMs = 5 * 60_000): boolean {
  if (!signature || !timestamp || !secret) return false;
  const t = Number(timestamp);
  if (!Number.isFinite(t)) return false;
  const ms = t < 1e12 ? t * 1000 : t; // seconds or milliseconds
  if (Math.abs(now.getTime() - ms) > toleranceMs) return false;
  return safeEqual(createHmac("sha256", secret).update(timestamp + rawBody, "utf8").digest("base64"), signature.trim());
}

export type GatewayEvent =
  | { kind: "capture"; providerOrderId: string; providerPaymentId: string; amountPaise: number; eventId: string }
  | { kind: "failed"; providerOrderId: string; providerPaymentId: string | null; reason: string | null; eventId: string }
  | { kind: "refund_processed"; providerPaymentId: string; providerRefundId: string; amountPaise: number; eventId: string }
  | { kind: "ignored"; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 200 ? v : null);
const paise = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 2_147_483_647 ? v : null);
/** Cashfree sends rupees as a decimal; accept at most two decimal places. */
const rupeesToPaise = (v: unknown): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  const p = Math.round(v * 100);
  return Math.abs(v * 100 - p) < 1e-6 && p <= 2_147_483_647 ? p : null;
};

export function parseRazorpayEvent(payload: unknown, headerEventId?: string | null): GatewayEvent {
  if (!isObj(payload)) return { kind: "ignored", reason: "malformed" };
  const event = str(payload.event);
  const inner = isObj(payload.payload) ? payload.payload : {};
  const eventId = headerEventId ?? str(payload.id) ?? "unknown";
  if (event === "payment.captured") {
    const e = isObj(inner.payment) && isObj(inner.payment.entity) ? inner.payment.entity : null;
    const orderId = e && str(e.order_id), paymentId = e && str(e.id), amount = e && paise(e.amount);
    if (!orderId || !paymentId || !amount || e!.status !== "captured") return { kind: "ignored", reason: "incomplete_capture" };
    return { kind: "capture", providerOrderId: orderId, providerPaymentId: paymentId, amountPaise: amount, eventId };
  }
  if (event === "payment.failed") {
    const e = isObj(inner.payment) && isObj(inner.payment.entity) ? inner.payment.entity : null;
    const orderId = e && str(e.order_id);
    if (!orderId) return { kind: "ignored", reason: "unhandled_event:payment.failed" };
    const code = e && typeof e.error_code === "string" && /^[A-Za-z0-9_.-]{1,60}$/.test(e.error_code) ? e.error_code : null;
    return { kind: "failed", providerOrderId: orderId, providerPaymentId: e && str(e.id), reason: code, eventId };
  }
  if (event === "refund.processed") {
    const e = isObj(inner.refund) && isObj(inner.refund.entity) ? inner.refund.entity : null;
    const refundId = e && str(e.id), paymentId = e && str(e.payment_id), amount = e && paise(e.amount);
    if (!refundId || !paymentId || !amount) return { kind: "ignored", reason: "incomplete_refund" };
    return { kind: "refund_processed", providerPaymentId: paymentId, providerRefundId: refundId, amountPaise: amount, eventId };
  }
  return { kind: "ignored", reason: `unhandled_event:${event ?? "none"}` };
}

export function parseCashfreeEvent(payload: unknown, headerTimestamp?: string | null): GatewayEvent {
  if (!isObj(payload) || payload.type !== "PAYMENT_SUCCESS_WEBHOOK" || !isObj(payload.data)) return { kind: "ignored", reason: `unhandled_event:${isObj(payload) ? String(payload.type) : "malformed"}` };
  const order = isObj(payload.data.order) ? payload.data.order : null, pay = isObj(payload.data.payment) ? payload.data.payment : null;
  const orderId = order && str(order.order_id);
  const paymentId = pay && (str(pay.cf_payment_id) ?? (typeof pay.cf_payment_id === "number" ? String(pay.cf_payment_id) : null));
  const amount = pay && rupeesToPaise(pay.payment_amount);
  if (!orderId || !paymentId || !amount || pay!.payment_status !== "SUCCESS") return { kind: "ignored", reason: "incomplete_capture" };
  return { kind: "capture", providerOrderId: orderId, providerPaymentId: paymentId, amountPaise: amount, eventId: `${paymentId}:${headerTimestamp ?? ""}` };
}

/** Order creation against the provider. Injectable so tests never touch the network. */
export interface GatewayClient {
  createOrder(input: { provider: Provider; amountPaise: number; receipt: string; notes?: Record<string, string> }): Promise<{ providerOrderId: string; raw?: Record<string, unknown> }>;
}

export class GatewayNotConfigured extends Error {
  constructor(readonly provider: string) { super(`gateway ${provider} is not configured`); this.name = "GatewayNotConfigured"; }
}

export function createGatewayClient(env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): GatewayClient {
  return {
    async createOrder({ provider, amountPaise, receipt, notes }) {
      if (provider === "upi_direct") return { providerOrderId: `upi_${randomBytes(9).toString("hex")}` };
      if (provider === "razorpay") {
        const id = env.RAZORPAY_KEY_ID, secret = env.RAZORPAY_KEY_SECRET;
        if (!id || !secret) throw new GatewayNotConfigured(provider);
        const res = await fetchImpl("https://api.razorpay.com/v1/orders", {
          method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
          body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), ...(notes ? { notes } : {}) }),
        });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok || typeof body.id !== "string") throw new Error("razorpay order failed");
        return { providerOrderId: body.id };
      }
      if (provider === "cashfree") {
        const id = env.CASHFREE_APP_ID, secret = env.CASHFREE_SECRET_KEY;
        if (!id || !secret) throw new GatewayNotConfigured(provider);
        const base = env.CASHFREE_ENV === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
        const orderId = `cf_${randomBytes(9).toString("hex")}`;
        const res = await fetchImpl(`${base}/orders`, {
          method: "POST", headers: { "content-type": "application/json", "x-client-id": id, "x-client-secret": secret, "x-api-version": "2023-08-01" },
          body: JSON.stringify({ order_id: orderId, order_amount: amountPaise / 100, order_currency: "INR", customer_details: { customer_id: receipt.slice(0, 40), customer_phone: "9999999999" } }),
        });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok || typeof body.order_id !== "string") throw new Error("cashfree order failed");
        return { providerOrderId: body.order_id, raw: { payment_session_id: body.payment_session_id } };
      }
      throw new GatewayNotConfigured(provider);
    },
  };
}

export interface PlatformRazorpayCredentials {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
}

let warnedAboutSharedPlatformCredentials = false;

/** Platform SaaS payments use a separate merchant whenever the dedicated env vars are configured. */
export function resolvePlatformRazorpayCredentials(env: Record<string, string | undefined> = process.env): PlatformRazorpayCredentials {
  const hasPlatformApiCredential = Boolean(env.PLATFORM_RAZORPAY_KEY_ID || env.PLATFORM_RAZORPAY_KEY_SECRET);
  const hasPlatformWebhookSecret = Boolean(env.PLATFORM_RAZORPAY_WEBHOOK_SECRET);
  const useSharedApiCredentials = !hasPlatformApiCredential;
  const useSharedWebhookSecret = !hasPlatformWebhookSecret;
  const credentials = {
    keyId: hasPlatformApiCredential ? env.PLATFORM_RAZORPAY_KEY_ID : env.RAZORPAY_KEY_ID,
    keySecret: hasPlatformApiCredential ? env.PLATFORM_RAZORPAY_KEY_SECRET : env.RAZORPAY_KEY_SECRET,
    webhookSecret: hasPlatformWebhookSecret ? env.PLATFORM_RAZORPAY_WEBHOOK_SECRET : env.RAZORPAY_WEBHOOK_SECRET,
  };
  if (
    env.NODE_ENV === "production" &&
    !warnedAboutSharedPlatformCredentials &&
    ((useSharedApiCredentials && (credentials.keyId || credentials.keySecret)) ||
      (useSharedWebhookSecret && credentials.webhookSecret))
  ) {
    warnedAboutSharedPlatformCredentials = true;
    console.warn("[billing] Platform Razorpay is using shared RAZORPAY_* credentials; configure PLATFORM_RAZORPAY_* for merchant isolation.");
  }
  return credentials;
}

export function createPlatformGatewayClient(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): GatewayClient {
  const credentials = resolvePlatformRazorpayCredentials(env);
  return createGatewayClient({
    ...env,
    RAZORPAY_KEY_ID: credentials.keyId,
    RAZORPAY_KEY_SECRET: credentials.keySecret,
  }, fetchImpl);
}

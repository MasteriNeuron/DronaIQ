import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { TenantContext } from "@/lib/auth/rbac";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createPlatformGatewayClient, GatewayNotConfigured, resolvePlatformRazorpayCredentials, verifyRazorpayCheckoutSignature, type GatewayClient, type GatewayEvent } from "../payments-refunds/gateway";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

/** The marker on every Razorpay order DronaIQ creates for itself, so a subscription payment can never be mistaken for a parent's fee payment. */
export const SUBSCRIPTION_PURPOSE = "dronaiq_subscription";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const checkoutInput = z.object({
  plan_key: z.string().trim().regex(/^[a-z0-9_]{2,40}$/),
  interval: z.enum(["monthly", "annual"]),
  idempotency_key: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/),
  billing: z.object({
    legal_name: z.string().trim().min(2).max(200), address: z.string().trim().min(5).max(500),
    gstin: z.string().trim().toUpperCase().regex(GSTIN, "GSTIN is not valid").optional().or(z.literal("").transform(() => undefined)),
  }).strict(),
}).strict();
export const verifyInput = z.object({ razorpay_order_id: z.string().trim().min(5).max(80), razorpay_payment_id: z.string().trim().min(5).max(80), razorpay_signature: z.string().trim().min(20).max(200) }).strict();
export const cancelInput = z.object({ reason: z.string().trim().max(300).optional() }).strict();

export interface BillingEnv extends Record<string, string | undefined> {
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  PLATFORM_RAZORPAY_KEY_ID?: string;
  PLATFORM_RAZORPAY_KEY_SECRET?: string;
  PLATFORM_RAZORPAY_WEBHOOK_SECRET?: string;
  NODE_ENV?: string;
}
const SETTLED = new Set(["paid", "partially_refunded", "refunded"]);

export function createBillingService(db: Rpc, opts: { gateway?: GatewayClient; env?: BillingEnv; now?: () => Date } = {}) {
  const env = () => opts.env ?? (process.env as BillingEnv);
  const gateway = opts.gateway ?? createPlatformGatewayClient(env());
  const now = () => (opts.now ?? (() => new Date()))();
  const tenantArgs = (c: Ctx) => ({ p_tenant_id: c.tenantId, p_actor: c.userId });

  const outcomeOf = (o: Row) => (SETTLED.has(String(o.status)) ? "confirmed" : o.status === "failed" ? "failed" : "pending_confirmation") as "confirmed" | "failed" | "pending_confirmation";
  const publicOrder = (o: Row) => ({ id: o.id, status: o.status, outcome: outcomeOf(o), plan_id: o.plan_id, interval: o.billing_interval, taxable_paise: o.amount_taxable_paise, gst_paise: o.gst_paise, total_paise: o.total_paise, currency: o.currency, refunded_paise: o.refunded_paise, captured_at: o.captured_at, created_at: o.created_at });

  return {
    /** The active catalogue, in whole paise (excluding GST), with the configured GST rate so the page can show the total. */
    plans: () => call<Row>(db, "billing_plans_list"),

    subscription: (c: Ctx) => call<Row>(db, "billing_subscription_get", tenantArgs(c)),

    /**
     * Creates the Razorpay order and our own record of it. The plan, interval and every amount are worked out here from the catalogue;
     * the request carries none. Only what Checkout needs goes back: never a secret.
     */
    async createOrder(c: Ctx, raw: unknown) {
      const i = checkoutInput.parse(raw);
      const keyId = resolvePlatformRazorpayCredentials(env()).keyId;
      if (!keyId) throw new ApiError(503, "billing_not_configured");
      // refuse before any money-side call if the supplier details for invoices have not been set up
      if ((await call<Row>(db, "billing_plans_list")).billing_ready !== true) throw new ApiError(503, "billing_not_configured");
      const existing = await call<Row | null>(db, "billing_order_by_key", { ...tenantArgs(c), p_idempotency_key: i.idempotency_key });
      const quote = await call<Row>(db, "billing_quote", { p_plan_key: i.plan_key, p_interval: i.interval });
      const total = Number(quote.total_paise);
      let order = existing;
      if (!order) {
        let created;
        try { created = await gateway.createOrder({ provider: "razorpay", amountPaise: total, receipt: i.idempotency_key, notes: { purpose: SUBSCRIPTION_PURPOSE, plan: i.plan_key, interval: i.interval } }); }
        catch (e) { throw e instanceof GatewayNotConfigured ? new ApiError(503, "billing_not_configured") : new ApiError(502, "gateway_error"); }
        order = await call<Row>(db, "billing_create_order", { ...tenantArgs(c), p_data: { plan_key: i.plan_key, interval: i.interval, idempotency_key: i.idempotency_key, expected_total_paise: total, provider_order_id: created.providerOrderId, billing: i.billing } });
      } else if (Number(order.total_paise) !== total) throw new ApiError(409, "conflict", "the price changed; reload the plans");
      return {
        order_id: order.provider_order_id, internal_order_id: order.id, amount_paise: Number(order.total_paise), currency: "INR" as const, key_id: keyId,
        breakdown: { taxable_paise: Number(order.amount_taxable_paise), gst_paise: Number(order.gst_paise), gst_bps: Number(order.gst_bps) },
      };
    },

    /** Checkout return. A good signature means "payment submitted"; the plan is switched on only by the verified webhook. */
    async verifyCheckout(c: Ctx, raw: unknown) {
      const i = verifyInput.parse(raw);
      const order = await call<Row>(db, "billing_order_by_provider", { ...tenantArgs(c), p_provider_order_id: i.razorpay_order_id });
      if (!verifyRazorpayCheckoutSignature(i.razorpay_order_id, i.razorpay_payment_id, i.razorpay_signature, resolvePlatformRazorpayCredentials(env()).keySecret)) throw new ApiError(400, "invalid_signature");
      const current = order.status === "created" ? await call<Row>(db, "billing_order_attempt", { p_tenant_id: c.tenantId, p_order_id: order.id, p_provider_payment_id: i.razorpay_payment_id }) : order;
      return publicOrder(current);
    },

    async orderStatus(c: Ctx, id: unknown) { return publicOrder(await call<Row>(db, "billing_order_get", { ...tenantArgs(c), p_order_id: z.string().uuid().parse(id) })); },

    async cancel(c: Ctx, raw: unknown) { return call<Row>(db, "billing_cancel", { ...tenantArgs(c), p_now: now().toISOString(), p_reason: cancelInput.parse(raw ?? {}).reason ?? null }); },

    /** Daily sweep (cron): moves subscriptions through past due, suspended and expired by their dates. Safe to repeat. */
    lifecycle: () => call<Row>(db, "billing_lifecycle_run", { p_now: now().toISOString() }),

    /** Platform HQ numbers. The route has already proved the caller is a platform admin. */
    hqOverview: () => call<Row>(db, "billing_hq_overview", { p_now: now().toISOString() }),
  };
}
export type BillingService = ReturnType<typeof createBillingService>;

/**
 * Razorpay events for DronaIQ's own orders. Returns handled:false for anything that is not one of them, so the school fee handler
 * takes over; an event that is one of ours is settled here and never reaches the fee ledger.
 */
export function createPlatformWebhook(db: Rpc, now: () => Date = () => new Date()) {
  return async (event: Exclude<GatewayEvent, { kind: "ignored" }>): Promise<{ handled: boolean; body?: Record<string, unknown> }> => {
    const owns = async (orderId: string, paymentId: string | null) => (await call<boolean>(db, "billing_owns_order", { p_provider_order_id: orderId, p_provider_payment_id: paymentId })) === true;
    try {
      if (event.kind === "capture") {
        if (!(await owns(event.providerOrderId, event.providerPaymentId))) return { handled: false };
        const r = await call<Row>(db, "billing_record_capture", { p_provider_order_id: event.providerOrderId, p_provider_payment_id: event.providerPaymentId, p_amount_paise: event.amountPaise, p_event_id: event.eventId, p_now: now().toISOString() });
        return { handled: true, body: { ok: true, scope: SUBSCRIPTION_PURPOSE, replayed: r.replayed, status: r.status, activated: r.activated } };
      }
      if (event.kind === "failed") {
        if (!(await owns(event.providerOrderId, event.providerPaymentId))) return { handled: false };
        const r = await call<Row>(db, "billing_record_failure", { p_provider_order_id: event.providerOrderId, p_provider_payment_id: event.providerPaymentId, p_reason: event.reason, p_event_id: event.eventId, p_now: now().toISOString() });
        return { handled: true, body: { ok: true, scope: SUBSCRIPTION_PURPOSE, status: r.status, recorded: r.changed } };
      }
      if (!(await owns("", event.providerPaymentId))) return { handled: false };
      const r = await call<Row>(db, "billing_record_refund", { p_provider_payment_id: event.providerPaymentId, p_provider_refund_id: event.providerRefundId, p_amount_paise: event.amountPaise, p_event_id: event.eventId, p_now: now().toISOString() });
      return { handled: true, body: { ok: true, scope: SUBSCRIPTION_PURPOSE, status: r.status, replayed: r.replayed } };
    } catch (e) {
      if (e instanceof RpcError && e.code === "P0404") return { handled: true, body: { ok: true, ignored: "unknown_reference" } };
      throw e;
    }
  };
}

/** Read-only ownership check used before accepting a shared school-merchant signature for a platform-owned order. */
export function createPlatformOrderChecker(db: Rpc) {
  return async (event: Exclude<GatewayEvent, { kind: "ignored" }>): Promise<boolean> => {
    const orderId = event.kind === "refund_processed" ? "" : event.providerOrderId;
    return (await call<boolean>(db, "billing_owns_order", {
      p_provider_order_id: orderId,
      p_provider_payment_id: event.providerPaymentId,
    })) === true;
  };
}

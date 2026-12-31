import { z } from "zod";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import type { Paged } from "../common";
import { uuid } from "../common";
import type { TenantContext } from "@/lib/auth/rbac";
import {
  createGatewayClient, parseCashfreeEvent, type GatewayEvent, parseRazorpayEvent, verifyCashfreeSignature, verifyRazorpaySignature,
  GatewayNotConfigured, WEBHOOK_PROVIDERS, type GatewayClient, type Provider, type WebhookProvider,
} from "./gateway";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

export const orderInput = z.object({
  student_id: uuid,
  amount_paise: z.number().int().min(100).max(100_000_000),
  provider: z.enum(["razorpay", "cashfree", "payu", "upi_direct"]),
  idempotency_key: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/),
}).strict();
export const refundInput = z.object({ gateway_order_id: uuid, amount_paise: z.number().int().min(1).max(100_000_000), reason: z.string().trim().min(3).max(500) }).strict();
export const rejectInput = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export const refundFilters = z.object({ status: z.enum(["pending_approval", "approved", "processed", "rejected", "failed"]).optional() });

const OFFICE = new Set(["super_admin", "principal", "admin_staff", "accountant"]);

export function createPaymentsService(db: Rpc, opts: { gateway?: GatewayClient } = {}) {
  const gateway = opts.gateway ?? createGatewayClient();

  async function childIds(c: Ctx): Promise<string[]> {
    const kids = await call<Row[]>(db, "sis_children_for_user", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_category: "fees" });
    return kids.map((k) => String(k.id));
  }

  return {
    /** Office and accountants may start a payment for any student; a parent only for their own linked child. */
    async createOrder(c: Ctx, input: unknown) {
      const i = orderInput.parse(input);
      if (!OFFICE.has(c.role) && !(c.role === "parent" && (await childIds(c)).includes(i.student_id))) throw new ApiError(403, "forbidden");
      if (i.provider === "payu") throw new ApiError(501, "provider_not_supported", "PayU is not available yet");
      let created;
      try {
        created = await gateway.createOrder({ provider: i.provider as Provider, amountPaise: i.amount_paise, receipt: i.idempotency_key });
      } catch (e) {
        if (e instanceof GatewayNotConfigured) throw new ApiError(503, "gateway_not_configured");
        throw new ApiError(502, "gateway_error");
      }
      const order = await call<Row>(db, "payment_create_order", {
        p_tenant_id: c.tenantId, p_actor: c.userId,
        p_data: { student_id: i.student_id, provider: i.provider, provider_order_id: created.providerOrderId, idempotency_key: i.idempotency_key, amount_paise: i.amount_paise, metadata_json: created.raw ?? {} },
      });
      return { ...order, checkout: created.raw ?? null };
    },
    async listOrders(c: Ctx, page = { limit: 50, offset: 0 }) {
      const ids = OFFICE.has(c.role) ? null : await childIds(c);
      if (ids && ids.length === 0) return { total: 0, items: [] } as Paged<Row>;
      return call<Paged<Row>>(db, "payment_list_orders", { p_tenant_id: c.tenantId, p_student_ids: ids, p_limit: page.limit, p_offset: page.offset });
    },
    requestRefund: async (c: Ctx, input: unknown) => {
      const i = refundInput.parse(input);
      return call<Row>(db, "payment_refund_request", { p_tenant_id: c.tenantId, p_actor: c.userId, p_order_id: i.gateway_order_id, p_amount_paise: i.amount_paise, p_reason: i.reason });
    },
    approveRefund: async (c: Ctx, id: string) =>
      call<Row>(db, "payment_refund_decide", { p_tenant_id: c.tenantId, p_actor: c.userId, p_actor_role: c.role, p_refund_id: id, p_decision: "approve", p_reason: null }),
    rejectRefund: async (c: Ctx, id: string, input: unknown) =>
      call<Row>(db, "payment_refund_decide", { p_tenant_id: c.tenantId, p_actor: c.userId, p_actor_role: c.role, p_refund_id: id, p_decision: "reject", p_reason: rejectInput.parse(input).reason }),
    listRefunds: async (c: Ctx, filters: unknown, page = { limit: 50, offset: 0 }) =>
      call<Paged<Row>>(db, "payment_list_refunds", { p_tenant_id: c.tenantId, p_status: refundFilters.parse(filters ?? {}).status ?? null, p_limit: page.limit, p_offset: page.offset }),
  };
}

export interface WebhookRequest {
  provider: string;
  rawBody: string;
  headers: { get(n: string): string | null };
  secrets: Partial<Record<WebhookProvider, string | undefined>>;
  platformRazorpaySecret?: string;
  now?: Date;
  /** Marks a not-yet-paid order as failed. Must be a compare-and-set that never touches a captured order. */
  /** DronaIQ's own subscription payments. Asked first: an event for one of its orders is handled there and never reaches the school fee ledger. */
  platform?: (e: Exclude<GatewayEvent, { kind: "ignored" }>) => Promise<{ handled: boolean; body?: Record<string, unknown> }>;
  platformOrderCheck?: (e: Exclude<GatewayEvent, { kind: "ignored" }>) => Promise<boolean>;
  onFailed?: (e: { provider: WebhookProvider; providerOrderId: string; providerPaymentId: string | null; reason: string | null; eventId: string }) => Promise<{ changed: boolean }>;
}
export interface WebhookResult { status: number; body: Record<string, unknown> }

/**
 * Public gateway callback. Authentication is the HMAC over the raw body (constant-time compare), never a cookie. Duplicate deliveries
 * return 200 without crediting twice (record_gateway_capture is idempotent); unknown orders are acknowledged so the provider stops
 * retrying; anything transient returns 500 so it retries.
 */
export async function handleGatewayWebhook(db: Rpc, req: WebhookRequest): Promise<WebhookResult> {
  if (!(WEBHOOK_PROVIDERS as readonly string[]).includes(req.provider)) return { status: 404, body: { error: "not_found" } };
  const provider = req.provider as WebhookProvider;
  const secret = req.secrets[provider];
  if (!secret && !(provider === "razorpay" && req.platformRazorpaySecret)) return { status: 503, body: { error: "webhook_not_configured" } };
  if (req.rawBody.length > 200_000) return { status: 413, body: { error: "payload_too_large" } };

  const platformSignatureValid = provider === "razorpay" && Boolean(req.platformRazorpaySecret) &&
    verifyRazorpaySignature(req.rawBody, req.headers.get("x-razorpay-signature"), req.platformRazorpaySecret!);
  const schoolSignatureValid = provider === "razorpay"
    ? Boolean(secret) && verifyRazorpaySignature(req.rawBody, req.headers.get("x-razorpay-signature"), secret!)
    : Boolean(secret) && verifyCashfreeSignature(req.rawBody, req.headers.get("x-webhook-signature"), req.headers.get("x-webhook-timestamp"), secret!, req.now);
  if (!platformSignatureValid && !schoolSignatureValid) return { status: 401, body: { error: "invalid_signature" } };

  let payload: unknown;
  try { payload = JSON.parse(req.rawBody); } catch { return { status: 400, body: { error: "invalid_json" } }; }
  const event = provider === "razorpay" ? parseRazorpayEvent(payload, req.headers.get("x-razorpay-event-id")) : parseCashfreeEvent(payload, req.headers.get("x-webhook-timestamp"));
  if (event.kind === "ignored") return { status: 200, body: { ok: true, ignored: event.reason } };

  if (provider === "razorpay" && schoolSignatureValid && !platformSignatureValid && req.platformOrderCheck) {
    try {
      if (await req.platformOrderCheck(event)) return { status: 401, body: { error: "invalid_signature" } };
    } catch { return { status: 500, body: { error: "server_error" } }; }
  }

  if (provider === "razorpay" && req.platform && platformSignatureValid) {
    try {
      const r = await req.platform(event);
      if (r.handled) return platformSignatureValid ? { status: 200, body: r.body ?? { ok: true } } : { status: 401, body: { error: "invalid_signature" } };
      if (!schoolSignatureValid) return { status: 200, body: { ok: true, ignored: "unknown_reference" } };
    }
    catch { return { status: 500, body: { error: "server_error" } }; }
  }
  if (provider === "razorpay" && platformSignatureValid && !schoolSignatureValid) {
    return { status: 200, body: { ok: true, ignored: "unknown_reference" } };
  }

  try {
    if (event.kind === "failed") {
      if (!req.onFailed) return { status: 200, body: { ok: true, ignored: "failure_not_tracked" } };
      const r = await req.onFailed({ provider, providerOrderId: event.providerOrderId, providerPaymentId: event.providerPaymentId, reason: event.reason, eventId: event.eventId });
      return { status: 200, body: { ok: true, recorded: r.changed, replayed: !r.changed } };
    }
    if (event.kind === "capture") {
      const r = await call<Row>(db, "record_gateway_capture", {
        p_provider: provider, p_provider_order_id: event.providerOrderId, p_provider_payment_id: event.providerPaymentId,
        p_amount_paise: event.amountPaise, p_event_id: event.eventId, p_payload: {},
      });
      return { status: 200, body: { ok: true, replayed: r.replayed, status: r.status, credited: r.credited } };
    }
    const r = await call<Row>(db, "payment_refund_processed", {
      p_provider: provider, p_provider_payment_id: event.providerPaymentId, p_provider_refund_id: event.providerRefundId, p_amount_paise: event.amountPaise, p_event_id: event.eventId,
    });
    return { status: 200, body: { ok: true, replayed: r.replayed } };
  } catch (e) {
    if (e instanceof RpcError && e.code === "P0404") return { status: 200, body: { ok: true, ignored: "unknown_reference" } };
    return { status: 500, body: { error: "server_error" } };
  }
}

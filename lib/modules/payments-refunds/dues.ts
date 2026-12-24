import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { TenantContext } from "@/lib/auth/rbac";
import { call, type Rpc } from "@/lib/db/rpc";
import { uuid } from "../common";
import { verifyRazorpayCheckoutSignature, type WebhookProvider } from "./gateway";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

const OFFICE = new Set(["super_admin", "principal", "admin_staff", "accountant"]);
const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const n = (v: unknown) => Number(v ?? 0) || 0;

export const startPaymentInput = z.object({
  student_id: uuid,
  /** Pay up to and including this invoice, oldest first. Omit to pay everything outstanding. The amount is never taken from the client. */
  up_to_invoice_id: uuid.optional(),
  idempotency_key: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/),
}).strict();
export const checkoutReturnInput = z.object({
  razorpay_order_id: z.string().trim().min(5).max(80), razorpay_payment_id: z.string().trim().min(5).max(80), razorpay_signature: z.string().trim().min(20).max(200),
}).strict();

export interface InvoiceRow { id: string; invoice_no: string; period_label: string; due_date: string; gross_paise: number; sibling_discount_paise: number; late_fee_paise: number; paid_paise: number; balance_paise: number; status: string; created_at: string }
export interface DueItem {
  id: string; invoice_no: string; period_label: string; due_date: string; gross_paise: number; sibling_discount_paise: number; late_fee_paise: number; paid_paise: number; balance_paise: number;
  status: "open" | "partial" | "paid" | "void"; overdue: boolean;
}
const isOutstanding = (i: Pick<InvoiceRow, "status" | "balance_paise">) => (i.status === "open" || i.status === "partial") && n(i.balance_paise) > 0;
/** The order the ledger applies a payment in: oldest due date first. A payment for "this fee" therefore has to cover everything older. */
const ledgerOrder = (a: InvoiceRow, b: InvoiceRow) => a.due_date.localeCompare(b.due_date) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

export function toDueItem(i: InvoiceRow, today: string): DueItem {
  const status = (["open", "partial", "paid", "void"].includes(i.status) ? i.status : "open") as DueItem["status"];
  return { id: i.id, invoice_no: i.invoice_no, period_label: i.period_label, due_date: i.due_date, gross_paise: n(i.gross_paise), sibling_discount_paise: n(i.sibling_discount_paise), late_fee_paise: n(i.late_fee_paise),
    paid_paise: n(i.paid_paise), balance_paise: n(i.balance_paise), status, overdue: isOutstanding(i) && i.due_date < today };
}

/**
 * The amount to collect, from the school's own invoices. Because the ledger applies money oldest-first, paying "up to" an invoice means
 * paying every older balance too; the total is exactly what will be cleared, so nothing is over- or under-allocated.
 */
export function planPayment(invoices: readonly InvoiceRow[], upToInvoiceId?: string): { amount_paise: number; invoice_ids: string[] } {
  const queue = invoices.filter(isOutstanding).sort(ledgerOrder);
  let take = queue;
  if (upToInvoiceId) {
    const at = queue.findIndex((i) => i.id === upToInvoiceId);
    if (at < 0) throw new ApiError(422, "nothing_due", "that fee has no balance to pay");
    take = queue.slice(0, at + 1);
  }
  return { amount_paise: take.reduce((s, i) => s + n(i.balance_paise), 0), invoice_ids: take.map((i) => i.id) };
}

export interface DuesEnv { RAZORPAY_KEY_ID?: string; RAZORPAY_KEY_SECRET?: string }
type OrderCreator = { createOrder(c: Ctx, input: unknown): Promise<Row> };

export function createDuesService(db: SupabaseClient, deps: { payments: OrderCreator; env?: DuesEnv; now?: () => Date }) {
  const rpc = db as unknown as Rpc;
  const now = () => (deps.now ?? (() => new Date()))();
  const env = () => deps.env ?? (process.env as DuesEnv);

  /** Office roles may see any student at their campuses (all campuses when school-wide); a parent only their own linked children. Anything else looks like "not found". */
  async function assertCanSee(c: Ctx, studentId: string): Promise<void> {
    if (OFFICE.has(c.role)) {
      // S13: office staff are limited to the campuses they work at (school-wide staff are not limited). Out of scope looks like "not found".
      const ok = await call<boolean>(rpc, "sis_student_in_scope_v1", { p_tenant_id: c.tenantId, p_actor_id: c.userId, p_student_id: studentId });
      if (ok === true) return;
      throw new ApiError(404, "not_found");
    }
    if (c.role === "parent") {
      const kids = await call<Row[]>(rpc, "sis_children_for_user", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_category: "fees" });
      if (kids.some((k) => String(k.id) === studentId)) return;
    }
    throw new ApiError(404, "not_found");
  }
  const invoicesOf = async (c: Ctx, studentId: string): Promise<InvoiceRow[]> => {
    const { data, error } = await db.from("student_invoices").select("id, invoice_no, period_label, due_date, gross_paise, sibling_discount_paise, late_fee_paise, paid_paise, balance_paise, status, created_at").eq("tenant_id", c.tenantId).eq("student_id", studentId).order("due_date", { ascending: true });
    if (error) throw new ApiError(500, "server_error");
    // dates arrive as text from the API; normalise anyway so ordering and the overdue test never depend on the driver
    const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)), stamp = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
    return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => ({ ...r, due_date: day(r.due_date), created_at: stamp(r.created_at) })) as unknown as InvoiceRow[];
  };

  return {
    /** The child's itemized dues, recent payments and any payment still being confirmed. Money is whole paise. */
    async listDues(c: Ctx, studentIdRaw: unknown) {
      const studentId = uuid.parse(studentIdRaw);
      await assertCanSee(c, studentId);
      const today = istDate(now());
      const [stu, pays, orders, invs] = await Promise.all([
        db.from("students").select("id, full_name, admission_no, class_label").eq("tenant_id", c.tenantId).eq("id", studentId).maybeSingle(),
        db.from("fee_payments").select("id, amount_paise, method, status, provider, provider_txn_id, received_at, created_at").eq("tenant_id", c.tenantId).eq("student_id", studentId).order("created_at", { ascending: false }).limit(20),
        db.from("payment_gateway_orders").select("id, amount_paise, status, provider, created_at, fee_payment_id").eq("tenant_id", c.tenantId).eq("student_id", studentId).in("status", ["created", "attempted", "failed"]).order("created_at", { ascending: false }).limit(10),
        invoicesOf(c, studentId),
      ]);
      if (!stu.data) throw new ApiError(404, "not_found");
      const items = invs.map((i) => toDueItem(i, today));
      const outstanding = items.filter((i) => i.status === "open" || i.status === "partial");
      return {
        as_of: today, student: stu.data,
        items, payments: pays.data ?? [], open_orders: orders.data ?? [],
        totals: { outstanding_paise: outstanding.reduce((s, i) => s + i.balance_paise, 0), overdue_paise: outstanding.filter((i) => i.overdue).reduce((s, i) => s + i.balance_paise, 0), invoices_outstanding: outstanding.length },
      };
    },

    /** Starts a Razorpay payment for an amount the server works out from the invoices, then returns what Checkout needs. */
    async startPayment(c: Ctx, raw: unknown) {
      const i = startPaymentInput.parse(raw);
      await assertCanSee(c, i.student_id);
      const plan = planPayment(await invoicesOf(c, i.student_id), i.up_to_invoice_id);
      if (plan.amount_paise < 100) throw new ApiError(422, "nothing_due", "there is nothing to pay for this child");
      const order = await deps.payments.createOrder(c, { student_id: i.student_id, amount_paise: plan.amount_paise, provider: "razorpay", idempotency_key: i.idempotency_key });
      const keyId = env().RAZORPAY_KEY_ID;
      return {
        order_id: order.id ?? null, amount_paise: plan.amount_paise, invoice_count: plan.invoice_ids.length,
        checkout: keyId ? { provider: "razorpay" as const, key_id: keyId, provider_order_id: order.provider_order_id ?? null, amount_paise: plan.amount_paise, currency: "INR" as const } : null,
      };
    },

    /**
     * Checkout return. A valid signature only proves Razorpay produced this order and payment pair, so the answer is "pending confirmation"
     * until the verified webhook has captured it; only a captured order is reported as confirmed.
     */
    async verifyCheckout(c: Ctx, raw: unknown) {
      const i = checkoutReturnInput.parse(raw);
      const { data: order } = await db.from("payment_gateway_orders").select("id, student_id, status, amount_paise, fee_payment_id").eq("tenant_id", c.tenantId).eq("provider", "razorpay").eq("provider_order_id", i.razorpay_order_id).maybeSingle();
      if (!order) throw new ApiError(404, "not_found");
      await assertCanSee(c, String(order.student_id));
      if (!verifyRazorpayCheckoutSignature(i.razorpay_order_id, i.razorpay_payment_id, i.razorpay_signature, env().RAZORPAY_KEY_SECRET)) throw new ApiError(400, "invalid_signature");
      return outcomeFor(order as Row, async () => {
        await db.from("payment_gateway_orders").update({ status: "attempted", provider_payment_id: i.razorpay_payment_id, updated_at: now().toISOString() }).eq("tenant_id", c.tenantId).eq("id", order.id).eq("status", "created").is("provider_payment_id", null);
      });
    },

    /** Poll target for the pay screen. Same ownership rule as everything else here. */
    async orderStatus(c: Ctx, orderIdRaw: unknown) {
      const id = uuid.parse(orderIdRaw);
      const { data: order } = await db.from("payment_gateway_orders").select("id, student_id, status, amount_paise, fee_payment_id").eq("tenant_id", c.tenantId).eq("id", id).maybeSingle();
      if (!order) throw new ApiError(404, "not_found");
      await assertCanSee(c, String(order.student_id));
      return outcomeFor(order as Row);
    },
  };
}

const SETTLED = new Set(["captured", "partially_refunded", "refunded"]);
async function outcomeFor(order: Row, markAttempted?: () => Promise<void>) {
  const status = String(order.status);
  if (SETTLED.has(status)) return { order_id: order.id, outcome: "confirmed" as const, status, amount_paise: n(order.amount_paise), fee_payment_id: order.fee_payment_id ?? null };
  if (status === "failed") return { order_id: order.id, outcome: "failed" as const, status, amount_paise: n(order.amount_paise), fee_payment_id: null };
  if (markAttempted) await markAttempted();
  return { order_id: order.id, outcome: "pending_confirmation" as const, status, amount_paise: n(order.amount_paise), fee_payment_id: null };
}

/**
 * payment.failed: moves an order that is still unpaid to failed. It can never touch a captured, refunded or already failed order, so a
 * redelivered event changes nothing, and a later capture on the same order is still honoured by the capture function.
 */
export function failureRecorder(db: SupabaseClient, now: () => Date = () => new Date()) {
  return async (e: { provider: WebhookProvider; providerOrderId: string; providerPaymentId: string | null; reason: string | null; eventId: string }): Promise<{ changed: boolean }> => {
    const { data, error } = await db.from("payment_gateway_orders").update({ status: "failed", updated_at: now().toISOString(), ...(e.providerPaymentId ? { provider_payment_id: e.providerPaymentId } : {}) })
      .eq("provider", e.provider).eq("provider_order_id", e.providerOrderId).in("status", ["created", "attempted"]).select("id");
    if (error) throw new Error("failure update failed");
    return { changed: (data ?? []).length > 0 };
  };
}
export type DuesService = ReturnType<typeof createDuesService>;

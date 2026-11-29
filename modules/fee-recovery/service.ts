import { call, rows, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import type { PaymentEvent } from "./gateway";
import { buildUpiUri } from "./upi";

export interface FeeDeps { db: Rpc; requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown> }
type Bearer = "school" | "payer";

/** Every method gates on requirePlugin(tenantId, "fee_recovery") first; the SQL repeats the check as defence in depth. */
export function createFeeService({ db, requirePlugin }: FeeDeps) {
  const gate = (tenantId: string) => requirePlugin(tenantId, "fee_recovery");
  return {
    async issueInvoice(a: { tenantId: string; studentId: string; structureId: string; periodLabel: string; dueDate: string }) {
      await gate(a.tenantId);
      return call<string>(db, "fee_issue_invoice", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_structure_id: a.structureId, p_period_label: a.periodLabel, p_due_date: a.dueDate });
    },
    /** Manual receipts (cash / cheque / bank). FIFO allocation happens in the database. */
    async recordManualPayment(a: { tenantId: string; studentId: string; amountPaise: number; method: "cash" | "cheque" | "bank_transfer" | "other"; idempotencyKey: string }) {
      await gate(a.tenantId);
      return rows<{ payment_id: string; replayed: boolean; allocated_paise: number; unallocated_paise: number }>(await call(db, "fee_apply_payment", {
        p_tenant_id: a.tenantId, p_student_id: a.studentId, p_amount_paise: a.amountPaise, p_method: a.method, p_provider: null, p_provider_txn_id: null, p_idempotency_key: a.idempotencyKey,
      }))[0]!;
    },
    /** "Baki agle hafte": hold reminders until the promised date. */
    async setPromise(a: { tenantId: string; invoiceId: string; promiseDate: string; note?: string }) {
      await gate(a.tenantId);
      await call(db, "fee_set_promise", { p_tenant_id: a.tenantId, p_invoice_id: a.invoiceId, p_promise_date: a.promiseDate, p_note: a.note ?? null });
    },
    /** Dynamic UPI QR / Smart Collect request; returns the UPI intent URI to render as a QR. */
    async createUpiQr(a: { tenantId: string; studentId: string; amountPaise: number; bearer: Bearer; convenienceFeePaise?: number; vpa: string; payeeName: string; note?: string }) {
      await gate(a.tenantId);
      const r = rows<{ request_id: string; reference: string; payable_paise: number }>(await call(db, "fee_create_collect_request", {
        p_tenant_id: a.tenantId, p_student_id: a.studentId, p_amount_paise: a.amountPaise, p_bearer: a.bearer, p_convenience_fee_paise: a.convenienceFeePaise ?? 0, p_ttl_minutes: 60,
      }))[0]!;
      return { requestId: r.request_id, reference: r.reference, payablePaise: Number(r.payable_paise),
        upiUri: buildUpiUri({ vpa: a.vpa, payeeName: a.payeeName, amountPaise: Number(r.payable_paise), reference: r.reference, note: a.note }) };
    },
    async registerMandate(a: { tenantId: string; studentId: string; provider: string; mandateId: string; maxAmountPaise: number }) {
      await gate(a.tenantId);
      return call<string>(db, "fee_register_mandate", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_provider: a.provider, p_provider_mandate_id: a.mandateId, p_max_amount_paise: a.maxAmountPaise });
    },
  };
}

/**
 * Applies a verified gateway event. The tenant is derived inside the database from OUR stored reference / mandate id,
 * never from the payload, and the database re-checks the entitlement. Idempotent on the gateway event id.
 */
export async function settlePaymentEvent(db: Rpc, ev: PaymentEvent): Promise<string> {
  if (ev.kind === "payment") {
    const r = rows<{ outcome: string }>(await call(db, "fee_settle_by_reference", { p_reference: ev.reference, p_provider: ev.provider, p_event_id: ev.eventId, p_txn_id: ev.txnId, p_paid_paise: ev.amountPaise, p_payload: { kind: ev.kind, txn: ev.txnId } }))[0];
    return r?.outcome ?? "unknown_reference";
  }
  if (ev.kind === "mandate_debit") {
    const r = rows<{ outcome: string }>(await call(db, "fee_settle_mandate_debit", { p_provider: ev.provider, p_provider_mandate_id: ev.mandateId, p_event_id: ev.eventId, p_txn_id: ev.txnId, p_paid_paise: ev.amountPaise, p_payload: { kind: ev.kind, txn: ev.txnId } }))[0];
    return r?.outcome ?? "unknown_mandate";
  }
  return call<string>(db, "fee_update_mandate", { p_provider: ev.provider, p_provider_mandate_id: ev.mandateId, p_event_id: ev.eventId, p_status: ev.status, p_payload: { kind: ev.kind } });
}

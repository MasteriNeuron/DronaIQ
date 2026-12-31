import { call, type Rpc } from "@/lib/db/rpc";
import type { DomainEventRow, EventHandler } from "@/core/events/processor";
import { CODES } from "./coa-seed";
import { assertPaise } from "./money";
import { processFinanceEvent, type RuleVersion } from "./event-processor";

/**
 * M11 -> M12 posting. Every succeeded fee payment emits `fee.payment.received` (fee_payments insert trigger), office and online alike. The journal key is the one
 * the gateway capture handler already uses (`fee.payment_captured:<payment id>`), so whichever consumer runs first posts and the other is a replay.
 * M12 owns the ledger: everything goes through `post_journal_entry`. Posting is not reconciliation; nothing here touches a bank or settlement match.
 * A school with no chart of accounts does not keep books here and is skipped. A missing rule, account or open period throws, so the outbox retries and then
 * dead-letters where an operator can see it.
 */
export interface LedgerPayment { id: string; student_id: string; amount_paise: number; method: string; received_at: string | Date; reversed_at: string | Date | null; status: string }
export interface LedgerRefund { id: string; student_id: string; amount_paise: number; status: string; processed_at: string | Date | null }
export interface PostedEntry { id: string; lines: Array<{ account_id: string; debit_paise: number; credit_paise: number; dimension_json: Record<string, string> | null }> }
export interface LedgerReaders {
  payment(tenantId: string, paymentId: string): Promise<LedgerPayment | null>;
  refund(tenantId: string, refundId: string): Promise<LedgerRefund | null>;
  entry(tenantId: string, idempotencyKey: string): Promise<PostedEntry | null>;
}
type Chart = { accounts: Array<{ id: string; account_code: string }>; rules: RuleVersion[] };

/** Cash and bank instruments land in cash or bank, not in gateway clearing. A gateway capture never uses these methods, so both consumers build the same entry. */
const DEBIT_BY_METHOD: Record<string, string> = { cash: CODES.cash, cheque: CODES.bank, bank_transfer: CODES.bank };

/** The accounting date is the Indian calendar date, so a receipt just after midnight on 1 April falls in the new financial year. */
export const businessDay = (at: string | Date | null) => {
  const t = at instanceof Date ? at : new Date(at ?? "");
  if (!Number.isFinite(t.getTime())) throw new Error("fee record has no valid time");
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
};
const id = (v: unknown, name: string) => { if (typeof v !== "string" || !v) throw new Error(`event has no ${name}`); return v; };

const chartOf = async (db: Rpc, tenantId: string) => {
  const chart = await call<Chart>(db, "fin_accounts_list", { p_tenant_id: tenantId });
  return chart.accounts.length ? chart : null;
};

async function post(db: Rpc, tenantId: string, j: { entry_date: string; source_type: string; source_id: string; idempotency_key: string; narration: string; lines: unknown[]; rule_version_id: string | null }) {
  await call(db, "post_journal_entry", {
    p_tenant_id: tenantId, p_entry_date: j.entry_date, p_source_type: j.source_type, p_source_id: j.source_id, p_idempotency_key: j.idempotency_key,
    p_narration: j.narration, p_lines: j.lines, p_actor_user_id: null, p_rule_version_id: j.rule_version_id,
  });
}

export function createFeeReceiptPostingHandler(db: Rpc, read: LedgerReaders, cutover: Cutover): EventHandler {
  return async (event: DomainEventRow) => {
    const from = cutover(event.tenant_id);
    if (!from) return;
    const chart = await chartOf(db, event.tenant_id);
    if (!chart) return;
    const p = await read.payment(event.tenant_id, id(event.payload.payment_id, "payment_id"));
    if (!p) throw new Error("fee payment not found");
    if (businessDay(p.received_at) < from) return;
    const debit = DEBIT_BY_METHOD[p.method];
    const rules = debit ? chart.rules.map((r) => (r.event_type === "fee.payment_captured" ? { ...r, debit_account_code: debit } : r)) : chart.rules;
    const processed = processFinanceEvent(
      { type: "fee.payment_captured", source_id: p.id, amount_paise: assertPaise(Number(p.amount_paise), "amount"), entry_date: businessDay(p.received_at), student_id: p.student_id },
      rules, new Map(chart.accounts.map((a) => [a.account_code, a.id])),
    );
    if (processed.action === "ignore") throw new Error(processed.reason);
    await post(db, event.tenant_id, processed.journal);
  };
}

/**
 * The date from which a school's receipts, reversals and refunds are posted by these handlers, or null while it is off (the default).
 * Nothing posts until the school's accountant has approved the posting rules and a cutover date; earlier records are never backfilled here.
 */
export type Cutover = (tenantId: string) => string | null;

/** `FEE_OFFICE_POSTING="<tenant-id>:2027-04-01,<tenant-id>:2027-05-01"`. Anything that does not match exactly stays off. */
export function cutoverFromEnv(value: string | undefined): Cutover {
  const dates = new Map<string, string>();
  for (const part of (value ?? "").split(",")) {
    const m = /^\s*([0-9a-f-]{36}):(\d{4}-\d{2}-\d{2})\s*$/i.exec(part);
    if (m) dates.set(m[1]!.toLowerCase(), m[2]!);
  }
  return (tenantId) => dates.get(tenantId.toLowerCase()) ?? null;
}

/** A reversed receipt (bounced cheque, wrong entry) is undone by mirroring the lines actually posted, so the pair nets to zero whatever the rules say today. */
export function createFeeReversalPostingHandler(db: Rpc, read: LedgerReaders, cutover: Cutover): EventHandler {
  return async (event: DomainEventRow) => {
    const from = cutover(event.tenant_id);
    if (!from || !(await chartOf(db, event.tenant_id))) return;
    const p = await read.payment(event.tenant_id, id(event.payload.payment_id, "payment_id"));
    if (!p || p.status !== "reversed") throw new Error("reversed fee payment not found");
    const original = await read.entry(event.tenant_id, `fee.payment_captured:${p.id}`);
    if (!original) {
      // A receipt this school never posted (off, or before its cutover) has nothing to undo. One that should be in the books is retried.
      if (businessDay(p.received_at) < from) return;
      throw new Error("the receipt has not been posted yet");
    }
    await post(db, event.tenant_id, {
      entry_date: businessDay(p.reversed_at), source_type: "refund", source_id: p.id, idempotency_key: `fee.payment_reversed:${p.id}`,
      narration: `fee.payment_reversed ${p.id}`, rule_version_id: null,
      lines: original.lines.map((l) => ({ account_id: l.account_id, debit_paise: Number(l.credit_paise), credit_paise: Number(l.debit_paise), dimension_json: l.dimension_json ?? {} })),
    });
  };
}

export function createRefundPostingHandler(db: Rpc, read: LedgerReaders, cutover: Cutover): EventHandler {
  return async (event: DomainEventRow) => {
    const from = cutover(event.tenant_id);
    if (!from) return;
    const chart = await chartOf(db, event.tenant_id);
    if (!chart) return;
    const r = await read.refund(event.tenant_id, id(event.payload.refund_id, "refund_id"));
    if (!r || r.status !== "processed") throw new Error("processed refund not found");
    if (businessDay(r.processed_at) < from) return;
    const processed = processFinanceEvent(
      { type: "fee.refund_processed", source_id: r.id, amount_paise: assertPaise(Number(r.amount_paise), "amount"), entry_date: businessDay(r.processed_at), student_id: r.student_id },
      chart.rules, new Map(chart.accounts.map((a) => [a.account_code, a.id])),
    );
    if (processed.action === "ignore") throw new Error(processed.reason);
    await post(db, event.tenant_id, processed.journal);
  };
}

/** Runs independent consumers of one event; the event is retried if any failed, so each consumer must be idempotent. */
export const allOf = (...handlers: EventHandler[]): EventHandler => async (event) => {
  const failed = (await Promise.allSettled(handlers.map((h) => h(event)))).find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
};

/** The ledger consumers, composed with whatever already listens (parent and principal notices). Used by the worker wiring and by the tests. */
export function ledgerHandlers(db: Rpc, read: LedgerReaders, base: Record<string, EventHandler>, cutover: Cutover = () => null): Record<string, EventHandler> {
  const after = (type: string, handler: EventHandler) => (base[type] ? allOf(base[type], handler) : handler);
  return {
    "fee.payment.received": after("fee.payment.received", createFeeReceiptPostingHandler(db, read, cutover)),
    "fee.payment.reversed": after("fee.payment.reversed", createFeeReversalPostingHandler(db, read, cutover)),
    "payment.refund_processed": after("payment.refund_processed", createRefundPostingHandler(db, read, cutover)),
  };
}

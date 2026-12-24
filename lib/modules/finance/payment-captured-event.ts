import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { assertPaise } from "./money";
import { businessDay } from "./fee-ledger-events";
import { processFinanceEvent, type RuleVersion } from "./event-processor";
import type { DomainEventRow, EventHandler } from "@/core/events/processor";

const capturePayload = z.object({
  order_id: z.string().uuid(),
  student_id: z.string().uuid(),
  amount_paise: z.number().int().positive(),
});

export interface CapturedFeeOrder {
  id: string;
  student_id: string;
  amount_paise: number;
  status: string;
  fee_payment_id: string | null;
  captured_at: string | Date | null;
}

type ReadCapturedOrder = (tenantId: string, orderId: string) => Promise<CapturedFeeOrder | null>;

export function createPaymentCapturedAccountingHandler(db: Rpc, readOrder: ReadCapturedOrder): EventHandler {
  return async (event: DomainEventRow) => {
    const payload = capturePayload.parse(event.payload);
    const order = await readOrder(event.tenant_id, payload.order_id);
    if (!order || order.status !== "captured" || !order.fee_payment_id) return;
    if (order.id !== payload.order_id || order.student_id !== payload.student_id || order.amount_paise !== payload.amount_paise) {
      throw new Error("captured fee event does not match its order");
    }

    const timestamp = order.captured_at instanceof Date ? order.captured_at : new Date(order.captured_at ?? "");
    if (!Number.isFinite(timestamp.getTime())) throw new Error("captured fee order has no valid capture time");

    const chart = await call<{ accounts: Array<{ id: string; account_code: string }>; rules: RuleVersion[] }>(
      db,
      "fin_accounts_list",
      { p_tenant_id: event.tenant_id },
    );
    const processed = processFinanceEvent({
      type: "fee.payment_captured",
      source_id: order.fee_payment_id,
      amount_paise: assertPaise(order.amount_paise, "amount"),
      entry_date: businessDay(timestamp),
      student_id: order.student_id,
    }, chart.rules, new Map(chart.accounts.map((account) => [account.account_code, account.id])));
    if (processed.action === "ignore") throw new Error(processed.reason);

    await call(db, "post_journal_entry", {
      p_tenant_id: event.tenant_id,
      p_entry_date: processed.journal.entry_date,
      p_source_type: processed.journal.source_type,
      p_source_id: processed.journal.source_id,
      p_idempotency_key: processed.journal.idempotency_key,
      p_narration: processed.journal.narration,
      p_lines: processed.journal.lines,
      p_actor_user_id: null,
      p_rule_version_id: processed.journal.rule_version_id,
    });
  };
}

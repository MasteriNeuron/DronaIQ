import type { SupabaseClient } from "@supabase/supabase-js";

export interface M11FeeEventInput {
  tenantId: string;
  sourceEventId: string;
  eventType: "fee.payment.received" | "fee.payment.reversed" | "fee.waiver.applied" | "fee.adjustment.applied" | "fee.demand.generated";
  entryDate: string;
  amountPaise: number;
  campusCode?: string;
  debitAccountId: string;
  creditAccountId: string;
  narration: string;
  actorUserId?: string | null;
}

/**
 * Idempotent cross-module accounting adapter consuming Module 11 (`m11_fees`) events
 * into Module 12's authoritative General Ledger via `public.fin_post_module_event`.
 *
 * Contract guarantees:
 * - Never duplicates Module 11's student fee ledger or demands.
 * - Strictly idempotent on `(tenant_id, 'm11_fees', source_event_id)`.
 * - Posts balanced double-entry journal lines into an open accounting period.
 */
export async function postM11FeeEventToLedger(
  db: SupabaseClient,
  input: M11FeeEventInput,
): Promise<{ journal_entry_id: string; entry_no?: string; replayed: boolean }> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error("amountPaise must be a positive integer");
  }
  if (input.debitAccountId === input.creditAccountId) {
    throw new Error("debitAccountId and creditAccountId must be distinct");
  }

  const lines = [
    {
      account_id: input.debitAccountId,
      debit_paise: input.amountPaise,
      credit_paise: 0,
      dimension_json: { source_module: "m11_fees", event_type: input.eventType, campus_code: input.campusCode ?? "" },
      line_memo: input.narration,
    },
    {
      account_id: input.creditAccountId,
      debit_paise: 0,
      credit_paise: input.amountPaise,
      dimension_json: { source_module: "m11_fees", event_type: input.eventType, campus_code: input.campusCode ?? "" },
      line_memo: input.narration,
    },
  ];

  const { data, error } = await db.rpc("fin_post_module_event", {
    p_tenant_id: input.tenantId,
    p_source_module: "m11_fees",
    p_source_event_id: input.sourceEventId,
    p_event_type: input.eventType,
    p_entry_date: input.entryDate,
    p_narration: input.narration,
    p_lines: lines,
    p_amount_paise: input.amountPaise,
    p_campus_code: input.campusCode ?? "",
    p_actor_user_id: input.actorUserId ?? null,
  });
  if (error) throw new Error(error.message ?? "Failed to post Module 11 event to general ledger");
  return data as { journal_entry_id: string; entry_no?: string; replayed: boolean };
}

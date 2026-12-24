import type { SupabaseClient } from "@supabase/supabase-js";
import type { LedgerReaders, PostedEntry } from "./fee-ledger-events";

export function supabaseLedgerReaders(client: SupabaseClient): LedgerReaders {
  const one = async <T>(table: string, columns: string, tenantId: string, column: string, value: string): Promise<T | null> => {
    const { data, error } = await client.from(table).select(columns).eq("tenant_id", tenantId).eq(column, value).maybeSingle();
    if (error) throw new Error(`${table} lookup failed`);
    return data as T | null;
  };
  return {
    payment: (t, id) => one("fee_payments", "id, student_id, amount_paise, method, received_at, reversed_at, status", t, "id", id),
    refund: (t, id) => one("payment_refunds", "id, student_id, amount_paise, status, processed_at", t, "id", id),
    async entry(t, key) {
      const e = await one<{ id: string }>("journal_entries", "id", t, "idempotency_key", key);
      if (!e) return null;
      const { data, error } = await client.from("journal_entry_lines").select("account_id, debit_paise, credit_paise, dimension_json").eq("tenant_id", t).eq("journal_entry_id", e.id).order("line_no");
      if (error || !data?.length) throw new Error("journal lines lookup failed");
      return { id: e.id, lines: data as PostedEntry["lines"] };
    },
  };
}

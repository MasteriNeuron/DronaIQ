import { assertPaise } from "./money";

export interface RuleVersion { id: string; event_type: string; version: number; debit_account_code: string; credit_account_code: string; secondary_rules_json: Array<{ account_code: string; amount_field: string; side: "debit" | "credit" }> }
export interface JournalDraft {
  entry_date: string; source_type: string; source_id: string; idempotency_key: string; narration: string; rule_version_id: string;
  lines: Array<{ account_id: string; debit_paise: number; credit_paise: number; dimension_json: Record<string, string>; line_memo?: string }>;
}

export type FinanceEvent =
  | { type: "fee.demand_raised"; source_id: string; amount_paise: number; entry_date: string; student_id?: string; class_id?: string }
  | { type: "fee.payment_captured"; source_id: string; amount_paise: number; entry_date: string; student_id?: string; class_id?: string }
  | { type: "fee.advance_received"; source_id: string; amount_paise: number; entry_date: string; student_id?: string }
  | { type: "fee.refund_processed"; source_id: string; amount_paise: number; entry_date: string; student_id?: string }
  | { type: "gateway.settlement_received"; source_id: string; amount_paise: number; gateway_fee_paise: number; tax_paise: number; entry_date: string; bank_account_code?: string }
  | { type: "payroll.approved"; source_id: string; amount_paise: number; entry_date: string };

const SOURCE: Record<FinanceEvent["type"], string> = {
  "fee.demand_raised": "fee_demand", "fee.payment_captured": "fee_payment", "fee.advance_received": "fee_payment", "fee.refund_processed": "refund",
  "gateway.settlement_received": "gateway_settlement", "payroll.approved": "manual",
};

export type Processed = { action: "post"; journal: JournalDraft } | { action: "ignore"; reason: string };

/**
 * Turns a school event into one balanced journal using the active rule version. Idempotency keys come from the event type and the source id,
 * so replaying a webhook can never post twice. `amount_paise` is always the gross amount of the event.
 */
export function processFinanceEvent(event: FinanceEvent, rules: readonly RuleVersion[], accountIdByCode: ReadonlyMap<string, string>): Processed {
  const rule = [...rules].filter((r) => r.event_type === event.type).sort((a, b) => b.version - a.version)[0];
  if (!rule) return { action: "ignore", reason: `no active accounting rule for ${event.type}` };
  const gross = assertPaise(event.amount_paise, "amount");
  if (gross <= 0) return { action: "ignore", reason: "amount must be positive" };
  const id = (code: string) => { const v = accountIdByCode.get(code); if (!v) throw new Error(`rule ${event.type} v${rule.version} refers to unknown account ${code}`); return v; };
  const dim: Record<string, string> = {};
  if ("student_id" in event && event.student_id) dim.student_id = event.student_id;
  if ("class_id" in event && event.class_id) dim.class_id = event.class_id;

  const secondaries = rule.secondary_rules_json.map((s) => ({ ...s, amount: Number((event as unknown as Record<string, unknown>)[s.amount_field] ?? 0) })).filter((s) => s.amount > 0);
  const secondaryDebit = secondaries.filter((s) => s.side === "debit").reduce((n, s) => n + assertPaise(s.amount, "secondary amount"), 0);
  const secondaryCredit = secondaries.filter((s) => s.side === "credit").reduce((n, s) => n + assertPaise(s.amount, "secondary amount"), 0);
  // the primary debit is what remains after the secondary debits, so the entry balances by construction
  const primaryDebit = gross - secondaryDebit, primaryCredit = gross - secondaryCredit;
  if (primaryDebit < 0 || primaryCredit < 0) return { action: "ignore", reason: "secondary amounts exceed the gross amount" };

  const debitCode = event.type === "gateway.settlement_received" && event.bank_account_code ? event.bank_account_code : rule.debit_account_code;
  const lines: JournalDraft["lines"] = [];
  if (primaryDebit > 0) lines.push({ account_id: id(debitCode), debit_paise: primaryDebit, credit_paise: 0, dimension_json: dim });
  for (const s of secondaries) lines.push({ account_id: id(s.account_code), debit_paise: s.side === "debit" ? s.amount : 0, credit_paise: s.side === "credit" ? s.amount : 0, dimension_json: {} });
  if (primaryCredit > 0) lines.push({ account_id: id(rule.credit_account_code), debit_paise: 0, credit_paise: primaryCredit, dimension_json: dim });
  const d = lines.reduce((n, l) => n + l.debit_paise, 0), c = lines.reduce((n, l) => n + l.credit_paise, 0);
  if (d !== c) return { action: "ignore", reason: "rule produces an unbalanced entry" };
  return {
    action: "post",
    journal: { entry_date: event.entry_date, source_type: SOURCE[event.type], source_id: event.source_id, idempotency_key: `${event.type}:${event.source_id}`, narration: `${event.type} ${event.source_id}`, rule_version_id: rule.id, lines },
  };
}

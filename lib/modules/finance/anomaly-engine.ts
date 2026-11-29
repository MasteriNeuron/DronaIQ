import { diffDays } from "./forecast-engine";
import { evaluateBudgetAvailability, type BudgetLineFigures } from "./budgets-engine";
import { formatRupees } from "./money";

export type RuleCode = "duplicate_invoice_pattern" | "budget_overrun" | "vendor_price_spike" | "large_refund" | "settlement_variance" | "unusual_posting_hour";
export interface Anomaly { rule_code: RuleCode; rule_version: "v1"; severity: "info" | "warning" | "high"; source_type: string; source_id: string; explanation: string; evidence_json: Record<string, unknown> }
const NOTE = " This is a prompt for review, not a finding of wrongdoing, and it may be entirely valid.";
const rs = (p: number) => `Rs ${formatRupees(p)}`;

export const PRICE_SPIKE_BPS = 1_500;
export const DUPLICATE_WINDOW_DAYS = 7;
export const LARGE_REFUND_PAISE = 2_500_000;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2); };

/** Unit price more than 15% above the vendor's own median for the same item code. Needs at least three earlier prices. */
export function detectVendorPriceSpike(i: { po_id: string; item_code: string | null; item_name?: string; unit_price_paise: number; history_paise: readonly number[]; thresholdBps?: number }): Anomaly | null {
  if (!i.item_code || i.history_paise.length < 3) return null;
  const med = median([...i.history_paise]), limit = med + Math.round((med * (i.thresholdBps ?? PRICE_SPIKE_BPS)) / 10_000);
  if (i.unit_price_paise <= limit) return null;
  const overBps = med > 0 ? Math.round(((i.unit_price_paise - med) * 10_000) / med) : 0;
  return { rule_code: "vendor_price_spike", rule_version: "v1", severity: overBps >= 3_000 ? "high" : "warning", source_type: "purchase_order", source_id: i.po_id,
    explanation: `${i.item_name ?? i.item_code} is priced at ${rs(i.unit_price_paise)}, ${(overBps / 100).toFixed(1)}% above this vendor's usual ${rs(med)}.${NOTE}`,
    evidence_json: { item_code: i.item_code, unit_price_paise: i.unit_price_paise, median_paise: med, over_by_bps: overBps, history_points: i.history_paise.length } };
}

/** Same vendor, same total, within 7 days, but a different invoice number. */
export function detectDuplicateInvoicePattern(inv: { id: string; vendor_id?: string; invoice_no: string; invoice_date: string; total_paise: number },
  others: ReadonlyArray<{ id: string; invoice_no: string; invoice_date: string; total_paise: number }>): Anomaly | null {
  const twin = others.find((o) => o.id !== inv.id && o.total_paise === inv.total_paise && o.invoice_no.trim().toLowerCase() !== inv.invoice_no.trim().toLowerCase() && Math.abs(diffDays(o.invoice_date, inv.invoice_date)) <= DUPLICATE_WINDOW_DAYS);
  if (!twin) return null;
  return { rule_code: "duplicate_invoice_pattern", rule_version: "v1", severity: "warning", source_type: "vendor_invoice", source_id: inv.id,
    explanation: `Invoice ${inv.invoice_no} has the same amount (${rs(inv.total_paise)}) as invoice ${twin.invoice_no} from the same vendor ${Math.abs(diffDays(twin.invoice_date, inv.invoice_date))} day(s) apart.${NOTE}`,
    evidence_json: { invoice_no: inv.invoice_no, matching_invoice_id: twin.id, matching_invoice_no: twin.invoice_no, total_paise: inv.total_paise } };
}

/** Spending or ordering that pushes a budget line past 100% of its revised amount. */
export function detectBudgetOverrun(i: { source_type: string; source_id: string; label: string; line: BudgetLineFigures; additional_paise: number }): Anomaly | null {
  const check = evaluateBudgetAvailability(i.line, i.additional_paise);
  if (check.within_budget) return null;
  const used = i.line.committed_paise + i.line.actual_spent_paise + i.additional_paise, overBps = Math.round(((used - i.line.revised_paise) * 10_000) / Math.max(i.line.revised_paise, 1));
  return { rule_code: "budget_overrun", rule_version: "v1", severity: overBps >= 1_000 ? "high" : "warning", source_type: i.source_type, source_id: i.source_id,
    explanation: `${i.label} takes the budget line ${rs(check.shortfall_paise)} beyond its revised amount of ${rs(i.line.revised_paise)}.${NOTE}`,
    evidence_json: { revised_paise: i.line.revised_paise, committed_paise: i.line.committed_paise, actual_spent_paise: i.line.actual_spent_paise, additional_paise: i.additional_paise, shortfall_paise: check.shortfall_paise } };
}

export function detectLargeRefund(r: { id: string; amount_paise: number }, thresholdPaise = LARGE_REFUND_PAISE): Anomaly | null {
  if (r.amount_paise <= thresholdPaise) return null;
  return { rule_code: "large_refund", rule_version: "v1", severity: r.amount_paise >= thresholdPaise * 4 ? "high" : "warning", source_type: "payment_refund", source_id: r.id,
    explanation: `A refund of ${rs(r.amount_paise)} is above the review threshold of ${rs(thresholdPaise)}.${NOTE}`, evidence_json: { amount_paise: r.amount_paise, threshold_paise: thresholdPaise } };
}

export function detectSettlementVariance(m: { id: string; variance_paise: number; gross_paise: number }): Anomaly | null {
  if (m.variance_paise === 0) return null;
  const abs = Math.abs(m.variance_paise);
  return { rule_code: "settlement_variance", rule_version: "v1", severity: abs >= 100_000 ? "high" : "warning", source_type: "reconciliation_match", source_id: m.id,
    explanation: `A gateway settlement was accepted with a difference of ${rs(abs)} (${m.variance_paise > 0 ? "received less than expected" : "received more than expected"}).${NOTE}`,
    evidence_json: { variance_paise: m.variance_paise, gross_paise: m.gross_paise } };
}

/** Manual postings made between 23:00 and 05:00 India time. Information only. */
export function detectUnusualPostingHour(e: { id: string; entry_no: string; posted_at: string }): Anomaly | null {
  const h = new Date(new Date(e.posted_at).getTime() + 330 * 60_000).getUTCHours();
  if (!(h >= 23 || h < 5)) return null;
  return { rule_code: "unusual_posting_hour", rule_version: "v1", severity: "info", source_type: "journal_entry", source_id: e.id,
    explanation: `Journal entry ${e.entry_no} was posted at ${String(h).padStart(2, "0")}:xx India time, outside usual working hours.${NOTE}`, evidence_json: { entry_no: e.entry_no, hour_ist: h } };
}

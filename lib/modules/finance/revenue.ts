import { bps, pctFromBps } from "./money";

export interface InvoiceRow {
  invoice_id: string; student_id: string; class_id: string | null; class_name: string | null; due_date: string;
  gross_paise: number; discount_paise: number; late_fee_paise: number; paid_paise: number; balance_paise: number; status?: string;
}
export type AgingBucket = "current" | "0-30" | "31-60" | "61-90" | "90+";
export const BUCKETS: readonly AgingBucket[] = ["current", "0-30", "31-60", "61-90", "90+"];

const DAY = 86_400_000;
export const daysPastDue = (due: string, asOf: string): number => Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / DAY);
export function bucketFor(days: number): AgingBucket { return days < 0 ? "current" : days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+"; }

export function computeRevenueAnalytics(i: { invoices: readonly InvoiceRow[]; as_of: string; orders: { total: number; failed: number }; refunds_processed_paise: number }) {
  const live = i.invoices.filter((x) => x.status !== "void");
  const demand = (x: InvoiceRow) => x.gross_paise - x.discount_paise + x.late_fee_paise;
  const total_demand_paise = live.reduce((s, x) => s + demand(x), 0);
  const total_collected_paise = live.reduce((s, x) => s + x.paid_paise, 0);
  const total_pending_paise = live.reduce((s, x) => s + x.balance_paise, 0);
  const classes = new Map<string, { class_id: string | null; class_name: string; demand_paise: number; collected_paise: number }>();
  for (const x of live) {
    const k = x.class_id ?? "none";
    const c = classes.get(k) ?? { class_id: x.class_id, class_name: x.class_name ?? "Unassigned", demand_paise: 0, collected_paise: 0 };
    c.demand_paise += demand(x); c.collected_paise += x.paid_paise; classes.set(k, c);
  }
  const aging = Object.fromEntries(BUCKETS.map((b) => [b, { invoices: 0, balance_paise: 0 }])) as Record<AgingBucket, { invoices: number; balance_paise: number }>;
  for (const x of live) if (x.balance_paise > 0) { const b = aging[bucketFor(daysPastDue(x.due_date, i.as_of))]; b.invoices += 1; b.balance_paise += x.balance_paise; }
  const failureBps = bps(i.orders.failed, i.orders.total);
  return {
    as_of: i.as_of, total_demand_paise, total_collected_paise, total_pending_paise,
    collection_rate_bps: bps(total_collected_paise, total_demand_paise), collection_rate_pct: pctFromBps(bps(total_collected_paise, total_demand_paise)),
    by_class: [...classes.values()].sort((a, b) => a.class_name.localeCompare(b.class_name)).map((c) => ({ ...c, pending_paise: c.demand_paise - c.collected_paise, collection_rate_bps: bps(c.collected_paise, c.demand_paise), collection_rate_pct: pctFromBps(bps(c.collected_paise, c.demand_paise)) })),
    aging,
    payments: { orders: i.orders.total, failed: i.orders.failed, failure_rate_bps: failureBps, failure_rate_pct: pctFromBps(failureBps) },
    refunds_processed_paise: i.refunds_processed_paise,
  };
}

export type CollectionClass = "payment_failed_retry" | "due_soon_friendly" | "overdue_policy" | "dispute_hold" | "unreconciled_investigate";
export interface AccountRecord { student_id: string; balance_paise: number; days_past_due: number; failed_orders_recent: number; has_dispute: boolean; unreconciled_payments: number }
export interface CollectionPolicy { friendly_window_days: number; overdue_after_days: number }
export const DEFAULT_POLICY: CollectionPolicy = { friendly_window_days: 7, overdue_after_days: 0 };

/**
 * One class per account with money owing. A disputed or unreconciled account is held back from reminders entirely,
 * because chasing someone who has already paid (or is contesting a charge) is the worst thing a school can do.
 */
export function classifyCollectionAccounts(records: readonly AccountRecord[], policy: CollectionPolicy = DEFAULT_POLICY) {
  return records.filter((r) => r.balance_paise > 0).map((r) => {
    let cls: CollectionClass | null;
    if (r.has_dispute) cls = "dispute_hold";
    else if (r.unreconciled_payments > 0) cls = "unreconciled_investigate";
    else if (r.failed_orders_recent > 0) cls = "payment_failed_retry";
    else if (r.days_past_due > policy.overdue_after_days) cls = "overdue_policy";
    else if (r.days_past_due >= -policy.friendly_window_days) cls = "due_soon_friendly";
    else cls = null;
    return { student_id: r.student_id, balance_paise: r.balance_paise, days_past_due: r.days_past_due, classification: cls, send_reminder: cls !== null && cls !== "dispute_hold" && cls !== "unreconciled_investigate" };
  });
}

/** Folds invoices and per-student payment signals into one record per student. */
export function buildAccountRecords(invoices: readonly InvoiceRow[], signals: ReadonlyArray<{ student_id: string; failed_recent: number; has_dispute: boolean; unreconciled: number }>, asOf: string): AccountRecord[] {
  const sig = new Map(signals.map((s) => [s.student_id, s]));
  const by = new Map<string, AccountRecord>();
  for (const x of invoices) {
    if (x.status === "void" || x.balance_paise <= 0) continue;
    const s = sig.get(x.student_id);
    const r = by.get(x.student_id) ?? { student_id: x.student_id, balance_paise: 0, days_past_due: -9999, failed_orders_recent: s?.failed_recent ?? 0, has_dispute: s?.has_dispute ?? false, unreconciled_payments: s?.unreconciled ?? 0 };
    r.balance_paise += x.balance_paise; r.days_past_due = Math.max(r.days_past_due, daysPastDue(x.due_date, asOf)); by.set(x.student_id, r);
  }
  return [...by.values()];
}

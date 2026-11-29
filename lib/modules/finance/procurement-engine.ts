import { bps } from "./money";

export interface PoLine { po_line_id: string; item_name?: string; item_code?: string | null; ordered_qty: number; unit_price_paise: number }
export interface InvoiceLine { po_line_id: string; billed_qty: number; unit_price_paise: number }
export interface QtyDiscrepancy { po_line_id: string; item_name?: string; ordered_qty: number; accepted_qty: number; billed_qty: number; excess_qty: number; variance_paise: number; reason: string }
export interface PriceDiscrepancy { po_line_id: string; item_name?: string; po_unit_price_paise: number; billed_unit_price_paise: number; billed_qty: number; variance_paise: number; reason: string }

/** Quantities have two decimals; compare them as whole hundredths so no float ever decides a payment. */
const hundredths = (q: number) => Math.round(q * 100);

/**
 * Compares what was ordered, what was physically accepted at the gate, and what the vendor billed.
 * A vendor may bill up to what was accepted (within tolerance) at the ordered price. Anything above is a discrepancy a person must resolve.
 */
export function runThreeWayMatch(i: { poLines: readonly PoLine[]; grnAcceptedByPoLine: Readonly<Record<string, number>>; invoiceLines: readonly InvoiceLine[]; toleranceBps?: number }) {
  const tol = i.toleranceBps ?? 0, byId = new Map(i.poLines.map((l) => [l.po_line_id, l]));
  const qty: QtyDiscrepancy[] = [], price: PriceDiscrepancy[] = [], unknown: string[] = [];
  for (const b of i.invoiceLines) {
    const po = byId.get(b.po_line_id);
    if (!po) { unknown.push(b.po_line_id); continue; }
    const accepted100 = hundredths(i.grnAcceptedByPoLine[b.po_line_id] ?? 0), billed100 = hundredths(b.billed_qty), ordered100 = hundredths(po.ordered_qty);
    const allowed100 = accepted100 + Math.floor((accepted100 * tol) / 10_000);
    if (billed100 > allowed100) {
      const excess100 = billed100 - accepted100;
      qty.push({
        po_line_id: b.po_line_id, item_name: po.item_name, ordered_qty: ordered100 / 100, accepted_qty: accepted100 / 100, billed_qty: billed100 / 100, excess_qty: excess100 / 100,
        variance_paise: Math.round((excess100 * po.unit_price_paise) / 100),
        reason: accepted100 === 0 ? "billed for goods that have not been received and accepted" : billed100 > ordered100 ? "billed more than was ordered" : "billed more than was accepted at receipt",
      });
    }
    const allowedPrice = po.unit_price_paise + Math.floor((po.unit_price_paise * tol) / 10_000);
    if (b.unit_price_paise > allowedPrice) {
      price.push({ po_line_id: b.po_line_id, item_name: po.item_name, po_unit_price_paise: po.unit_price_paise, billed_unit_price_paise: b.unit_price_paise, billed_qty: billed100 / 100, variance_paise: Math.round(((b.unit_price_paise - po.unit_price_paise) * billed100) / 100), reason: "billed price is above the ordered price" });
    }
  }
  const total_variance_paise = qty.reduce((s, d) => s + d.variance_paise, 0) + price.reduce((s, d) => s + d.variance_paise, 0);
  return { passed: qty.length === 0 && price.length === 0 && unknown.length === 0, qty_discrepancies: qty, price_discrepancies: price, unmatched_invoice_lines: unknown, total_variance_paise, tolerance_bps: tol };
}

export interface VendorPerfInput {
  pos: ReadonlyArray<{ id: string; expected_delivery_on: string | null }>;
  grns: ReadonlyArray<{ po_id: string; received_on: string; received_qty: number; accepted_qty: number }>;
  invoices: ReadonlyArray<{ match_status: string }>;
  price_points?: ReadonlyArray<{ item_code: string | null; date: string; unit_price_paise: number }>;
}

export function scoreVendorPerformance(i: VendorPerfInput) {
  // on time = the first receipt for an order arrived on or before the promised date
  const first = new Map<string, string>();
  for (const g of i.grns) { const cur = first.get(g.po_id); if (!cur || g.received_on < cur) first.set(g.po_id, g.received_on); }
  const dated = i.pos.filter((p) => p.expected_delivery_on && first.has(p.id));
  const onTime = dated.filter((p) => first.get(p.id)! <= p.expected_delivery_on!).length;
  const received = i.grns.reduce((s, g) => s + Math.round(g.received_qty * 100), 0), accepted = i.grns.reduce((s, g) => s + Math.round(g.accepted_qty * 100), 0);
  const judged = i.invoices.filter((x) => x.match_status !== "pending"), bad = judged.filter((x) => x.match_status === "discrepancy" || x.match_status === "override_approved" || x.match_status === "disputed").length;
  const byItem = new Map<string, Array<{ date: string; p: number }>>();
  for (const pp of i.price_points ?? []) { if (!pp.item_code) continue; const a = byItem.get(pp.item_code) ?? []; a.push({ date: pp.date, p: pp.unit_price_paise }); byItem.set(pp.item_code, a); }
  const trend = [...byItem.entries()].filter(([, a]) => a.length >= 2).map(([item_code, a]) => {
    a.sort((x, y) => x.date.localeCompare(y.date));
    const first_ = a[0]!.p, last = a[a.length - 1]!.p;
    return { item_code, first_unit_price_paise: first_, latest_unit_price_paise: last, change_bps: first_ > 0 ? Math.round(((last - first_) * 10_000) / first_) : 0, points: a.length };
  }).sort((x, y) => x.item_code.localeCompare(y.item_code));
  return {
    orders_measured: dated.length, on_time_delivery_rate_bps: bps(onTime, dated.length),
    acceptance_rate_bps: bps(accepted, received), invoices_judged: judged.length, invoice_discrepancy_rate_bps: bps(bad, judged.length),
    price_trend: trend, enough_data: dated.length >= 3 && judged.length >= 3,
  };
}

export interface StatementLine { id: string; txn_date: string; reference_no?: string | null; description: string; credit_paise: number; debit_paise: number }
export interface GatewayOrder { id: string; provider: string; provider_order_id: string; provider_payment_id?: string | null; amount_paise: number; reported_fee_paise?: number | null; reported_tax_paise?: number | null }
export interface FeePolicy { fee_bps: number; gst_bps_on_fee: number }
/** 0.50% gateway fee plus 18% GST on that fee: Rs 40,000 settles as Rs 39,764. */
export const DEFAULT_FEE_POLICY: FeePolicy = { fee_bps: 50, gst_bps_on_fee: 1800 };

export interface AutoMatch { line_id: string; order_id: string; mode: "auto_exact" | "auto_gateway_net"; gross_paise: number; settled_paise: number; fee_paise: number; tax_paise: number; variance_paise: 0 }
export interface ReconException { line_id: string; reason: string; variance_paise?: number; candidate_order_id?: string }

/** Integer-only: round(amount * bps / 10000). */
const portion = (amount: number, b: number) => Math.round((amount * b) / 10_000);

export function expectedCharges(o: GatewayOrder, p: FeePolicy): { fee_paise: number; tax_paise: number } {
  if (o.reported_fee_paise != null && o.reported_tax_paise != null) return { fee_paise: Number(o.reported_fee_paise), tax_paise: Number(o.reported_tax_paise) };
  const fee = portion(o.amount_paise, p.fee_bps);
  return { fee_paise: fee, tax_paise: portion(fee, p.gst_bps_on_fee) };
}

const mentions = (l: StatementLine, o: GatewayOrder) => {
  const hay = `${l.reference_no ?? ""} ${l.description}`.toLowerCase();
  return [o.provider_order_id, o.provider_payment_id].some((t) => !!t && hay.includes(String(t).toLowerCase()));
};

/**
 * Deterministic matcher. A line is matched only when the arithmetic is exact:
 *   bank credit == order amount                        (auto_exact)
 *   bank credit + gateway fee + tax == order amount    (auto_gateway_net)
 * Everything else, including every non-zero variance, becomes an exception for a person. Nothing is ever "close enough".
 */
export function matchStatementLines(lines: readonly StatementLine[], orders: readonly GatewayOrder[], policy: FeePolicy = DEFAULT_FEE_POLICY) {
  const matches: AutoMatch[] = [], exceptions: ReconException[] = [];
  const used = new Set<string>();
  const sorted = [...lines].sort((a, b) => a.txn_date.localeCompare(b.txn_date) || a.id.localeCompare(b.id));
  for (const l of sorted) {
    if (l.credit_paise <= 0) { exceptions.push({ line_id: l.id, reason: l.debit_paise > 0 ? "bank debit needs a person to classify it" : "line has no amount" }); continue; }
    const free = orders.filter((o) => !used.has(o.id));
    const named = free.filter((o) => mentions(l, o));
    const classify = (o: GatewayOrder) => {
      const { fee_paise, tax_paise } = expectedCharges(o, policy);
      if (l.credit_paise === o.amount_paise) return { mode: "auto_exact" as const, fee_paise: 0, tax_paise: 0 };
      if (l.credit_paise + fee_paise + tax_paise === o.amount_paise) return { mode: "auto_gateway_net" as const, fee_paise, tax_paise };
      return null;
    };
    let pick: GatewayOrder[];
    if (named.length > 0) pick = named;
    else pick = free.filter((o) => classify(o) !== null);
    if (pick.length === 0) { exceptions.push({ line_id: l.id, reason: "no captured gateway payment matches this credit" }); continue; }
    if (pick.length > 1) { exceptions.push({ line_id: l.id, reason: `ambiguous: ${pick.length} payments could match`, candidate_order_id: undefined }); continue; }
    const o = pick[0]!, c = classify(o);
    if (!c) {
      const { fee_paise, tax_paise } = expectedCharges(o, policy);
      exceptions.push({ line_id: l.id, reason: "settled amount does not equal the payment less expected charges", variance_paise: o.amount_paise - l.credit_paise - fee_paise - tax_paise, candidate_order_id: o.id });
      continue;
    }
    used.add(o.id);
    matches.push({ line_id: l.id, order_id: o.id, mode: c.mode, gross_paise: o.amount_paise, settled_paise: l.credit_paise, fee_paise: c.fee_paise, tax_paise: c.tax_paise, variance_paise: 0 });
  }
  return { matches, exceptions };
}

export interface VoucherLineInput {
  account_id: string;
  debit_paise: number;
  credit_paise: number;
}

/** Deterministic integer-paise tax/TDS calculation from basis points (100 bps = 1%). */
export function computeTaxPaise(baseAmountPaise: number, rateBps: number): number {
  if (baseAmountPaise <= 0 || rateBps <= 0) return 0;
  return Math.floor((baseAmountPaise * Math.min(rateBps, 10000)) / 10000);
}

/** Computes net voucher settlement amount: base + GST - TDS (integer paise). */
export function computeVoucherTotals(input: {
  baseAmountPaise: number;
  taxRateBps?: number;
  tdsRateBps?: number;
}): { base_amount_paise: number; tax_amount_paise: number; tds_amount_paise: number; net_amount_paise: number } {
  const tax = computeTaxPaise(input.baseAmountPaise, input.taxRateBps ?? 0);
  const tds = computeTaxPaise(input.baseAmountPaise, input.tdsRateBps ?? 0);
  const net = input.baseAmountPaise + tax - tds;
  if (net < 0) throw new Error("TDS exceeds base + tax amount");
  return {
    base_amount_paise: input.baseAmountPaise,
    tax_amount_paise: tax,
    tds_amount_paise: tds,
    net_amount_paise: net,
  };
}

/** Validates double-entry balance: >= 2 lines, positive total, debits === credits. */
export function validateBalancedLines(lines: ReadonlyArray<VoucherLineInput>): {
  valid: boolean;
  total_debit_paise: number;
  total_credit_paise: number;
  error?: string;
} {
  if (lines.length < 2) {
    return { valid: false, total_debit_paise: 0, total_credit_paise: 0, error: "At least two lines are required" };
  }
  let deb = 0;
  let cred = 0;
  for (const l of lines) {
    if (l.debit_paise < 0 || l.credit_paise < 0) {
      return { valid: false, total_debit_paise: deb, total_credit_paise: cred, error: "Negative line amount forbidden" };
    }
    if ((l.debit_paise > 0) === (l.credit_paise > 0)) {
      return { valid: false, total_debit_paise: deb, total_credit_paise: cred, error: "Each line must have exactly one positive side" };
    }
    deb += l.debit_paise;
    cred += l.credit_paise;
  }
  if (deb <= 0 || deb !== cred) {
    return { valid: false, total_debit_paise: deb, total_credit_paise: cred, error: `Unbalanced entry (debits ${deb} != credits ${cred})` };
  }
  return { valid: true, total_debit_paise: deb, total_credit_paise: cred };
}

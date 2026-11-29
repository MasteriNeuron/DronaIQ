import { assertPaise } from "./money";

export interface LedgerAccount { id: string; account_code: string; name: string; account_type: "asset" | "liability" | "equity" | "income" | "expense"; sub_type?: string; normal_balance: "debit" | "credit" }
export interface LedgerLine { entry_id?: string; entry_date?: string; account_id: string; debit_paise: number; credit_paise: number }

function totals(accounts: readonly LedgerAccount[], lines: readonly LedgerLine[]) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const sum = new Map<string, { d: number; c: number }>();
  for (const l of lines) {
    if (!byId.has(l.account_id)) throw new Error(`ledger line refers to an unknown account ${l.account_id}`);
    const d = assertPaise(l.debit_paise, "debit"), c = assertPaise(l.credit_paise, "credit");
    if (d < 0 || c < 0) throw new Error("amounts cannot be negative");
    const t = sum.get(l.account_id) ?? { d: 0, c: 0 };
    t.d += d; t.c += c; sum.set(l.account_id, t);
  }
  return { byId, sum };
}

/** Balance on the account's own side: a debit-normal account shows debits minus credits, a credit-normal one the reverse. */
const balance = (a: LedgerAccount, t: { d: number; c: number } | undefined) => (t ? (a.normal_balance === "debit" ? t.d - t.c : t.c - t.d) : 0);

export function computeTrialBalance(accounts: readonly LedgerAccount[], lines: readonly LedgerLine[]) {
  const { sum } = totals(accounts, lines);
  const rows = [...accounts].sort((x, y) => x.account_code.localeCompare(y.account_code)).map((a) => {
    const t = sum.get(a.id) ?? { d: 0, c: 0 };
    const net = t.d - t.c;
    return { account_id: a.id, account_code: a.account_code, name: a.name, account_type: a.account_type, debit_total_paise: t.d, credit_total_paise: t.c, closing_debit_paise: net > 0 ? net : 0, closing_credit_paise: net < 0 ? -net : 0 };
  }).filter((r) => r.debit_total_paise !== 0 || r.credit_total_paise !== 0);
  const sumOf = (k: "debit_total_paise" | "credit_total_paise" | "closing_debit_paise" | "closing_credit_paise") => rows.reduce((s, r) => s + r[k], 0);
  const out = { rows, total_debit_paise: sumOf("debit_total_paise"), total_credit_paise: sumOf("credit_total_paise"), total_closing_debit_paise: sumOf("closing_debit_paise"), total_closing_credit_paise: sumOf("closing_credit_paise") };
  return { ...out, is_balanced: out.total_debit_paise === out.total_credit_paise && out.total_closing_debit_paise === out.total_closing_credit_paise };
}

const section = (accounts: readonly LedgerAccount[], sum: Map<string, { d: number; c: number }>, type: LedgerAccount["account_type"]) => {
  const rows = accounts.filter((a) => a.account_type === type).sort((x, y) => x.account_code.localeCompare(y.account_code))
    .map((a) => ({ account_id: a.id, account_code: a.account_code, name: a.name, amount_paise: balance(a, sum.get(a.id)) })).filter((r) => r.amount_paise !== 0);
  return { rows, total_paise: rows.reduce((s, r) => s + r.amount_paise, 0) };
};

export function computeIncomeAndExpenditure(accounts: readonly LedgerAccount[], lines: readonly LedgerLine[]) {
  const { sum } = totals(accounts, lines);
  const income = section(accounts, sum, "income"), expenditure = section(accounts, sum, "expense");
  return { income, expenditure, total_income_paise: income.total_paise, total_expenditure_paise: expenditure.total_paise, net_surplus_or_deficit_paise: income.total_paise - expenditure.total_paise };
}

export function computeBalanceSheet(accounts: readonly LedgerAccount[], lines: readonly LedgerLine[]) {
  const { sum } = totals(accounts, lines);
  const assets = section(accounts, sum, "asset"), liabilities = section(accounts, sum, "liability"), equity = section(accounts, sum, "equity");
  const surplus = computeIncomeAndExpenditure(accounts, lines).net_surplus_or_deficit_paise;
  const total_assets_paise = assets.total_paise;
  const total_liabilities_and_equity_paise = liabilities.total_paise + equity.total_paise + surplus;
  return {
    assets, liabilities, equity, current_period_surplus_paise: surplus, total_assets_paise, total_liabilities_and_equity_paise,
    is_balanced: total_assets_paise === total_liabilities_and_equity_paise,
  };
}

export type CashFlowCategory = "operating" | "investing" | "financing";
const CASH_SUBTYPES = new Set(["bank", "upi_clearing"]);

/** Cash movements per entry, classified by what the other side of the entry is. Moves between two cash accounts net to nothing and are skipped. */
export function computeCashFlowSummary(accounts: readonly LedgerAccount[], lines: readonly LedgerLine[]) {
  const { byId } = totals(accounts, lines);
  const entries = new Map<string, LedgerLine[]>();
  lines.forEach((l, i) => { const k = l.entry_id ?? `__${i}`; const g = entries.get(k); if (g) g.push(l); else entries.set(k, [l]); });
  const empty = () => ({ inflow_paise: 0, outflow_paise: 0, net_paise: 0 });
  const cat: Record<CashFlowCategory, ReturnType<typeof empty>> = { operating: empty(), investing: empty(), financing: empty() };
  let uncategorised = 0;
  for (const group of entries.values()) {
    const cashNet = group.reduce((s, l) => s + (CASH_SUBTYPES.has(byId.get(l.account_id)!.sub_type ?? "") ? l.debit_paise - l.credit_paise : 0), 0);
    if (cashNet === 0) continue;
    const others = group.filter((l) => !CASH_SUBTYPES.has(byId.get(l.account_id)!.sub_type ?? ""));
    const classify = (acc: LedgerAccount): CashFlowCategory => {
      if (acc.account_type === "income" || acc.account_type === "expense") return "operating";
      if (acc.sub_type === "deposit" || acc.account_type === "equity") return "financing";
      if (acc.account_type === "asset" && acc.sub_type !== "receivable") return "investing";
      return "operating";
    };
    // the largest counter-line decides the category of the whole entry
    const lead = [...others].sort((x, y) => (y.debit_paise + y.credit_paise) - (x.debit_paise + x.credit_paise))[0];
    const c = lead ? classify(byId.get(lead.account_id)!) : (uncategorised += 1, "operating" as CashFlowCategory);
    if (cashNet > 0) cat[c].inflow_paise += cashNet; else cat[c].outflow_paise += -cashNet;
    cat[c].net_paise += cashNet;
  }
  const net_change_in_cash_paise = cat.operating.net_paise + cat.investing.net_paise + cat.financing.net_paise;
  return { ...cat, net_change_in_cash_paise, uncategorised_entries: uncategorised };
}

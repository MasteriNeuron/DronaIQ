import { describe, expect, it } from "vitest";
import { computeTrialBalance, computeIncomeAndExpenditure, computeBalanceSheet, computeCashFlowSummary, type LedgerAccount, type LedgerLine } from "@/lib/modules/finance/statements";
import { buildDefaultIndianSchoolCOA, CODES } from "@/lib/modules/finance/coa-seed";
import { computeRevenueAnalytics, classifyCollectionAccounts, buildAccountRecords, bucketFor, daysPastDue, type InvoiceRow } from "@/lib/modules/finance/revenue";
import { matchStatementLines, expectedCharges, DEFAULT_FEE_POLICY } from "@/lib/modules/finance/reconciliation";
import { processFinanceEvent, type RuleVersion } from "@/lib/modules/finance/event-processor";
import { rupeesToPaise, formatRupees, MoneyError } from "@/lib/modules/finance/money";
import { parseStatementCsv, journalInput, importInput } from "@/lib/modules/finance/service";
import { toCsv } from "@/lib/modules/bulk-import/csv";
import { can } from "@/lib/auth/rbac";

const seed = buildDefaultIndianSchoolCOA();
const accounts: LedgerAccount[] = seed.accounts.map((a) => ({ id: `id-${a.account_code}`, account_code: a.account_code, name: a.name, account_type: a.account_type, sub_type: a.sub_type, normal_balance: a.normal_balance }));
const id = (code: string) => `id-${code}`;
let n = 0;
const entry = (lines: Array<[string, number, number]>): LedgerLine[] => { n += 1; return lines.map(([c, d, cr]) => ({ entry_id: `e${n}`, account_id: id(c), debit_paise: d, credit_paise: cr })); };

// corpus 10,00,000; fee demand 5,00,000; collected 3,50,000 (net 3,49,174 to bank after charges); salaries 1,20,000 paid
const ledger: LedgerLine[] = [
  ...entry([[CODES.bank, 100_000_000, 0], ["3100", 0, 100_000_000]]),
  ...entry([[CODES.feesReceivable, 50_000_000, 0], [CODES.tuitionIncome, 0, 50_000_000]]),
  ...entry([[CODES.gatewayClearing, 35_000_000, 0], [CODES.feesReceivable, 0, 35_000_000]]),
  ...entry([[CODES.bank, 34_917_400, 0], [CODES.gatewayCharges, 70_000, 0], [CODES.gstOnGatewayCharges, 12_600, 0], [CODES.gatewayClearing, 0, 35_000_000]]),
  ...entry([[CODES.salaries, 12_000_000, 0], [CODES.bank, 0, 12_000_000]]),
  ...entry([[CODES.bank, 5_000_000, 0], ["2150", 0, 5_000_000]]),
];

describe("default chart of accounts", () => {
  it("has unique codes, valid parents, sound normal balances, and every rule points at a real account", () => {
    const codes = seed.accounts.map((a) => a.account_code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const a of seed.accounts) {
      if (a.parent_code) expect(codes).toContain(a.parent_code);
      expect(a.normal_balance).toBe(a.account_type === "asset" || a.account_type === "expense" ? "debit" : "credit");
    }
    for (const r of seed.rules) { expect(codes).toContain(r.debit_account_code); expect(codes).toContain(r.credit_account_code); for (const s of r.secondary_rules_json) expect(codes).toContain(s.account_code); }
    expect(seed.accounts.some((a) => a.sub_type === "unearned_revenue")).toBe(true);
    expect(seed.accounts.some((a) => a.sub_type === "deposit")).toBe(true);
    expect(seed.rules.map((r) => r.event_type).sort()).toEqual(["fee.advance_received", "fee.demand_raised", "fee.payment_captured", "fee.refund_processed", "gateway.settlement_received", "payroll.approved"]);
  });
});

describe("financial statements, in integer paise", () => {
  it("trial balance balances and reports account totals", () => {
    const tb = computeTrialBalance(accounts, ledger);
    expect(tb.is_balanced).toBe(true);
    expect(tb.total_debit_paise).toBe(tb.total_credit_paise);
    const bank = tb.rows.find((r) => r.account_code === CODES.bank)!;
    expect(bank).toMatchObject({ debit_total_paise: 139_917_400, credit_total_paise: 12_000_000, closing_debit_paise: 127_917_400, closing_credit_paise: 0 });
    expect(tb.rows.every((r) => Number.isInteger(r.debit_total_paise) && Number.isInteger(r.credit_total_paise))).toBe(true);
  });
  it("income and expenditure gives the surplus", () => {
    const ie = computeIncomeAndExpenditure(accounts, ledger);
    expect(ie.total_income_paise).toBe(50_000_000);
    expect(ie.total_expenditure_paise).toBe(12_000_000 + 70_000 + 12_600);
    expect(ie.net_surplus_or_deficit_paise).toBe(50_000_000 - 12_082_600);
  });
  it("balance sheet: assets === liabilities + equity + surplus", () => {
    const bs = computeBalanceSheet(accounts, ledger);
    expect(bs.is_balanced).toBe(true);
    expect(bs.total_assets_paise).toBe(bs.total_liabilities_and_equity_paise);
    expect(bs.total_assets_paise).toBe(127_917_400 + 15_000_000);
    expect(bs.liabilities.rows.find((r) => r.account_code === "2150")?.amount_paise).toBe(5_000_000);
    expect(bs.current_period_surplus_paise).toBe(computeIncomeAndExpenditure(accounts, ledger).net_surplus_or_deficit_paise);
  });
  it("a deficit year still balances", () => {
    const l = [...entry([[CODES.bank, 1_000_000, 0], ["3100", 0, 1_000_000]]), ...entry([[CODES.salaries, 400_000, 0], [CODES.bank, 0, 400_000]])];
    const bs = computeBalanceSheet(accounts, l);
    expect(bs.current_period_surplus_paise).toBe(-400_000);
    expect(bs.is_balanced).toBe(true);
  });
  it("an unbalanced ledger is caught", () => {
    expect(computeTrialBalance(accounts, [{ account_id: id(CODES.bank), debit_paise: 100, credit_paise: 0 }]).is_balanced).toBe(false);
    expect(() => computeTrialBalance(accounts, [{ account_id: "nope", debit_paise: 1, credit_paise: 0 }])).toThrow(/unknown account/);
    expect(() => computeTrialBalance(accounts, [{ account_id: id(CODES.bank), debit_paise: 1.5, credit_paise: 0 }])).toThrow(MoneyError);
  });
  it("cash flow classifies operating, financing and ignores moves between cash accounts", () => {
    const cf = computeCashFlowSummary(accounts, [...ledger, ...entry([[CODES.bank, 1_000, 0], [CODES.gatewayClearing, 0, 1_000]])]);
    expect(cf.financing.net_paise).toBe(100_000_000 + 5_000_000);
    expect(cf.operating.net_paise).toBe(35_000_000 - 82_600 - 12_000_000);
    expect(cf.operating.outflow_paise).toBe(12_082_600);
    expect(cf.net_change_in_cash_paise).toBe(cf.operating.net_paise + cf.investing.net_paise + cf.financing.net_paise);
  });
});

describe("event to journal adapter", () => {
  const codeToId = new Map(accounts.map((a) => [a.account_code, a.id]));
  const rules: RuleVersion[] = seed.rules.map((r, i) => ({ id: `rule-${i}`, version: 1, ...r }));
  it("builds a balanced settlement journal with fee and GST split, keyed idempotently", () => {
    const p = processFinanceEvent({ type: "gateway.settlement_received", source_id: "line-1", amount_paise: 4_000_000, gateway_fee_paise: 20_000, tax_paise: 3_600, entry_date: "2026-12-01", bank_account_code: CODES.bank }, rules, codeToId);
    if (p.action !== "post") throw new Error("expected a journal");
    const d = p.journal.lines.reduce((s, l) => s + l.debit_paise, 0), c = p.journal.lines.reduce((s, l) => s + l.credit_paise, 0);
    expect(d).toBe(4_000_000); expect(c).toBe(4_000_000);
    expect(p.journal.lines.find((l) => l.account_id === id(CODES.bank))?.debit_paise).toBe(3_976_400);
    expect(p.journal.idempotency_key).toBe("gateway.settlement_received:line-1");
    expect(p.journal.source_type).toBe("gateway_settlement");
  });
  it("handles simple events and refuses what it cannot post", () => {
    const pay = processFinanceEvent({ type: "fee.payment_captured", source_id: "p1", amount_paise: 50_000, entry_date: "2026-12-01", student_id: "s1" }, rules, codeToId);
    if (pay.action !== "post") throw new Error("expected a journal");
    expect(pay.journal.lines).toHaveLength(2); expect(pay.journal.lines[0]!.dimension_json).toEqual({ student_id: "s1" });
    expect(processFinanceEvent({ type: "fee.payment_captured", source_id: "p", amount_paise: 0, entry_date: "2026-12-01" }, rules, codeToId).action).toBe("ignore");
    expect(processFinanceEvent({ type: "payroll.approved", source_id: "x", amount_paise: 100, entry_date: "2026-12-01" }, [], codeToId)).toMatchObject({ action: "ignore" });
    expect(processFinanceEvent({ type: "gateway.settlement_received", source_id: "x", amount_paise: 100, gateway_fee_paise: 90, tax_paise: 20, entry_date: "2026-12-01" }, rules, codeToId)).toMatchObject({ action: "ignore" });
    expect(() => processFinanceEvent({ type: "fee.demand_raised", source_id: "x", amount_paise: 10.5, entry_date: "2026-12-01" }, rules, codeToId)).toThrow(MoneyError);
  });
});

describe("revenue and collection intelligence", () => {
  const inv = (o: Partial<InvoiceRow>): InvoiceRow => ({ invoice_id: "i", student_id: "s", class_id: "c1", class_name: "Class 1", due_date: "2026-11-01", gross_paise: 100_000, discount_paise: 0, late_fee_paise: 0, paid_paise: 0, balance_paise: 100_000, status: "open", ...o });
  it("computes demand, collection, class rates, aging and failure rate without drift", () => {
    const a = computeRevenueAnalytics({
      as_of: "2026-12-01", orders: { total: 8, failed: 1 }, refunds_processed_paise: 5_000,
      invoices: [inv({ invoice_id: "1", paid_paise: 100_000, balance_paise: 0, status: "paid" }), inv({ invoice_id: "2", class_id: "c2", class_name: "Class 2", due_date: "2026-09-01", gross_paise: 300_000, discount_paise: 50_000, late_fee_paise: 10_000, paid_paise: 60_000, balance_paise: 200_000, status: "partial" }),
        inv({ invoice_id: "3", due_date: "2026-12-20", balance_paise: 100_000 }), inv({ invoice_id: "4", status: "void", gross_paise: 999_999, balance_paise: 0 })],
    });
    expect(a.total_demand_paise).toBe(100_000 + 260_000 + 100_000);
    expect(a.total_collected_paise).toBe(160_000); expect(a.total_pending_paise).toBe(300_000);
    expect(a.collection_rate_bps).toBe(3478); expect(a.by_class.map((c) => [c.class_name, c.collection_rate_bps])).toEqual([["Class 1", 5000], ["Class 2", 2308]]);
    expect(a.aging["90+"]).toEqual({ invoices: 1, balance_paise: 200_000 }); expect(a.aging.current).toEqual({ invoices: 1, balance_paise: 100_000 });
    expect(a.payments.failure_rate_bps).toBe(1250); expect(a.refunds_processed_paise).toBe(5_000);
  });
  it("buckets by days past due", () => {
    expect([-1, 0, 30, 31, 60, 61, 90, 91].map(bucketFor)).toEqual(["current", "0-30", "0-30", "31-60", "31-60", "61-90", "61-90", "90+"]);
    expect(daysPastDue("2026-11-01", "2026-12-01")).toBe(30);
  });
  it("never sends reminders to disputed or unreconciled accounts", () => {
    const base = { balance_paise: 10_000, days_past_due: 45, failed_orders_recent: 0, has_dispute: false, unreconciled_payments: 0 };
    const out = classifyCollectionAccounts([
      { student_id: "disputed", ...base, has_dispute: true, failed_orders_recent: 2 }, { student_id: "unrec", ...base, unreconciled_payments: 1 },
      { student_id: "failed", ...base, failed_orders_recent: 1 }, { student_id: "overdue", ...base }, { student_id: "soon", ...base, days_past_due: -3 },
      { student_id: "later", ...base, days_past_due: -30 }, { student_id: "paid", ...base, balance_paise: 0 },
    ]);
    const by = Object.fromEntries(out.map((o) => [o.student_id, o]));
    expect(by.disputed).toMatchObject({ classification: "dispute_hold", send_reminder: false });
    expect(by.unrec).toMatchObject({ classification: "unreconciled_investigate", send_reminder: false });
    expect(by.failed).toMatchObject({ classification: "payment_failed_retry", send_reminder: true });
    expect(by.overdue).toMatchObject({ classification: "overdue_policy", send_reminder: true });
    expect(by.soon).toMatchObject({ classification: "due_soon_friendly", send_reminder: true });
    expect(by.later).toMatchObject({ classification: null, send_reminder: false });
    expect(by.paid).toBeUndefined();
  });
  it("folds invoices and signals into one record per student", () => {
    const recs = buildAccountRecords([inv({ student_id: "a", due_date: "2026-11-01" }), inv({ student_id: "a", invoice_id: "2", due_date: "2026-10-01" }), inv({ student_id: "b", balance_paise: 0 })], [{ student_id: "a", failed_recent: 1, has_dispute: false, unreconciled: 0 }], "2026-12-01");
    expect(recs).toEqual([{ student_id: "a", balance_paise: 200_000, days_past_due: 61, failed_orders_recent: 1, has_dispute: false, unreconciled_payments: 0 }]);
  });
});

describe("gateway reconciliation", () => {
  const order = (o: Partial<{ id: string; amount_paise: number; provider_order_id: string }> = {}) => ({ id: "o1", provider: "razorpay", provider_order_id: "order_A", provider_payment_id: "pay_A", amount_paise: 4_000_000, ...o });
  const line = (o: Partial<{ id: string; credit_paise: number; description: string; reference_no: string }> = {}) => ({ id: "l1", txn_date: "2026-12-02", reference_no: null as string | null, description: "RAZORPAY SETTLEMENT", credit_paise: 3_976_400, debit_paise: 0, ...o });
  it("charges: 0.50% fee plus 18% GST is Rs 236 on Rs 40,000", () => { expect(expectedCharges(order(), DEFAULT_FEE_POLICY)).toEqual({ fee_paise: 20_000, tax_paise: 3_600 }); });
  it("matches a net settlement: 39,764 + 236 = 40,000", () => {
    const r = matchStatementLines([line()], [order()]);
    expect(r.exceptions).toEqual([]);
    expect(r.matches).toEqual([{ line_id: "l1", order_id: "o1", mode: "auto_gateway_net", gross_paise: 4_000_000, settled_paise: 3_976_400, fee_paise: 20_000, tax_paise: 3_600, variance_paise: 0 }]);
  });
  it("matches an exact credit", () => {
    const r = matchStatementLines([line({ credit_paise: 4_000_000 })], [order()]);
    expect(r.matches[0]).toMatchObject({ mode: "auto_exact", fee_paise: 0, tax_paise: 0, settled_paise: 4_000_000 });
  });
  it("routes 39,500 to an exception with the variance, never a match", () => {
    const r = matchStatementLines([line({ credit_paise: 3_950_000, reference_no: "pay_A" })], [order()]);
    expect(r.matches).toEqual([]);
    expect(r.exceptions).toEqual([{ line_id: "l1", reason: expect.stringContaining("does not equal"), variance_paise: 26_400, candidate_order_id: "o1" }]);
    expect(matchStatementLines([line({ credit_paise: 3_950_000 })], [order()]).exceptions[0]!.reason).toMatch(/no captured gateway payment/);
  });
  it("sends debits, unknown credits and ambiguous matches to exceptions, and uses each payment once", () => {
    expect(matchStatementLines([{ ...line(), credit_paise: 0, debit_paise: 5_000 }], [order()]).exceptions[0]!.reason).toMatch(/debit/);
    expect(matchStatementLines([line({ credit_paise: 12_345 })], [order()]).exceptions).toHaveLength(1);
    const two = matchStatementLines([line()], [order({ id: "o1", provider_order_id: "x1" }), order({ id: "o2", provider_order_id: "x2" })].map((o) => ({ ...o, provider_payment_id: null })));
    expect(two.matches).toEqual([]); expect(two.exceptions[0]!.reason).toMatch(/ambiguous/);
    const twice = matchStatementLines([line({ id: "l1" }), line({ id: "l2" })], [order()]);
    expect(twice.matches).toHaveLength(1); expect(twice.exceptions).toHaveLength(1);
    const named = matchStatementLines([line({ description: "UTR for order_B" })], [order({ id: "o1", provider_order_id: "order_A" }), order({ id: "o2", provider_order_id: "order_B" })]);
    expect(named.matches[0]!.order_id).toBe("o2");
  });
  it("prefers gateway-reported charges over the policy estimate", () => {
    const r = matchStatementLines([line({ credit_paise: 3_980_000 })], [{ ...order(), reported_fee_paise: 16_949, reported_tax_paise: 3_051 }]);
    expect(r.matches[0]).toMatchObject({ mode: "auto_gateway_net", fee_paise: 16_949, tax_paise: 3_051 });
  });
});

describe("amounts and inputs", () => {
  it("reads rupee strings exactly", () => {
    expect([rupeesToPaise("39764"), rupeesToPaise("39,764.50"), rupeesToPaise("₹ 0.05"), rupeesToPaise("12.3"), rupeesToPaise("-10.00")]).toEqual([3_976_400, 3_976_450, 5, 1_230, -1_000]);
    for (const bad of ["1.234", "abc", "1e5", "", "1,2,3.456"]) expect(() => rupeesToPaise(bad), bad).toThrow(MoneyError);
    expect(formatRupees(3_976_405)).toBe("39764.05");
  });
  it("parses a bank CSV and rejects bad rows", () => {
    const lines = parseStatementCsv("Date,Narration,Chq/Ref No,Withdrawal,Deposit,Balance\r\n02/12/2026,RAZORPAY SETTLEMENT,UTR123,,\"39,764.00\",\"1,00,039.00\"\r\n2026-12-03,NEFT OUT,,500.50,,\r\n");
    expect(lines).toEqual([
      { txn_date: "2026-12-02", value_date: undefined, reference_no: "UTR123", description: "RAZORPAY SETTLEMENT", credit_paise: 3_976_400, debit_paise: 0, running_balance_paise: 10_003_900 },
      { txn_date: "2026-12-03", value_date: undefined, reference_no: undefined, description: "NEFT OUT", credit_paise: 0, debit_paise: 50_050, running_balance_paise: undefined },
    ]);
    expect(() => parseStatementCsv("Date,Narration,Debit,Credit\r\n32-13-2026,x,,1")).toThrow(/unreadable date/);
    expect(() => parseStatementCsv("Date,Narration,Debit,Credit\r\n2026-12-01,x,,1.234")).toThrow(/valid rupee amount/);
    expect(() => parseStatementCsv("Foo,Bar\r\n1,2")).toThrow(/needs date/);
  });
  it("journal input must balance and each line is one-sided", () => {
    const l = (d: number, c: number) => ({ account_code: "1110", debit_paise: d, credit_paise: c });
    expect(journalInput.safeParse({ entry_date: "2026-12-01", narration: "x", lines: [l(100, 0), l(0, 100)] }).success).toBe(true);
    expect(journalInput.safeParse({ entry_date: "2026-12-01", narration: "x", lines: [l(100, 0), l(0, 99)] }).success).toBe(false);
    expect(journalInput.safeParse({ entry_date: "2026-12-01", narration: "x", lines: [l(100, 100), l(0, 0)] }).success).toBe(false);
    expect(journalInput.safeParse({ entry_date: "2026-12-01", narration: "x", lines: [{ debit_paise: 1.5, credit_paise: 0, account_code: "1" }, l(0, 1)] }).success).toBe(false);
    expect(journalInput.safeParse({ entry_date: "2026-12-01", narration: "x", source_type: "reversal", lines: [l(1, 0), l(0, 1)] }).success).toBe(false);
    expect(importInput.safeParse({ format: "csv", bank_account_id: "00000000-0000-4000-8000-000000000001", filename: "a.csv", content: "x" }).success).toBe(true);
  });
  it("CSV exports defuse formula injection", () => {
    const out = toCsv(["account_code", "narration"], [["1110", "=HYPERLINK(\"http://evil\")"], ["1120", "+cmd|' /C calc'!A0"], ["1130", "@SUM(1)"], ["1140", "-2+3"]]);
    for (const bad of ["=HYPERLINK", "+cmd", "@SUM", "-2+3"]) expect(out).not.toMatch(new RegExp(`(^|,|"|\\r\\n)${bad.replace(/[+]/g, "\\+")}`));
    expect(out).toContain("'=HYPERLINK");
  });
});

describe("finance permissions", () => {
  it("only the principal closes periods and reverses; the accountant works daily; everyone else has nothing", () => {
    for (const p of ["finance:period_close", "finance:journal_reverse"] as const) { expect(can("principal", p)).toBe(true); expect(can("super_admin", p)).toBe(true); expect(can("accountant", p), `accountant ${p}`).toBe(false); }
    for (const p of ["finance:coa_manage", "finance:journal_post", "finance:statements_read", "finance:reconcile", "finance:revenue_read"] as const) { expect(can("accountant", p)).toBe(true); expect(can("principal", p)).toBe(true); }
    for (const role of ["teacher", "parent", "student", "admin_staff", "trustee"]) for (const p of ["finance:coa_manage", "finance:journal_post", "finance:journal_reverse", "finance:period_close", "finance:statements_read", "finance:reconcile", "finance:revenue_read"] as const) expect(can(role, p), `${role} ${p}`).toBe(false);
  });
});

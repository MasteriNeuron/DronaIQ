import { describe, expect, it } from "vitest";
import { availablePaise, evaluateBudgetAvailability, computeBudgetVarianceReport } from "@/lib/modules/finance/budgets-engine";
import { runThreeWayMatch, scoreVendorPerformance } from "@/lib/modules/finance/procurement-engine";
import { buildCashFlowForecast, runFinancialScenario, addDays, type ForecastInputs } from "@/lib/modules/finance/forecast-engine";
import { detectVendorPriceSpike, detectDuplicateInvoicePattern, detectBudgetOverrun, detectLargeRefund, detectSettlementVariance, detectUnusualPostingHour } from "@/lib/modules/finance/anomaly-engine";
import { evaluatePurchaseAffordability } from "@/lib/modules/finance/decision-engine";
import { invoiceInput, grnInput, poInput, matchInput } from "@/lib/modules/finance/intelligence-service";
import { MoneyError } from "@/lib/modules/finance/money";
import { can } from "@/lib/auth/rbac";

describe("budget availability", () => {
  const line = { revised_paise: 10_000_000, committed_paise: 3_000_000, actual_spent_paise: 2_000_000, allocated_paise: 9_000_000 };
  it("is revised minus committed minus actual, never allocated minus paid", () => {
    expect(availablePaise(line)).toBe(5_000_000);
    expect(availablePaise({ ...line, revised_paise: 12_000_000 })).toBe(7_000_000);
    expect(() => availablePaise({ ...line, committed_paise: 10.5 })).toThrow(MoneyError);
  });
  it("detects a shortfall and demands approval or reallocation", () => {
    expect(evaluateBudgetAvailability(line, 5_000_000)).toMatchObject({ within_budget: true, shortfall_paise: 0, available_after_paise: 0, requires_approval_or_reallocation: false });
    expect(evaluateBudgetAvailability(line, 5_000_001)).toMatchObject({ within_budget: false, shortfall_paise: 1, requires_approval_or_reallocation: true });
    expect(evaluateBudgetAvailability({ ...line, actual_spent_paise: 8_000_000 }, 100)).toMatchObject({ available_paise: -1_000_000, shortfall_paise: 100 });
  });
  it("reports utilisation and threshold alerts", () => {
    const r = computeBudgetVarianceReport([
      { category_label: "Sports", revised_paise: 1_000_000, committed_paise: 300_000, actual_spent_paise: 200_000, alert_threshold_pct: 85 },
      { category_label: "Labs", revised_paise: 1_000_000, committed_paise: 400_000, actual_spent_paise: 450_000, alert_threshold_pct: 85 },
      { category_label: "Library", revised_paise: 1_000_000, committed_paise: 700_000, actual_spent_paise: 400_000, alert_threshold_pct: 85 },
    ]);
    expect(r.lines.map((l) => [l.category_label, l.utilization_pct, l.alert, l.available_paise])).toEqual([["Sports", 50, null, 500_000], ["Labs", 85, "threshold", 150_000], ["Library", 110, "overrun", -100_000]]);
    expect(r.totals).toMatchObject({ revised_paise: 3_000_000, committed_paise: 1_400_000, actual_spent_paise: 1_050_000, available_paise: 550_000 });
    expect(r.lines[0]!.actual_only_utilization_pct).toBe(20);
    expect(r.alerts.map((a) => a.category_label)).toEqual(["Labs", "Library"]);
  });
});

describe("3-way invoice matching", () => {
  const po = [{ po_line_id: "l1", item_name: "Chair", item_code: "CH-1", ordered_qty: 100, unit_price_paise: 150_000 }];
  it("passes when ordered, accepted and billed agree", () => {
    const r = runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 100 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 100, unit_price_paise: 150_000 }] });
    expect(r).toMatchObject({ passed: true, qty_discrepancies: [], price_discrepancies: [], total_variance_paise: 0 });
  });
  it("PO 100, GRN 95, invoice 100 fails with exactly 5 units, Rs 7,500", () => {
    const r = runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 100, unit_price_paise: 150_000 }] });
    expect(r.passed).toBe(false);
    expect(r.qty_discrepancies).toEqual([{ po_line_id: "l1", item_name: "Chair", ordered_qty: 100, accepted_qty: 95, billed_qty: 100, excess_qty: 5, variance_paise: 750_000, reason: "billed more than was accepted at receipt" }]);
    expect(r.total_variance_paise).toBe(750_000);
  });
  it("the corrected invoice for 95 passes", () => {
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 95, unit_price_paise: 150_000 }] }).passed).toBe(true);
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 90, unit_price_paise: 150_000 }] }).passed).toBe(true);
  });
  it("a price above the order fails, and goods never received cannot be billed", () => {
    const p = runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 95, unit_price_paise: 160_000 }] });
    expect(p.passed).toBe(false); expect(p.price_discrepancies[0]).toMatchObject({ po_unit_price_paise: 150_000, billed_unit_price_paise: 160_000, variance_paise: 950_000 }); expect(p.qty_discrepancies).toEqual([]);
    const none = runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: {}, invoiceLines: [{ po_line_id: "l1", billed_qty: 10, unit_price_paise: 150_000 }] });
    expect(none.qty_discrepancies[0]).toMatchObject({ reason: "billed for goods that have not been received and accepted", excess_qty: 10 });
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "ghost", billed_qty: 1, unit_price_paise: 1 }] })).toMatchObject({ passed: false, unmatched_invoice_lines: ["ghost"] });
  });
  it("tolerance is explicit and in basis points", () => {
    const inv = [{ po_line_id: "l1", billed_qty: 99, unit_price_paise: 150_000 }];
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: inv }).passed).toBe(false);
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: inv, toleranceBps: 500 }).passed).toBe(true);
    expect(runThreeWayMatch({ poLines: po, grnAcceptedByPoLine: { l1: 95 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 95, unit_price_paise: 157_000 }], toleranceBps: 500 }).passed).toBe(true);
    expect(runThreeWayMatch({ poLines: [{ ...po[0]!, ordered_qty: 2.5 }], grnAcceptedByPoLine: { l1: 2.5 }, invoiceLines: [{ po_line_id: "l1", billed_qty: 2.5, unit_price_paise: 150_000 }] }).passed).toBe(true);
  });
});

describe("vendor scorecard", () => {
  it("computes delivery, acceptance, invoice and price-trend figures", () => {
    const s = scoreVendorPerformance({
      pos: [{ id: "p1", expected_delivery_on: "2026-12-10" }, { id: "p2", expected_delivery_on: "2026-12-05" }, { id: "p3", expected_delivery_on: "2026-12-20" }, { id: "p4", expected_delivery_on: null }],
      grns: [{ po_id: "p1", received_on: "2026-12-09", received_qty: 100, accepted_qty: 95 }, { po_id: "p2", received_on: "2026-12-08", received_qty: 50, accepted_qty: 50 }, { po_id: "p3", received_on: "2026-12-20", received_qty: 10, accepted_qty: 10 }],
      invoices: [{ match_status: "matched" }, { match_status: "discrepancy" }, { match_status: "matched" }, { match_status: "pending" }],
      price_points: [{ item_code: "X", date: "2026-01-01", unit_price_paise: 1000 }, { item_code: "X", date: "2026-06-01", unit_price_paise: 1100 }, { item_code: "Y", date: "2026-01-01", unit_price_paise: 5 }, { item_code: null, date: "2026-01-01", unit_price_paise: 9 }],
    });
    expect(s).toMatchObject({ orders_measured: 3, on_time_delivery_rate_bps: 6667, acceptance_rate_bps: 9688, invoices_judged: 3, invoice_discrepancy_rate_bps: 3333, enough_data: true });
    expect(s.price_trend).toEqual([{ item_code: "X", first_unit_price_paise: 1000, latest_unit_price_paise: 1100, change_bps: 1000, points: 2 }]);
    expect(scoreVendorPerformance({ pos: [], grns: [], invoices: [] })).toMatchObject({ on_time_delivery_rate_bps: 0, acceptance_rate_bps: 0, enough_data: false });
  });
});

describe("anomaly rules", () => {
  it("flags a price spike over 15% of the vendor's own median, only with enough history", () => {
    const base = { po_id: "po", item_code: "CH-1", item_name: "Chair", history_paise: [1500, 1500, 1550, 1500] };
    expect(detectVendorPriceSpike({ ...base, unit_price_paise: 1725 })).toBeNull();
    expect(detectVendorPriceSpike({ ...base, unit_price_paise: 1800 })).toMatchObject({ rule_code: "vendor_price_spike", severity: "warning", source_id: "po", evidence_json: { median_paise: 1500, over_by_bps: 2000 } });
    expect(detectVendorPriceSpike({ ...base, unit_price_paise: 2000 })!.severity).toBe("high");
    expect(detectVendorPriceSpike({ ...base, history_paise: [1500, 1500], unit_price_paise: 9999 })).toBeNull();
    expect(detectVendorPriceSpike({ ...base, item_code: null, unit_price_paise: 9999 })).toBeNull();
    expect(detectVendorPriceSpike({ ...base, unit_price_paise: 1800 })!.explanation).toMatch(/not a finding of wrongdoing/);
  });
  it("flags the same vendor, same total, different number within seven days", () => {
    const inv = { id: "i1", invoice_no: "A-100", invoice_date: "2026-12-01", total_paise: 4_500_000 };
    const other = (o: object) => [{ id: "i2", invoice_no: "A-101", invoice_date: "2026-12-04", total_paise: 4_500_000, ...o }];
    expect(detectDuplicateInvoicePattern(inv, other({}))).toMatchObject({ rule_code: "duplicate_invoice_pattern", source_id: "i1", evidence_json: { matching_invoice_no: "A-101" } });
    expect(detectDuplicateInvoicePattern(inv, other({ invoice_no: "a-100" }))).toBeNull();
    expect(detectDuplicateInvoicePattern(inv, other({ invoice_date: "2026-12-09" }))).toBeNull();
    expect(detectDuplicateInvoicePattern(inv, other({ invoice_date: "2026-12-08" }))).not.toBeNull();
    expect(detectDuplicateInvoicePattern(inv, other({ total_paise: 4_500_001 }))).toBeNull();
  });
  it("flags a budget overrun, a large refund, a settlement difference and an odd posting hour", () => {
    const line = { revised_paise: 1_000_000, committed_paise: 600_000, actual_spent_paise: 300_000 };
    expect(detectBudgetOverrun({ source_type: "purchase_order", source_id: "po", label: "PO-1", line, additional_paise: 100_000 })).toBeNull();
    expect(detectBudgetOverrun({ source_type: "purchase_order", source_id: "po", label: "PO-1", line, additional_paise: 200_000 })).toMatchObject({ severity: "high", evidence_json: { shortfall_paise: 100_000 } });
    expect(detectBudgetOverrun({ source_type: "purchase_order", source_id: "po", label: "PO-1", line, additional_paise: 150_000 })!.severity).toBe("warning");
    expect(detectLargeRefund({ id: "r", amount_paise: 2_500_000 })).toBeNull();
    expect(detectLargeRefund({ id: "r", amount_paise: 2_500_001 })!.severity).toBe("warning");
    expect(detectLargeRefund({ id: "r", amount_paise: 10_000_000 })!.severity).toBe("high");
    expect(detectLargeRefund({ id: "r", amount_paise: 500_000 }, 400_000)).not.toBeNull();
    expect(detectSettlementVariance({ id: "m", variance_paise: 0, gross_paise: 100 })).toBeNull();
    expect(detectSettlementVariance({ id: "m", variance_paise: -26_400, gross_paise: 4_000_000 })).toMatchObject({ severity: "warning" });
    expect(detectSettlementVariance({ id: "m", variance_paise: 150_000, gross_paise: 4_000_000 })!.severity).toBe("high");
    expect(detectUnusualPostingHour({ id: "e", entry_no: "JV/1", posted_at: "2026-12-01T18:30:00Z" })).toMatchObject({ severity: "info", evidence_json: { hour_ist: 0 } });
    expect(detectUnusualPostingHour({ id: "e", entry_no: "JV/1", posted_at: "2026-12-01T06:00:00Z" })).toBeNull();
  });
});

describe("90-day cash-flow forecast and scenarios", () => {
  const base: ForecastInputs = {
    openingCashPaise: 5_000_000, horizonDays: 90, asOf: "2026-12-01",
    expectedFeeInflows: [{ due_date: "2026-12-10", amount_paise: 4_000_000 }, { due_date: "2027-01-10", amount_paise: 4_000_000 }, { due_date: "2026-11-01", amount_paise: 1_000_000 }],
    scheduledSalaries: [{ date: "2027-01-01", amount_paise: 3_000_000 }, { date: "2027-02-01", amount_paise: 3_000_000 }],
    unpaidVendorInvoices: [{ due_date: "2026-12-15", amount_paise: 1_000_000 }], approvedPoCommitments: [{ expected_on: "2027-01-20", amount_paise: 500_000 }],
    pendingRefunds: [{ amount_paise: 200_000 }], recurringExpenses: [],
  };
  it("builds weekly buckets, the lowest point and three cases", () => {
    const f = buildCashFlowForecast(base);
    expect(f).toMatchObject({ horizon_days: 90, opening_cash_paise: 5_000_000, total_expected_inflow_paise: 7_700_000, total_expected_outflow_paise: 7_700_000, closing_cash_paise: 5_000_000, lowest_projected_cash_paise: 4_800_000, lowest_cash_date: "2026-12-08", has_shortfall: false });
    expect(f.buckets).toHaveLength(13); expect(f.buckets[0]).toMatchObject({ week: 1, starts_on: "2026-12-02", ends_on: "2026-12-08", outflow_paise: 200_000 });
    expect(f.buckets.reduce((s, b) => s + b.inflow_paise - b.outflow_paise, 0)).toBe(f.closing_cash_paise - f.opening_cash_paise);
    expect(f.buckets[12]!.closing_paise).toBe(f.closing_cash_paise);
    expect([f.cases.low_case.closing_cash_paise, f.cases.base_case.closing_cash_paise, f.cases.high_case.closing_cash_paise]).toEqual([3_200_000, 5_000_000, 6_000_000]);
    expect(f.disclaimer).toMatch(/not guaranteed/);
  });
  it("supports 30 and 60 day horizons and flags a shortfall with its date", () => {
    expect(buildCashFlowForecast({ ...base, horizonDays: 30 }).buckets).toHaveLength(5);
    const tight = buildCashFlowForecast({ ...base, openingCashPaise: 0 });
    expect(tight.has_shortfall).toBe(true); expect(tight.lowest_projected_cash_paise).toBe(-200_000); expect(tight.lowest_cash_date).toBe("2026-12-08");
    expect(buildCashFlowForecast({ ...base, openingCashPaise: 1_000_000 })).toMatchObject({ has_shortfall: false, cases: { low_case: { has_shortfall: true, lowest_cash_date: "2027-02-01" } } });
    expect(tight.cases.low_case.has_shortfall).toBe(true);
    expect(buildCashFlowForecast({ ...base, openingCashPaise: 4_900_000, horizonDays: 30 }).cases.low_case.has_shortfall).toBe(false);
    expect(addDays("2026-12-01", 31)).toBe("2027-01-01");
  });
  it("is deterministic, and obligations already due land on the opening position", () => {
    expect(buildCashFlowForecast(base)).toEqual(buildCashFlowForecast(base));
    const due = buildCashFlowForecast({ ...base, expectedFeeInflows: [], scheduledSalaries: [], approvedPoCommitments: [], pendingRefunds: [], unpaidVendorInvoices: [{ due_date: "2026-11-20", amount_paise: 6_000_000 }] });
    expect(due).toMatchObject({ has_shortfall: true, lowest_projected_cash_paise: -1_000_000, lowest_cash_date: "2026-12-01", total_expected_outflow_paise: 6_000_000 });
    expect(() => buildCashFlowForecast({ ...base, openingCashPaise: 1.5 })).toThrow(MoneyError);
  });
  it("applies a 10% fee drop, an 8% salary hike, a capex shock, extra students and a payment delay", () => {
    const fee = runFinancialScenario(base, { fee_collection_delta_pct: -10 });
    expect(fee.delta.closing_cash_paise).toBe(-770_000); expect(fee.baseline.closing_cash_paise).toBe(5_000_000);
    expect(runFinancialScenario(base, { salary_hike_pct: 8 }).delta.closing_cash_paise).toBe(-480_000);
    const capex = runFinancialScenario(base, { one_time_capex_paise: 150_000_000, budget_available_paise: 100_000_000 });
    expect(capex).toMatchObject({ fits_cash_and_budget: false, budget_check: "exceeds_budget" }); expect(capex.scenario.has_shortfall).toBe(true);
    const small = runFinancialScenario(base, { one_time_capex_paise: 1_000_000, budget_available_paise: 2_000_000 });
    expect(small).toMatchObject({ fits_cash_and_budget: true, budget_check: "within_budget" }); expect(small.delta.closing_cash_paise).toBe(-1_000_000);
    expect(runFinancialScenario({ ...base, assumptions: { avg_monthly_fee_per_student_paise: 200_000 } }, { extra_students: 50 }).delta.closing_cash_paise).toBe(27_000_000);
    expect(runFinancialScenario(base, { vendor_payment_delay_days: 20 }).delta.closing_cash_paise).toBe(0);
    expect(runFinancialScenario(base, {})).toMatchObject({ delta: { closing_cash_paise: 0, lowest_projected_cash_paise: 0 }, budget_check: "not_checked" });
  });
});

describe("grounded affordability", () => {
  const forecast = { lowest_projected_cash_paise: 4_800_000, lowest_cash_date: "2026-12-08", has_shortfall: false, horizon_days: 90 };
  const budgetLine = { revised_paise: 3_000_000, committed_paise: 500_000, actual_spent_paise: 0 };
  it("says yes with the numbers behind it", () => {
    const r = evaluatePurchaseAffordability({ currentCashPaise: 5_000_000, forecast, budgetLine, proposedAmountPaise: 2_000_000, purchaseLabel: "Lab computers" });
    expect(r).toMatchObject({ verdict: "affordable", approval_required: "accountant", grounded: true });
    expect(r.facts).toMatchObject({ cash_after_purchase_paise: 3_000_000, forecast_lowest_after_purchase_paise: 2_800_000, budget_available_paise: 2_500_000, budget_shortfall_paise: 0 });
    expect(r.reasons.join(" ")).toContain("Rs 50000.00"); expect(r.reasons.join(" ")).toContain("2026-12-08");
  });
  it("says no when cash would go below the buffer, and asks for the principal over a budget", () => {
    const r = evaluatePurchaseAffordability({ currentCashPaise: 5_000_000, forecast, budgetLine, proposedAmountPaise: 6_000_000, purchaseLabel: "Bus" });
    expect(r).toMatchObject({ verdict: "not_recommended", approval_required: "principal" }); expect(r.facts.budget_shortfall_paise).toBe(3_500_000); expect(r.conditions.join(" ")).toMatch(/override or a budget revision/);
    expect(evaluatePurchaseAffordability({ currentCashPaise: 9_000_000, forecast: { ...forecast, lowest_projected_cash_paise: 8_000_000 }, budgetLine, proposedAmountPaise: 2_800_000, purchaseLabel: "x" })).toMatchObject({ verdict: "affordable_with_conditions", approval_required: "principal" });
  });
  it("is honest about what it cannot check", () => {
    const r = evaluatePurchaseAffordability({ currentCashPaise: 5_000_000, forecast: null, budgetLine: null, proposedAmountPaise: 100_000, purchaseLabel: "Chairs" });
    expect(r.verdict).toBe("affordable_with_conditions"); expect(r.conditions).toHaveLength(2); expect(r.facts.forecast_lowest_paise).toBeNull();
    expect(evaluatePurchaseAffordability({ currentCashPaise: 5_000_000, forecast, budgetLine: null, proposedAmountPaise: 100_000, purchaseLabel: "x", policy: { min_cash_buffer_paise: 4_950_000 } }).verdict).toBe("not_recommended");
  });
});

describe("inputs and permissions", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("validates invoices, receipts and orders", () => {
    const inv = { vendor_id: id, invoice_no: "INV-1", invoice_date: "2026-12-01", due_date: "2026-12-31", subtotal_paise: 1000, tax_paise: 180, total_paise: 1180, lines: [{ po_line_id: id, billed_qty: 95, unit_price_paise: 10 }] };
    expect(invoiceInput.safeParse(inv).success).toBe(true);
    expect(invoiceInput.safeParse({ ...inv, total_paise: 1181 }).success).toBe(false);
    expect(invoiceInput.safeParse({ ...inv, due_date: "2026-11-01" }).success).toBe(false);
    for (const bad of ["https://x.example/a.pdf", "../a.pdf", "/abs.pdf"]) expect(invoiceInput.safeParse({ ...inv, attachment_storage_key: bad }).success, bad).toBe(true); // shape only; the database guard rejects these
    expect(grnInput.safeParse({ po_id: id, received_on: "2026-12-02", lines: [{ po_line_id: id, received_qty: 100, accepted_qty: 95, rejected_qty: 5, rejection_reason: "dented" }] }).success).toBe(true);
    expect(grnInput.safeParse({ po_id: id, received_on: "2026-12-02", lines: [{ po_line_id: id, received_qty: 100, accepted_qty: 95, rejected_qty: 0 }] }).success).toBe(false);
    expect(poInput.safeParse({ vendor_id: id, lines: [{ item_name: "Chair", ordered_qty: 100, unit_price_paise: 150_000, tax_rate_bps: 1800 }] }).success).toBe(true);
    expect(poInput.safeParse({ vendor_id: id, lines: [{ item_name: "Chair", ordered_qty: 0, unit_price_paise: 1 }] }).success).toBe(false);
    expect(poInput.safeParse({ vendor_id: id, lines: [{ item_name: "Chair", ordered_qty: 1, unit_price_paise: 1.5 }] }).success).toBe(false);
    expect(matchInput.safeParse({ invoice_id: id, override_reason: "ok" }).success).toBe(false);
  });
  it("only the principal approves orders, budgets and payments; the desk raises and receives", () => {
    for (const p of ["procurement:po_approve", "procurement:payment_release", "finance:budget_approve"] as const) { expect(can("principal", p)).toBe(true); for (const r of ["accountant", "admin_staff", "teacher", "parent", "student", "trustee"]) expect(can(r, p), `${r} ${p}`).toBe(false); }
    for (const p of ["procurement:indent_create", "procurement:grn_record"] as const) { expect(can("admin_staff", p)).toBe(true); expect(can("accountant", p)).toBe(true); }
    for (const p of ["finance:budget_manage", "procurement:invoice_match", "finance:forecast_read", "finance:anomaly_review"] as const) { expect(can("accountant", p)).toBe(true); expect(can("admin_staff", p), `admin ${p}`).toBe(false); }
    for (const r of ["teacher", "parent", "student"]) for (const p of ["finance:budget_manage", "finance:budget_approve", "procurement:indent_create", "procurement:po_approve", "procurement:grn_record", "procurement:invoice_match", "procurement:payment_release", "finance:forecast_read", "finance:anomaly_review"] as const) expect(can(r, p), `${r} ${p}`).toBe(false);
  });
});

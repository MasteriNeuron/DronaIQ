import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readOverview, type OverviewResponses } from "@/app/admin/(console)/finance/_lib/overview";
import { RevenuePanel } from "@/app/admin/(console)/finance/_components/RevenuePanel";
import { computeCashFlowSummary, computeIncomeAndExpenditure, type LedgerAccount, type LedgerLine } from "@/lib/modules/finance/statements";
import { computeRevenueAnalytics, type InvoiceRow } from "@/lib/modules/finance/revenue";

// The responses are built by the same functions the API routes use, so the screen cannot drift from their field names.
const acct = (id: string, account_type: LedgerAccount["account_type"], normal_balance: "debit" | "credit", sub_type = ""): LedgerAccount => ({ id, account_code: id, name: id, account_type, normal_balance, sub_type });
const accounts = [acct("bank", "asset", "debit", "bank"), acct("fees", "income", "credit")];
const lines: LedgerLine[] = [{ entry_id: "e1", account_id: "bank", debit_paise: 125_000, credit_paise: 0 }, { entry_id: "e1", account_id: "fees", debit_paise: 0, credit_paise: 125_000 }];
const invoice: InvoiceRow = { invoice_id: "i", student_id: "s", class_id: "c", class_name: "Class 5", due_date: "2026-04-01", gross_paise: 500_000, discount_paise: 0, late_fee_paise: 0, paid_paise: 200_000, balance_paise: 300_000 };
const revenue = (invoices: InvoiceRow[]) => ({ from: "2026-04-01", to: "2026-05-01", ...computeRevenueAnalytics({ invoices, as_of: "2026-05-01", orders: { total: 0, failed: 0 }, refunds_processed_paise: 0 }) });

const ok = <T>(value: T): PromiseSettledResult<T> => ({ status: "fulfilled", value });
const failed: PromiseRejectedResult = { status: "rejected", reason: new Error("Request failed (500)") };
const responses = (over: Partial<OverviewResponses> = {}): OverviewResponses => ({
  income: ok(computeIncomeAndExpenditure(accounts, lines)),
  cashFlow: ok(computeCashFlowSummary(accounts, lines)),
  receivables: ok({ total_pending_paise: 300_000 }),
  revenue: ok(revenue([invoice])),
  consolidation: ok({ rows: [
    { campus_code: "MAIN", account_type: "asset", net_paise: 999 },
    { campus_code: "MAIN", account_type: "expense", net_paise: 40_000 },
    { campus_code: "MAIN", account_type: "income", net_paise: 125_000 },
  ] }),
  ...over,
});

describe("finance overview figures", () => {
  it("reads each figure from the field the API sends", () => {
    const o = readOverview(responses());
    expect(o).toMatchObject({ incomePaise: 125_000, expensePaise: 0, surplusPaise: 125_000, cashPaise: 125_000, receivablesPaise: 300_000 });
    expect(o.revenue).toMatchObject({ demandPaise: 500_000, collectedPaise: 200_000, pendingPaise: 300_000, collectionRatePct: 40 });
  });

  it("shows one row per campus, not one per account type", () => {
    expect(readOverview(responses()).campuses).toEqual([{ campus: "MAIN", incomePaise: 125_000, expensePaise: 40_000, netPaise: 85_000 }]);
  });

  it("reports a failed or unreadable response as unknown, never as zero", () => {
    const o = readOverview(responses({ income: failed, cashFlow: ok({}), receivables: failed, revenue: failed, consolidation: failed }));
    expect(o).toEqual({ incomePaise: null, expensePaise: null, surplusPaise: null, cashPaise: null, receivablesPaise: null, revenue: null, campuses: null });
  });
});

describe("revenue panel", () => {
  const html = (state: Parameters<typeof RevenuePanel>[0]) => renderToStaticMarkup(createElement(RevenuePanel, state));

  it("renders the fetched figures", () => {
    const out = html({ loading: false, revenue: readOverview(responses()).revenue });
    for (const text of ["₹5,000", "₹2,000", "₹3,000", "40%"]) expect(out).toContain(text);
  });

  it("says there is nothing yet when no fees are raised", () => {
    const out = html({ loading: false, revenue: readOverview(responses({ revenue: ok(revenue([])) })).revenue });
    expect(out).toContain("No fee invoices yet");
    expect(out).not.toContain("₹0");
  });

  it("says the figures could not be loaded when the request failed", () => {
    const out = html({ loading: false, revenue: null });
    expect(out).toContain("could not be loaded");
    expect(out).not.toContain("₹");
  });

  it("does not claim a failure while still loading", () => {
    expect(html({ loading: true, revenue: null })).toContain("Loading");
  });
});

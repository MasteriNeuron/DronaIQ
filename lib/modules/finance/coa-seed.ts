export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";
export interface SeedAccount { account_code: string; name: string; account_type: AccountType; sub_type: string; normal_balance: "debit" | "credit"; gst_treatment?: string; parent_code?: string }
export interface SeedRule { event_type: string; debit_account_code: string; credit_account_code: string; secondary_rules_json: Array<{ account_code: string; amount_field: string; side: "debit" | "credit" }> }

export const CODES = {
  bank: "1110", gatewayClearing: "1120", cash: "1130", feesReceivable: "1300", advanceFee: "2100", cautionDeposits: "2150", salaryPayable: "2200",
  tuitionIncome: "4100", salaries: "5100", gatewayCharges: "5500", gstOnGatewayCharges: "5510", feeRefunds: "5900",
} as const;

const a = (account_code: string, name: string, account_type: AccountType, sub_type: string, parent_code?: string, gst_treatment?: string): SeedAccount => ({
  account_code, name, account_type, sub_type, normal_balance: account_type === "asset" || account_type === "expense" ? "debit" : "credit", parent_code, gst_treatment,
});

/** A balanced starting chart for an Indian school or trust. Every account is editable afterwards; the system flag only protects the seed from being re-created. */
export function buildDefaultIndianSchoolCOA(): { accounts: SeedAccount[]; rules: SeedRule[] } {
  const accounts: SeedAccount[] = [
    a("1000", "Assets", "asset", "other"),
    a("1100", "Cash and Bank", "asset", "other", "1000"),
    a("1110", "Bank Account (Main)", "asset", "bank", "1100"),
    a("1120", "Payment Gateway / UPI Clearing", "asset", "upi_clearing", "1100"),
    a("1130", "Cash in Hand", "asset", "bank", "1100"),
    a("1300", "Fees Receivable", "asset", "receivable", "1000"),
    a("1400", "Prepaid Expenses and Other Receivables", "asset", "other", "1000"),
    a("1500", "Fixed Assets", "asset", "other", "1000"),
    a("1600", "Stores and Inventory", "asset", "inventory", "1000"),
    a("2000", "Liabilities", "liability", "other"),
    a("2100", "Advance Fee / Unearned Revenue", "liability", "unearned_revenue", "2000"),
    a("2150", "Caution Deposits", "liability", "deposit", "2000"),
    a("2200", "Salary Payable", "liability", "payable", "2000"),
    a("2300", "Statutory Dues Payable", "liability", "statutory", "2000"),
    a("2400", "Sundry Payables", "liability", "payable", "2000"),
    a("3000", "Corpus and Reserves", "equity", "other"),
    a("3100", "Corpus Fund", "equity", "corpus", "3000"),
    a("3200", "Reserves and Surplus", "equity", "other", "3000"),
    a("4000", "Income", "income", "other"),
    a("4100", "Tuition Fee Income", "income", "fee_income", "4000", "exempt_education"),
    a("4200", "Transport Fee Income", "income", "fee_income", "4000", "exempt_education"),
    a("4300", "Other Fee Income", "income", "fee_income", "4000", "exempt_education"),
    a("4400", "Interest and Other Income", "income", "other", "4000", "non_gst"),
    a("5000", "Expenditure", "expense", "other"),
    a("5100", "Salaries and Wages", "expense", "operating_expense", "5000"),
    a("5200", "Utilities", "expense", "operating_expense", "5000"),
    a("5300", "Repairs and Maintenance", "expense", "operating_expense", "5000"),
    a("5400", "Stationery and Supplies", "expense", "operating_expense", "5000"),
    a("5500", "Payment Gateway Charges", "expense", "gateway_fee", "5000"),
    a("5510", "GST on Gateway Charges", "expense", "gateway_fee", "5000", "taxable"),
    a("5900", "Fee Refunds", "expense", "operating_expense", "5000"),
  ];
  const rule = (event_type: string, d: string, c: string, secondary: SeedRule["secondary_rules_json"] = []): SeedRule => ({ event_type, debit_account_code: d, credit_account_code: c, secondary_rules_json: secondary });
  const rules: SeedRule[] = [
    rule("fee.demand_raised", CODES.feesReceivable, CODES.tuitionIncome),
    rule("fee.payment_captured", CODES.gatewayClearing, CODES.feesReceivable),
    rule("fee.advance_received", CODES.gatewayClearing, CODES.advanceFee),
    rule("fee.refund_processed", CODES.feeRefunds, CODES.gatewayClearing),
    // The bank receives the net; the gateway's fee and the GST on it are the secondary debits.
    rule("gateway.settlement_received", CODES.bank, CODES.gatewayClearing, [
      { account_code: CODES.gatewayCharges, amount_field: "gateway_fee_paise", side: "debit" },
      { account_code: CODES.gstOnGatewayCharges, amount_field: "tax_paise", side: "debit" },
    ]),
    rule("payroll.approved", CODES.salaries, CODES.salaryPayable),
  ];
  return { accounts, rules };
}

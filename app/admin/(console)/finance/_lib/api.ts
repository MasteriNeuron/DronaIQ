export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

export type AccountSubType =
  | "bank"
  | "upi_clearing"
  | "receivable"
  | "inventory"
  | "payable"
  | "statutory"
  | "unearned_revenue"
  | "deposit"
  | "corpus"
  | "fee_income"
  | "operating_expense"
  | "gateway_fee"
  | "other";

export type VoucherType = "income" | "expense" | "payment" | "receipt" | "contra";

export interface FinancialYearRecord {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  legal_entity_type?: string;
  status?: string;
}

export interface CoaAccount {
  id: string;
  account_code: string;
  name: string;
  account_type: AccountType;
  sub_type?: AccountSubType | string;
  gst_treatment?: string;
  normal_balance?: "debit" | "credit";
  is_active?: boolean;
}

export interface CostCentreRecord {
  id: string;
  code: string;
  name: string;
  campus_code: string;
}

export interface TaxCodeRecord {
  id: string;
  code: string;
  name: string;
  tax_type: string;
  rate_bps: number;
  ledger_account_id: string;
}

export interface JournalEntryRecord {
  id: string;
  entry_no: string;
  entry_date: string;
  source_type: string;
  status: string;
  narration: string;
  total_debit_paise?: number;
  total_credit_paise?: number;
}

export interface LedgerRow {
  entry_no: string;
  entry_date: string;
  source_type: string;
  account_code: string;
  account_name: string;
  debit_paise: number;
  credit_paise: number;
  narration: string;
  line_memo?: string | null;
}

export interface VoucherRecord {
  id: string;
  voucher_no: string;
  voucher_type: VoucherType | string;
  voucher_date: string;
  party_name?: string | null;
  debit_account_id: string;
  credit_account_id: string;
  base_amount_paise: number;
  tax_amount_paise?: number;
  tds_amount_paise?: number;
  narration: string;
  status: string;
}

export interface BankAccountRecord {
  id: string;
  coa_account_id: string;
  bank_name: string;
  account_label: string;
  account_number_last4: string;
  ifsc?: string | null;
}

export interface BudgetRecord {
  id: string;
  name: string;
  financial_year_id: string;
  status: string;
  total_budget_paise?: number;
}

export interface AnomalyRecord {
  id: string;
  category?: string;
  severity?: string;
  title?: string;
  description?: string;
  status?: string;
  detected_at?: string;
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const safe = typeof paise === "number" && !Number.isNaN(paise) ? paise : 0;
  const negative = safe < 0;
  const absPaise = Math.abs(safe);
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: absPaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absPaise / 100);
  return negative ? `-${formatted}` : formatted;
}

export function parseRupeesToPaise(input: string | number): number | null {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function validateJournalBalance(
  lines: ReadonlyArray<{ account_id: string; debit_paise: number; credit_paise: number }>,
): {
  valid: boolean;
  totalDebitPaise: number;
  totalCreditPaise: number;
  diffPaise: number;
  error?: string;
} {
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  if (lines.length < 2) {
    return {
      valid: false,
      totalDebitPaise: 0,
      totalCreditPaise: 0,
      diffPaise: 0,
      error: "A double-entry journal requires at least 2 lines.",
    };
  }

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (!l) continue;
    if (!l.account_id) {
      return {
        valid: false,
        totalDebitPaise,
        totalCreditPaise,
        diffPaise: totalDebitPaise - totalCreditPaise,
        error: `Line ${i + 1} must select a Chart of Accounts ledger.`,
      };
    }
    const hasDr = l.debit_paise > 0;
    const hasCr = l.credit_paise > 0;
    if (hasDr === hasCr) {
      return {
        valid: false,
        totalDebitPaise,
        totalCreditPaise,
        diffPaise: totalDebitPaise - totalCreditPaise,
        error: `Line ${i + 1} must have strictly a positive debit OR a positive credit.`,
      };
    }
    totalDebitPaise += l.debit_paise;
    totalCreditPaise += l.credit_paise;
  }

  const diffPaise = totalDebitPaise - totalCreditPaise;
  if (diffPaise !== 0) {
    return {
      valid: false,
      totalDebitPaise,
      totalCreditPaise,
      diffPaise,
      error: `Journal is out of balance by ${formatInrFromPaise(Math.abs(diffPaise))}.`,
    };
  }

  return { valid: true, totalDebitPaise, totalCreditPaise, diffPaise: 0 };
}

export function computeBudgetVariancePct(
  budgetPaise: number,
  actualPaise: number,
): {
  variancePaise: number;
  utilizationPct: number | null;
  status: "on_track" | "watch" | "over_budget";
} {
  const variancePaise = budgetPaise - actualPaise;
  if (budgetPaise <= 0) {
    return {
      variancePaise,
      utilizationPct: null,
      status: actualPaise > 0 ? "over_budget" : "on_track",
    };
  }
  const utilizationPct = Math.round((actualPaise / budgetPaise) * 1000) / 10;
  const status =
    utilizationPct > 100 ? "over_budget" : utilizationPct >= 85 ? "watch" : "on_track";
  return { variancePaise, utilizationPct, status };
}

export function generateFinanceIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 120);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFinanceCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const errObj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const financeApi = {
  // Financial Years & Periods
  listFinancialYears: () => apiFetch<FinancialYearRecord[]>("/api/v1/finance/financial-years"),

  createFinancialYear: (payload: {
    name: string;
    starts_on: string;
    ends_on: string;
    legal_entity_type: "trust" | "society" | "section8" | "private" | "other";
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/financial-years", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  setPeriodStatus: (periodId: string, action: "lock" | "close" | "reopen") =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/finance/periods/${encodeURIComponent(periodId)}/close`,
      { method: "POST", body: JSON.stringify({ action }) },
    ),

  requestPeriodReopen: (payload: { period_id: string; reason: string }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/periods/reopen-requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decidePeriodReopen: (
    requestId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/finance/periods/reopen-requests/${encodeURIComponent(requestId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // Chart of Accounts
  listAccounts: () =>
    apiFetch<{ accounts?: CoaAccount[]; items?: CoaAccount[] }>("/api/v1/finance/accounts"),

  createAccount: (payload: {
    account_code: string;
    name: string;
    account_type: AccountType;
    sub_type?: AccountSubType;
    gst_treatment?: "exempt_education" | "taxable" | "non_gst" | "not_applicable";
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  seedDefaultCoa: () =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/accounts/seed-default", {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Cost Centres & Tax Codes
  listCostCentres: () =>
    apiFetch<{ items?: CostCentreRecord[] }>("/api/v1/finance/cost-centres"),

  createCostCentre: (payload: { code: string; name: string; campus_code?: string }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/cost-centres", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listTaxCodes: () => apiFetch<{ items?: TaxCodeRecord[] }>("/api/v1/finance/tax-codes"),

  createTaxCode: (payload: {
    code: string;
    name: string;
    tax_type: "gst" | "cgst" | "sgst" | "igst" | "tds" | "cess" | "exempt";
    rate_bps: number;
    ledger_account_id: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/tax-codes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Journals & General Ledger
  listJournals: (filters: { financial_year_id?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.financial_year_id) qs.set("financial_year_id", filters.financial_year_id);
    if (filters.status) qs.set("status", filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: JournalEntryRecord[]; entries?: JournalEntryRecord[] }>(
      `/api/v1/finance/journals${suffix}`,
    );
  },

  postJournal: (payload: {
    entry_date: string;
    narration: string;
    source_type?: "manual" | "opening_balance";
    idempotency_key?: string;
    lines: Array<{
      account_id: string;
      debit_paise: number;
      credit_paise: number;
      line_memo?: string;
    }>;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/journals", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reverseJournal: (journalId: string, payload: { reversal_date: string; reason: string }) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/finance/journals/${encodeURIComponent(journalId)}/reverse`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  getLedger: (filters: { account_id?: string; financial_year_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.account_id) qs.set("account_id", filters.account_id);
    if (filters.financial_year_id) qs.set("financial_year_id", filters.financial_year_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: LedgerRow[]; total?: number }>(`/api/v1/finance/ledger${suffix}`);
  },

  // Vouchers
  listVouchers: () => apiFetch<{ items?: VoucherRecord[] }>("/api/v1/finance/vouchers"),

  createVoucher: (payload: {
    voucher_type: VoucherType;
    voucher_date: string;
    party_name?: string;
    debit_account_id: string;
    credit_account_id: string;
    base_amount_paise: number;
    tax_code_id?: string;
    tds_code_id?: string;
    narration: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/vouchers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideVoucher: (
    voucherId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/finance/vouchers/${encodeURIComponent(voucherId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // Financial Statements & Consolidation
  getTrialBalance: (financialYearId: string, asOf?: string) => {
    const qs = new URLSearchParams({ financial_year_id: financialYearId });
    if (asOf) qs.set("as_of", asOf);
    return apiFetch<Record<string, unknown>>(`/api/v1/finance/trial-balance?${qs.toString()}`);
  },

  getStatement: (
    financialYearId: string,
    type: "income_expenditure" | "balance_sheet" | "cash_flow",
    asOf?: string,
  ) => {
    const qs = new URLSearchParams({ financial_year_id: financialYearId, type });
    if (asOf) qs.set("as_of", asOf);
    return apiFetch<Record<string, unknown>>(`/api/v1/finance/statements?${qs.toString()}`);
  },

  getConsolidation: (financialYearId: string, asOf?: string) => {
    const qs = new URLSearchParams({ financial_year_id: financialYearId });
    if (asOf) qs.set("as_of", asOf);
    return apiFetch<{ rows?: Array<Record<string, unknown>> }>(
      `/api/v1/finance/consolidation?${qs.toString()}`,
    );
  },

  getRevenueAnalytics: () => apiFetch<Record<string, unknown>>("/api/v1/finance/revenue/analytics"),
  getReceivables: () => apiFetch<Record<string, unknown>>("/api/v1/finance/receivables"),

  // Bank Accounts & Reconciliation
  listBankAccounts: () => apiFetch<BankAccountRecord[]>("/api/v1/finance/bank-accounts"),

  createBankAccount: (payload: {
    coa_account_id: string;
    bank_name: string;
    account_label: string;
    account_number_last4: string;
    ifsc?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/bank-accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  importBankStatementCsv: (payload: {
    bank_account_id: string;
    filename: string;
    content: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/reconciliation/import", {
      method: "POST",
      body: JSON.stringify({ format: "csv", ...payload }),
    }),

  runBankMatch: (bankAccountId: string) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/reconciliation/match", {
      method: "POST",
      body: JSON.stringify({ bank_account_id: bankAccountId }),
    }),

  listReconciliationExceptions: () =>
    apiFetch<{ items?: Array<Record<string, unknown>> }>(
      "/api/v1/finance/reconciliation/exceptions",
    ),

  // Budgets & Anomalies
  listBudgets: (financialYearId?: string) => {
    const qs = financialYearId
      ? `?financial_year_id=${encodeURIComponent(financialYearId)}`
      : "";
    return apiFetch<{ items?: BudgetRecord[] } | BudgetRecord[]>(
      `/api/v1/finance/budgets${qs}`,
    );
  },

  createBudget: (payload: { name: string; financial_year_id: string }) =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/budgets", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  approveBudget: (budgetId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/finance/budgets/${encodeURIComponent(budgetId)}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  getBudgetVariance: (budgetId?: string) => {
    const qs = budgetId ? `?budget_id=${encodeURIComponent(budgetId)}` : "";
    return apiFetch<Record<string, unknown>>(`/api/v1/finance/budgets/variance${qs}`);
  },

  listAnomalies: () =>
    apiFetch<{ items?: AnomalyRecord[] } | AnomalyRecord[]>("/api/v1/finance/anomalies"),

  scanAnomalies: () =>
    apiFetch<Record<string, unknown>>("/api/v1/finance/anomalies/scan", {
      method: "POST",
      body: JSON.stringify({}),
    }),
};

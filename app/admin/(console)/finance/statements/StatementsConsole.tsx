"use client";

import { useEffect, useState } from "react";
import { buildFinanceCsv, downloadCsv, financeApi, formatInrFromPaise } from "../_lib/api";
import type { FinanceDirectory } from "../_lib/directory";
import { EmptyState, FinCard, InlineBanner, StatusBadge } from "../_components/FinanceUI";

type StatementTab =
  | "trial_balance"
  | "income_expenditure"
  | "balance_sheet"
  | "cash_flow"
  | "consolidation";

interface StatementLine {
  code: string;
  name: string;
  section: string;
  debitPaise: number;
  creditPaise: number;
  amountPaise: number;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && !Number.isNaN(value) ? value : 0;
}

function extractLines(payload: Record<string, unknown> | null): StatementLine[] {
  if (!payload) return [];
  const rawRows =
    (Array.isArray(payload.rows) && payload.rows) ||
    (Array.isArray(payload.lines) && payload.lines) ||
    (Array.isArray(payload.items) && payload.items) ||
    (Array.isArray(payload.accounts) && payload.accounts) ||
    [];

  if (rawRows.length > 0) {
    return rawRows.map((item, idx) => {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const debitPaise = asNumber(r.debit_paise ?? r.total_debit_paise ?? r.debitPaise);
      const creditPaise = asNumber(r.credit_paise ?? r.total_credit_paise ?? r.creditPaise);
      const amountPaise = asNumber(
        r.balance_paise ??
          r.amount_paise ??
          r.net_paise ??
          r.surplus_paise ??
          debitPaise - creditPaise,
      );
      return {
        code: String(r.account_code ?? r.campus_code ?? r.code ?? `L-${idx + 1}`),
        name: String(r.account_name ?? r.name ?? r.label ?? r.cost_centre_name ?? "Line Item"),
        section: String(r.account_type ?? r.section ?? r.category ?? "general"),
        debitPaise,
        creditPaise,
        amountPaise,
      };
    });
  }

  // Handle structured Income & Expenditure / Balance Sheet / Cash Flow section arrays
  const sectionKeys = [
    "income",
    "expenditure",
    "expenses",
    "assets",
    "liabilities",
    "equity",
    "operating",
    "investing",
    "financing",
  ];
  const out: StatementLine[] = [];
  for (const key of sectionKeys) {
    const arr = payload[key];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        out.push({
          code: String(r.account_code ?? r.code ?? ""),
          name: String(r.account_name ?? r.name ?? r.label ?? key),
          section: key,
          debitPaise: asNumber(r.debit_paise),
          creditPaise: asNumber(r.credit_paise),
          amountPaise: asNumber(r.amount_paise ?? r.balance_paise ?? r.net_paise),
        });
      }
    }
  }
  return out;
}

const STATEMENT_LABELS: Record<StatementTab, string> = {
  trial_balance: "Trial Balance",
  income_expenditure: "Income & Expenditure (P&L)",
  balance_sheet: "Balance Sheet",
  cash_flow: "Cash Flow Statement",
  consolidation: "Campus Consolidation",
};

export function StatementsConsole({ directory }: { directory: FinanceDirectory }) {
  const [tab, setTab] = useState<StatementTab>("trial_balance");
  const [selectedYearId, setSelectedYearId] = useState(directory.defaultYearId);
  const [asOfDate, setAsOfDate] = useState(directory.asOfDate);
  const [payload, setPayload] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: "error" | "info"; message: string } | null>(null);

  useEffect(() => {
    if (!selectedYearId) return;
    let active = true;

    async function loadStatement() {
      setLoading(true);
      setBanner(null);
      try {
        let res: Record<string, unknown>;
        if (tab === "trial_balance") {
          res = await financeApi.getTrialBalance(selectedYearId, asOfDate);
        } else if (tab === "consolidation") {
          res = (await financeApi.getConsolidation(selectedYearId, asOfDate)) as Record<
            string,
            unknown
          >;
        } else {
          res = await financeApi.getStatement(selectedYearId, tab, asOfDate);
        }
        if (!active) return;
        setPayload(res);
      } catch (err) {
        if (!active) return;
        setPayload(null);
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to generate financial statement.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadStatement();
    return () => {
      active = false;
    };
  }, [tab, selectedYearId, asOfDate]);

  const lines = extractLines(payload);
  const totalDebit = lines.reduce((sum, l) => sum + l.debitPaise, 0);
  const totalCredit = lines.reduce((sum, l) => sum + l.creditPaise, 0);
  const isTrialBalanced = tab === "trial_balance" ? totalDebit === totalCredit : true;
  const activeFyName =
    directory.financialYears.find((y) => y.id === selectedYearId)?.name ?? "Selected FY";

  function handleExportCsv() {
    const csv = buildFinanceCsv(
      ["Code", "Account / Campus", "Section", "Debit (INR)", "Credit (INR)", "Net Amount (INR)"],
      lines.map((l) => [
        l.code,
        l.name,
        l.section,
        (l.debitPaise / 100).toFixed(2),
        (l.creditPaise / 100).toFixed(2),
        (l.amountPaise / 100).toFixed(2),
      ]),
    );
    downloadCsv(`${tab}-${asOfDate}.csv`, csv);
  }

  return (
    <div className="space-y-5">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      <FinCard className="fin-no-print p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(STATEMENT_LABELS) as StatementTab[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={tab === key ? "fin-btn-primary text-xs" : "fin-btn-ghost text-xs"}
              >
                {STATEMENT_LABELS[key]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Financial Year
              </label>
              <select
                className="fin-select min-w-[180px]"
                value={selectedYearId}
                onChange={(e) => setSelectedYearId(e.target.value)}
              >
                {directory.financialYears.length === 0 ? (
                  <option value="">No FY configured</option>
                ) : (
                  directory.financialYears.map((fy) => (
                    <option key={fy.id} value={fy.id}>
                      {fy.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">As of Date</label>
              <input
                type="date"
                className="fin-input"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="fin-btn-ghost"
              disabled={lines.length === 0}
              onClick={handleExportCsv}
            >
              Export CSV
            </button>
            <button type="button" className="fin-btn-gold" onClick={() => window.print()}>
              Print Statement
            </button>
          </div>
        </div>
      </FinCard>

      <div className="fin-statement-sheet">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0f1e3c] pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#9c7216]">
              {directory.tenantName}
            </p>
            <h2 className="mt-0.5 text-xl font-extrabold text-[#0f1e3c]">
              {STATEMENT_LABELS[tab]}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Financial Year: <span className="font-semibold">{activeFyName}</span> · As of{" "}
              <span className="font-mono font-semibold">{asOfDate}</span> · Currency: INR (₹)
            </p>
          </div>
          {tab === "trial_balance" ? (
            <StatusBadge tone={isTrialBalanced ? "emerald" : "rose"}>
              {isTrialBalanced ? "Trial Balance Tallies" : "Out of Balance"}
            </StatusBadge>
          ) : null}
        </div>

        {!selectedYearId ? (
          <EmptyState
            title="Select a Financial Year"
            description="Configure or select a Financial Year to generate statutory statements."
          />
        ) : loading ? (
          <p className="py-6 text-sm text-slate-500">Generating statement from posted ledger...</p>
        ) : lines.length === 0 ? (
          <EmptyState
            title={`No Posted Entries for ${STATEMENT_LABELS[tab]}`}
            description="Once double-entry journals or approved vouchers are posted in this financial year, lines will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Particulars</th>
                  <th>Category</th>
                  {tab === "trial_balance" ? (
                    <>
                      <th className="text-right">Debit (₹)</th>
                      <th className="text-right">Credit (₹)</th>
                    </>
                  ) : (
                    <th className="text-right">Amount (₹)</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr key={`${l.code}-${idx}`}>
                    <td className="font-mono text-xs font-semibold text-slate-600">
                      {l.code || "—"}
                    </td>
                    <td className="font-semibold text-[#0f1e3c]">{l.name}</td>
                    <td className="capitalize text-xs text-slate-500">
                      {l.section.replace(/_/g, " ")}
                    </td>
                    {tab === "trial_balance" ? (
                      <>
                        <td className="text-right font-mono text-emerald-700">
                          {l.debitPaise > 0 ? formatInrFromPaise(l.debitPaise) : "—"}
                        </td>
                        <td className="text-right font-mono text-rose-700">
                          {l.creditPaise > 0 ? formatInrFromPaise(l.creditPaise) : "—"}
                        </td>
                      </>
                    ) : (
                      <td className="text-right font-mono font-semibold text-[#0f1e3c]">
                        {formatInrFromPaise(l.amountPaise)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold text-[#0f1e3c]">
                  <td colSpan={3} className="py-3 text-right uppercase tracking-wide text-xs">
                    Total
                  </td>
                  {tab === "trial_balance" ? (
                    <>
                      <td className="py-3 text-right font-mono">
                        {formatInrFromPaise(totalDebit)}
                      </td>
                      <td className="py-3 text-right font-mono">
                        {formatInrFromPaise(totalCredit)}
                      </td>
                    </>
                  ) : (
                    <td className="py-3 text-right font-mono">
                      {formatInrFromPaise(lines.reduce((s, l) => s + l.amountPaise, 0))}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

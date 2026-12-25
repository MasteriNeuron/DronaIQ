"use client";

import { useEffect, useState } from "react";
import {
  financeApi,
  formatInrFromPaise,
  type AnomalyRecord,
  type BankAccountRecord,
  type BudgetRecord,
  type CoaAccount,
} from "../_lib/api";
import type { FinanceDirectory } from "../_lib/directory";
import {
  EmptyState,
  FinCard,
  InlineBanner,
  ModalDialog,
  StatusBadge,
  VarianceBar,
} from "../_components/FinanceUI";

interface VarianceRow {
  label: string;
  budgetPaise: number;
  actualPaise: number;
}

function parseVarianceRows(payload: Record<string, unknown> | null): VarianceRow[] {
  if (!payload) return [];
  const raw =
    (Array.isArray(payload.items) && payload.items) ||
    (Array.isArray(payload.rows) && payload.rows) ||
    (Array.isArray(payload.lines) && payload.lines) ||
    [];
  return raw.map((item, idx) => {
    const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return {
      label: String(r.account_name ?? r.name ?? r.cost_centre_name ?? `Budget Line ${idx + 1}`),
      budgetPaise: typeof r.budget_paise === "number" ? r.budget_paise : 0,
      actualPaise: typeof r.actual_paise === "number" ? r.actual_paise : 0,
    };
  });
}

export function TreasuryConsole({ directory }: { directory: FinanceDirectory }) {
  const [activeTab, setActiveTab] = useState<"budgets" | "bank" | "anomalies">("budgets");
  const [selectedYearId, setSelectedYearId] = useState(directory.defaultYearId);
  const [accounts, setAccounts] = useState<CoaAccount[]>([]);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [selectedBudgetId, setSelectedBudgetId] = useState("");
  const [varianceRows, setVarianceRows] = useState<VarianceRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRecord[]>([]);
  const [exceptions, setExceptions] = useState<Array<Record<string, unknown>>>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Create Budget Modal
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [budgetName, setBudgetName] = useState("");

  // Create Bank Account Modal
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankCoaId, setBankCoaId] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankLabel, setBankLabel] = useState("");
  const [bankLast4, setBankLast4] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");

  // CSV Import Modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importBankId, setImportBankId] = useState("");
  const [importFilename, setImportFilename] = useState("statement.csv");
  const [importCsvContent, setImportCsvContent] = useState("");

  useEffect(() => {
    let active = true;

    async function loadData() {
      try {
        const [accRes, bRes, bankRes, excRes, anomRes] = await Promise.allSettled([
          financeApi.listAccounts(),
          financeApi.listBudgets(selectedYearId || undefined),
          financeApi.listBankAccounts(),
          financeApi.listReconciliationExceptions(),
          financeApi.listAnomalies(),
        ]);

        if (!active) return;

        if (accRes.status === "fulfilled") {
          setAccounts(accRes.value.accounts ?? accRes.value.items ?? []);
        }
        if (bRes.status === "fulfilled") {
          const list = Array.isArray(bRes.value) ? bRes.value : (bRes.value.items ?? []);
          setBudgets(list);
          setSelectedBudgetId((prev) => prev || list[0]?.id || "");
        }
        if (bankRes.status === "fulfilled" && Array.isArray(bankRes.value)) {
          setBankAccounts(bankRes.value);
          setImportBankId((prev) => prev || bankRes.value[0]?.id || "");
        }
        if (excRes.status === "fulfilled") {
          setExceptions(excRes.value.items ?? []);
        }
        if (anomRes.status === "fulfilled") {
          setAnomalies(Array.isArray(anomRes.value) ? anomRes.value : (anomRes.value.items ?? []));
        }
      } catch (err) {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load treasury data.",
        });
      }
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [selectedYearId, reloadTick]);

  useEffect(() => {
    if (!selectedBudgetId) return;
    let active = true;

    async function loadVariance() {
      try {
        const res = await financeApi.getBudgetVariance(selectedBudgetId);
        if (!active) return;
        setVarianceRows(parseVarianceRows(res));
      } catch {
        if (active) setVarianceRows([]);
      }
    }

    void loadVariance();
    return () => {
      active = false;
    };
  }, [selectedBudgetId, reloadTick]);

  async function handleCreateBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedYearId) {
      setBanner({ tone: "error", message: "Select a Financial Year before creating a budget." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createBudget({
        name: budgetName.trim(),
        financial_year_id: selectedYearId,
      });
      setBanner({ tone: "success", message: `Budget "${budgetName.trim()}" created.` });
      setBudgetModalOpen(false);
      setBudgetName("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create budget.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveBudget(budgetId: string) {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.approveBudget(budgetId);
      setBanner({ tone: "success", message: "Budget approved and locked for variance tracking." });
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Budget approval failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBankAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createBankAccount({
        coa_account_id: bankCoaId,
        bank_name: bankName.trim(),
        account_label: bankLabel.trim(),
        account_number_last4: bankLast4.trim(),
        ifsc: bankIfsc.trim() || undefined,
      });
      setBanner({ tone: "success", message: `Bank account "${bankLabel.trim()}" linked.` });
      setBankModalOpen(false);
      setBankName("");
      setBankLabel("");
      setBankLast4("");
      setBankIfsc("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to link bank account.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!importBankId || !importCsvContent.trim()) {
      setBanner({ tone: "error", message: "Select a bank account and paste CSV statement rows." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.importBankStatementCsv({
        bank_account_id: importBankId,
        filename: importFilename.trim() || "statement.csv",
        content: importCsvContent,
      });
      setBanner({ tone: "success", message: "Bank statement CSV imported for reconciliation." });
      setImportModalOpen(false);
      setImportCsvContent("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Bank CSV import failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAutoMatch(bankAccountId: string) {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.runBankMatch(bankAccountId);
      setBanner({
        tone: "success",
        message: "Auto-matching completed. Review any remaining reconciliation exceptions below.",
      });
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Auto-match failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunScan() {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.scanAnomalies();
      setBanner({ tone: "success", message: "Anomaly detection scan finished." });
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Anomaly scan failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  const bankCoaOptions = accounts.filter(
    (a) => a.account_type === "asset" || a.sub_type === "bank",
  );

  return (
    <div className="space-y-5">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      <FinCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "budgets", label: `Budgets & Variance (${budgets.length})` },
                { id: "bank", label: `Bank & Reconciliation (${bankAccounts.length})` },
                { id: "anomalies", label: `Risk & Anomalies (${anomalies.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={activeTab === t.id ? "fin-btn-primary" : "fin-btn-ghost"}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              className="fin-select w-auto min-w-[180px]"
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
            >
              {directory.financialYears.map((fy) => (
                <option key={fy.id} value={fy.id}>
                  {fy.name}
                </option>
              ))}
            </select>

            {activeTab === "budgets" && directory.canPost ? (
              <button
                type="button"
                className="fin-btn-gold"
                onClick={() => setBudgetModalOpen(true)}
              >
                + New Budget
              </button>
            ) : null}

            {activeTab === "bank" && directory.canPost ? (
              <>
                <button
                  type="button"
                  className="fin-btn-ghost"
                  onClick={() => setImportModalOpen(true)}
                >
                  Import Bank CSV
                </button>
                <button
                  type="button"
                  className="fin-btn-gold"
                  onClick={() => setBankModalOpen(true)}
                >
                  + Link Bank Account
                </button>
              </>
            ) : null}

            {activeTab === "anomalies" ? (
              <button
                type="button"
                className="fin-btn-gold"
                disabled={busy}
                onClick={handleRunScan}
              >
                {busy ? "Scanning..." : "Run Risk Scan"}
              </button>
            ) : null}
          </div>
        </div>
      </FinCard>

      {activeTab === "budgets" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">School Budgets</h2>
            {budgets.length === 0 ? (
              <EmptyState
                title="No Budgets Defined"
                description="Create an annual operating or capital budget for the selected financial year."
              />
            ) : (
              <div className="space-y-2.5">
                {budgets.map((b) => (
                  <div
                    key={b.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition ${
                      selectedBudgetId === b.id
                        ? "border-[#c8a24a] bg-amber-50/40"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => setSelectedBudgetId(b.id)}
                    >
                      <p className="font-semibold text-[#0f1e3c]">{b.name}</p>
                      <p className="text-xs text-slate-500">
                        Total:{" "}
                        {b.total_budget_paise != null
                          ? formatInrFromPaise(b.total_budget_paise)
                          : "—"}
                      </p>
                    </button>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={b.status === "approved" ? "emerald" : "amber"}>
                        {b.status}
                      </StatusBadge>
                      {directory.canApprove && b.status !== "approved" ? (
                        <button
                          type="button"
                          className="fin-btn-primary px-2.5 py-1 text-xs"
                          disabled={busy}
                          onClick={() => handleApproveBudget(b.id)}
                        >
                          Approve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FinCard>

          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Budget vs Actual Variance</h2>
            {varianceRows.length === 0 ? (
              <EmptyState
                title="No Variance Lines Yet"
                description="Select an approved budget with ledger postings to monitor utilization and over-budget alerts."
              />
            ) : (
              <div className="space-y-4">
                {varianceRows.map((row, idx) => (
                  <VarianceBar
                    key={`${row.label}-${idx}`}
                    label={row.label}
                    budgetPaise={row.budgetPaise}
                    actualPaise={row.actualPaise}
                  />
                ))}
              </div>
            )}
          </FinCard>
        </div>
      ) : null}

      {activeTab === "bank" ? (
        <div className="space-y-5">
          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Connected Bank Accounts</h2>
            {bankAccounts.length === 0 ? (
              <EmptyState
                title="No Bank Accounts Linked"
                description="Link school bank accounts to Chart of Accounts asset ledgers to import statements and auto-reconcile."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Account Label</th>
                      <th>Bank</th>
                      <th>Last 4</th>
                      <th>IFSC</th>
                      <th className="text-right">Reconciliation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bankAccounts.map((b) => (
                      <tr key={b.id}>
                        <td className="font-semibold text-[#0f1e3c]">{b.account_label}</td>
                        <td className="text-slate-700">{b.bank_name}</td>
                        <td className="font-mono text-xs">•••• {b.account_number_last4}</td>
                        <td className="font-mono text-xs text-slate-600">{b.ifsc || "—"}</td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="fin-btn-primary px-3 py-1 text-xs"
                            disabled={busy}
                            onClick={() => handleRunAutoMatch(b.id)}
                          >
                            Run Auto-Match
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </FinCard>

          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">
              Unmatched Reconciliation Exceptions ({exceptions.length})
            </h2>
            {exceptions.length === 0 ? (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-800">
                No unmatched bank statement exceptions pending review.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Description / Reference</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exceptions.map((ex, idx) => (
                      <tr key={String(ex.id ?? idx)}>
                        <td className="font-mono text-xs">
                          {String(ex.txn_date ?? ex.statement_date ?? "—")}
                        </td>
                        <td className="text-slate-700">
                          {String(ex.description ?? ex.reference ?? "Unmatched bank line")}
                        </td>
                        <td className="text-right font-mono font-semibold text-[#0f1e3c]">
                          {formatInrFromPaise(
                            typeof ex.amount_paise === "number" ? ex.amount_paise : 0,
                          )}
                        </td>
                        <td>
                          <StatusBadge tone="amber">
                            {String(ex.status ?? "unmatched")}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </FinCard>
        </div>
      ) : null}

      {activeTab === "anomalies" ? (
        <FinCard className="p-5">
          <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">
            Detected Financial Risk & Ledger Anomalies
          </h2>
          {anomalies.length === 0 ? (
            <EmptyState
              title="No Financial Anomalies Flagged"
              description="Run a risk scan to check for duplicate vouchers, round-number outliers, backdated entries, or weekend postings."
            />
          ) : (
            <div className="space-y-2.5">
              {anomalies.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#0f1e3c]">
                      {a.title ?? a.category ?? "Ledger Risk Flag"}
                    </p>
                    {a.description ? (
                      <p className="text-xs text-slate-600">{a.description}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      tone={
                        a.severity === "high" || a.severity === "critical"
                          ? "rose"
                          : a.severity === "medium"
                            ? "amber"
                            : "sky"
                      }
                    >
                      {a.severity ?? "info"}
                    </StatusBadge>
                    <StatusBadge tone="slate">{a.status ?? "open"}</StatusBadge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </FinCard>
      ) : null}

      <ModalDialog
        open={budgetModalOpen}
        title="Create Annual Budget"
        subtitle="Creates a draft budget for the selected financial year."
        onClose={() => setBudgetModalOpen(false)}
      >
        <form onSubmit={handleCreateBudget} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Budget Name</label>
            <input
              type="text"
              className="fin-input"
              placeholder="e.g. FY 2026-27 Main Campus Operating Budget"
              value={budgetName}
              onChange={(e) => setBudgetName(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setBudgetModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Create Budget
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={bankModalOpen}
        title="Link School Bank Account"
        subtitle="Connects a bank account to its corresponding Chart of Accounts asset ledger."
        onClose={() => setBankModalOpen(false)}
      >
        <form onSubmit={handleCreateBankAccount} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Chart of Accounts Asset Ledger
            </label>
            <select
              className="fin-select"
              value={bankCoaId}
              onChange={(e) => setBankCoaId(e.target.value)}
              required
            >
              <option value="">Select bank ledger...</option>
              {bankCoaOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} · {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Bank Name</label>
              <input
                type="text"
                className="fin-input"
                placeholder="e.g. State Bank of India"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Account Label
              </label>
              <input
                type="text"
                className="fin-input"
                placeholder="e.g. SBI Main Fee Collection A/c"
                value={bankLabel}
                onChange={(e) => setBankLabel(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Last 4 Digits
              </label>
              <input
                type="text"
                maxLength={4}
                pattern="\d{4}"
                className="fin-input font-mono"
                placeholder="4821"
                value={bankLast4}
                onChange={(e) => setBankLast4(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                IFSC (Optional)
              </label>
              <input
                type="text"
                className="fin-input font-mono"
                placeholder="SBIN0001234"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="fin-btn-ghost" onClick={() => setBankModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Link Account
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={importModalOpen}
        title="Import Bank Statement CSV"
        subtitle="Paste CSV rows (date, description, debit, credit, balance) to stage reconciliation lines."
        onClose={() => setImportModalOpen(false)}
      >
        <form onSubmit={handleImportCsv} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Bank Account
              </label>
              <select
                className="fin-select"
                value={importBankId}
                onChange={(e) => setImportBankId(e.target.value)}
                required
              >
                <option value="">Select bank account...</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.account_label} (•••• {b.account_number_last4})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Filename</label>
              <input
                type="text"
                className="fin-input"
                value={importFilename}
                onChange={(e) => setImportFilename(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">CSV Content</label>
            <textarea
              className="fin-textarea font-mono text-xs"
              rows={6}
              placeholder="date,description,debit,credit,reference&#10;2026-04-05,NEFT Electricity Board,18500,0,UTR99182"
              value={importCsvContent}
              onChange={(e) => setImportCsvContent(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setImportModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-gold" disabled={busy}>
              {busy ? "Importing..." : "Import Statement"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import {
  financeApi,
  type AccountSubType,
  type AccountType,
  type CoaAccount,
  type CostCentreRecord,
  type FinancialYearRecord,
  type TaxCodeRecord,
} from "../_lib/api";
import type { FinanceDirectory } from "../_lib/directory";
import {
  EmptyState,
  FinCard,
  InlineBanner,
  ModalDialog,
  StatusBadge,
} from "../_components/FinanceUI";

const ACCOUNT_TYPES: AccountType[] = ["asset", "liability", "equity", "income", "expense"];

export function AccountsConsole({ directory }: { directory: FinanceDirectory }) {
  const [activeTab, setActiveTab] = useState<"coa" | "cost_centres" | "tax" | "periods">("coa");
  const [accounts, setAccounts] = useState<CoaAccount[]>([]);
  const [costCentres, setCostCentres] = useState<CostCentreRecord[]>([]);
  const [taxCodes, setTaxCodes] = useState<TaxCodeRecord[]>([]);
  const [financialYears, setFinancialYears] = useState<FinancialYearRecord[]>(
    directory.financialYears,
  );
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Create Account Modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("expense");
  const [accSubType, setAccSubType] = useState<AccountSubType>("operating_expense");
  const [gstTreatment, setGstTreatment] = useState<
    "exempt_education" | "taxable" | "non_gst" | "not_applicable"
  >("exempt_education");

  // Create Cost Centre Modal
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [ccCode, setCcCode] = useState("");
  const [ccName, setCcName] = useState("");
  const [ccCampus, setCcCampus] = useState("MAIN");

  // Create Tax Code Modal
  const [taxModalOpen, setTaxModalOpen] = useState(false);
  const [taxCode, setTaxCode] = useState("");
  const [taxName, setTaxName] = useState("");
  const [taxType, setTaxType] = useState<
    "gst" | "cgst" | "sgst" | "igst" | "tds" | "cess" | "exempt"
  >("gst");
  const [taxRatePct, setTaxRatePct] = useState("18");
  const [taxLedgerId, setTaxLedgerId] = useState("");

  // Create Financial Year Modal
  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [fyName, setFyName] = useState("FY 2026-27");
  const [fyStartsOn, setFyStartsOn] = useState("2026-04-01");
  const [fyEndsOn, setFyEndsOn] = useState("2027-03-31");
  const [fyEntity, setFyEntity] = useState<
    "trust" | "society" | "section8" | "private" | "other"
  >("trust");

  // Period Reopen Request Modal
  const [reopenPeriodId, setReopenPeriodId] = useState<string | null>(null);
  const [reopenReason, setReopenReason] = useState("");

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);
      try {
        const [accRes, ccRes, taxRes, fyRes] = await Promise.allSettled([
          financeApi.listAccounts(),
          financeApi.listCostCentres(),
          financeApi.listTaxCodes(),
          financeApi.listFinancialYears(),
        ]);
        if (!active) return;

        if (accRes.status === "fulfilled") {
          setAccounts(accRes.value.accounts ?? accRes.value.items ?? []);
        }
        if (ccRes.status === "fulfilled") {
          setCostCentres(ccRes.value.items ?? []);
        }
        if (taxRes.status === "fulfilled") {
          setTaxCodes(taxRes.value.items ?? []);
        }
        if (fyRes.status === "fulfilled" && Array.isArray(fyRes.value)) {
          setFinancialYears(fyRes.value);
        }
      } catch (err) {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load chart of accounts.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const filteredAccounts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return accounts.filter((a) => {
      if (typeFilter !== "all" && a.account_type !== typeFilter) return false;
      if (!q) return true;
      return (
        a.account_code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        String(a.sub_type ?? "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [accounts, typeFilter, searchTerm]);

  async function handleSeedDefaultCoa() {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.seedDefaultCoa();
      setBanner({
        tone: "success",
        message: "Default Indian School Chart of Accounts seeded successfully.",
      });
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to seed default Chart of Accounts.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createAccount({
        account_code: accCode.trim(),
        name: accName.trim(),
        account_type: accType,
        sub_type: accSubType,
        gst_treatment: gstTreatment,
      });
      setBanner({ tone: "success", message: `Ledger account ${accCode.trim()} created.` });
      setAccModalOpen(false);
      setAccCode("");
      setAccName("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create account.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCostCentre(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createCostCentre({
        code: ccCode.trim(),
        name: ccName.trim(),
        campus_code: ccCampus.trim() || "MAIN",
      });
      setBanner({ tone: "success", message: `Cost centre ${ccCode.trim()} created.` });
      setCcModalOpen(false);
      setCcCode("");
      setCcName("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create cost centre.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTaxCode(e: React.FormEvent) {
    e.preventDefault();
    const ratePct = Number(taxRatePct);
    if (Number.isNaN(ratePct) || ratePct < 0 || ratePct > 100) {
      setBanner({ tone: "error", message: "Enter a valid tax rate between 0 and 100%." });
      return;
    }
    if (!taxLedgerId) {
      setBanner({ tone: "error", message: "Select a statutory ledger account for this tax code." });
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createTaxCode({
        code: taxCode.trim(),
        name: taxName.trim(),
        tax_type: taxType,
        rate_bps: Math.round(ratePct * 100),
        ledger_account_id: taxLedgerId,
      });
      setBanner({ tone: "success", message: `Tax code ${taxCode.trim()} created.` });
      setTaxModalOpen(false);
      setTaxCode("");
      setTaxName("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create tax code.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFinancialYear(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createFinancialYear({
        name: fyName.trim(),
        starts_on: fyStartsOn,
        ends_on: fyEndsOn,
        legal_entity_type: fyEntity,
      });
      setBanner({
        tone: "success",
        message: `Financial year ${fyName.trim()} created with monthly accounting periods.`,
      });
      setFyModalOpen(false);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create financial year.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handlePeriodAction(periodId: string, action: "lock" | "close" | "reopen") {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.setPeriodStatus(periodId, action);
      setBanner({
        tone: "success",
        message: `Accounting period updated (${action}). Reload page to inspect refreshed period list.`,
      });
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : `Failed to ${action} accounting period.`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReopenRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!reopenPeriodId || !reopenReason.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.requestPeriodReopen({
        period_id: reopenPeriodId,
        reason: reopenReason.trim(),
      });
      setBanner({
        tone: "success",
        message: "Period reopen request submitted for Principal / Trustee approval.",
      });
      setReopenPeriodId(null);
      setReopenReason("");
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit reopen request.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideReopen(requestId: string, decision: "approved" | "rejected") {
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.decidePeriodReopen(requestId, {
        decision,
        decision_reason:
          decision === "approved"
            ? "Approved by finance authority for audit adjustment"
            : "Rejected by finance authority",
      });
      setBanner({
        tone: "success",
        message: `Period reopen request ${decision}.`,
      });
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to record reopen decision.",
      });
    } finally {
      setBusy(false);
    }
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

      <FinCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "coa", label: `Chart of Accounts (${accounts.length})` },
                { id: "cost_centres", label: `Cost Centres (${costCentres.length})` },
                { id: "tax", label: `GST & TDS Codes (${taxCodes.length})` },
                { id: "periods", label: `FY & Periods (${financialYears.length})` },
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

          <div className="flex flex-wrap gap-2">
            {activeTab === "coa" && directory.canPost ? (
              <>
                <button
                  type="button"
                  className="fin-btn-ghost"
                  disabled={busy}
                  onClick={handleSeedDefaultCoa}
                >
                  Seed Indian School CoA
                </button>
                <button
                  type="button"
                  className="fin-btn-gold"
                  onClick={() => setAccModalOpen(true)}
                >
                  + New Account
                </button>
              </>
            ) : null}
            {activeTab === "cost_centres" && directory.canPost ? (
              <button type="button" className="fin-btn-gold" onClick={() => setCcModalOpen(true)}>
                + New Cost Centre
              </button>
            ) : null}
            {activeTab === "tax" && directory.canPost ? (
              <button type="button" className="fin-btn-gold" onClick={() => setTaxModalOpen(true)}>
                + New Tax Code
              </button>
            ) : null}
            {activeTab === "periods" && directory.canApprove ? (
              <button type="button" className="fin-btn-gold" onClick={() => setFyModalOpen(true)}>
                + New Financial Year
              </button>
            ) : null}
          </div>
        </div>
      </FinCard>

      {activeTab === "coa" ? (
        <FinCard className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={typeFilter === "all" ? "fin-btn-primary text-xs" : "fin-btn-ghost text-xs"}
                onClick={() => setTypeFilter("all")}
              >
                All ({accounts.length})
              </button>
              {ACCOUNT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  className={
                    typeFilter === type ? "fin-btn-primary text-xs" : "fin-btn-ghost text-xs"
                  }
                  onClick={() => setTypeFilter(type)}
                >
                  {type.charAt(0).toUpperCase() + type.slice(1)} (
                  {accounts.filter((a) => a.account_type === type).length})
                </button>
              ))}
            </div>
            <input
              type="search"
              className="fin-input max-w-xs"
              placeholder="Search code or ledger name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {loading ? (
            <p className="text-sm text-slate-500">Loading Chart of Accounts...</p>
          ) : filteredAccounts.length === 0 ? (
            <EmptyState
              title="No Accounts Found"
              description="Seed the standard Indian School Chart of Accounts (Assets, Liabilities, Corpus/Equity, Fee Income, Operating Expenses) or create a custom ledger."
              action={
                directory.canPost ? (
                  <button
                    type="button"
                    className="fin-btn-primary"
                    disabled={busy}
                    onClick={handleSeedDefaultCoa}
                  >
                    Seed Default Indian School CoA
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Account Name</th>
                    <th>Type</th>
                    <th>Sub-Type</th>
                    <th>GST Treatment</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAccounts.map((a) => (
                    <tr key={a.id}>
                      <td className="font-mono font-bold text-[#0f1e3c]">{a.account_code}</td>
                      <td className="font-semibold text-[#0f1e3c]">{a.name}</td>
                      <td>
                        <StatusBadge
                          tone={
                            a.account_type === "asset"
                              ? "sky"
                              : a.account_type === "income"
                                ? "emerald"
                                : a.account_type === "expense"
                                  ? "rose"
                                  : a.account_type === "equity"
                                    ? "gold"
                                    : "amber"
                          }
                        >
                          {a.account_type}
                        </StatusBadge>
                      </td>
                      <td className="text-xs text-slate-600">
                        {String(a.sub_type ?? "other").replace(/_/g, " ")}
                      </td>
                      <td className="text-xs text-slate-600">
                        {String(a.gst_treatment ?? "not_applicable").replace(/_/g, " ")}
                      </td>
                      <td>
                        <StatusBadge tone={a.is_active === false ? "slate" : "emerald"}>
                          {a.is_active === false ? "inactive" : "active"}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FinCard>
      ) : null}

      {activeTab === "cost_centres" ? (
        <FinCard className="p-5">
          {costCentres.length === 0 ? (
            <EmptyState
              title="No Cost Centres Configured"
              description="Add campus or department cost centres to enable multi-campus financial consolidation."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Cost Centre Name</th>
                    <th>Campus Code</th>
                  </tr>
                </thead>
                <tbody>
                  {costCentres.map((cc) => (
                    <tr key={cc.id}>
                      <td className="font-mono font-bold text-[#0f1e3c]">{cc.code}</td>
                      <td className="font-semibold text-[#0f1e3c]">{cc.name}</td>
                      <td>
                        <StatusBadge tone="navy">{cc.campus_code}</StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FinCard>
      ) : null}

      {activeTab === "tax" ? (
        <FinCard className="p-5">
          {taxCodes.length === 0 ? (
            <EmptyState
              title="No Tax Codes Configured"
              description="Define GST, CGST/SGST, IGST, or TDS codes mapped to statutory liability ledgers."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Tax Name</th>
                    <th>Type</th>
                    <th className="text-right">Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {taxCodes.map((t) => (
                    <tr key={t.id}>
                      <td className="font-mono font-bold text-[#0f1e3c]">{t.code}</td>
                      <td className="font-semibold text-[#0f1e3c]">{t.name}</td>
                      <td>
                        <StatusBadge tone={t.tax_type === "tds" ? "amber" : "sky"}>
                          {t.tax_type.toUpperCase()}
                        </StatusBadge>
                      </td>
                      <td className="text-right font-mono font-semibold text-[#0f1e3c]">
                        {(t.rate_bps / 100).toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FinCard>
      ) : null}

      {activeTab === "periods" ? (
        <div className="space-y-5">
          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Financial Years</h2>
            {financialYears.length === 0 ? (
              <EmptyState
                title="No Financial Years"
                description="Create an April–March Indian financial year to initialize monthly accounting periods."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Starts On</th>
                      <th>Ends On</th>
                      <th>Entity</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {financialYears.map((fy) => (
                      <tr key={fy.id}>
                        <td className="font-semibold text-[#0f1e3c]">{fy.name}</td>
                        <td className="font-mono text-xs">{fy.starts_on}</td>
                        <td className="font-mono text-xs">{fy.ends_on}</td>
                        <td className="capitalize text-slate-600">
                          {fy.legal_entity_type ?? "trust"}
                        </td>
                        <td>
                          <StatusBadge tone={fy.status === "open" ? "emerald" : "slate"}>
                            {fy.status ?? "open"}
                          </StatusBadge>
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
              Accounting Periods & Close Controls
            </h2>
            {directory.periods.length === 0 ? (
              <EmptyState
                title="No Accounting Periods Found"
                description="Accounting periods are automatically generated when a Financial Year is created."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Range</th>
                      <th>Status</th>
                      <th className="text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {directory.periods.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold text-[#0f1e3c]">{p.name}</td>
                        <td className="font-mono text-xs text-slate-600">
                          {p.starts_on} → {p.ends_on}
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              p.status === "open"
                                ? "emerald"
                                : p.status === "soft_locked" || p.status === "locked"
                                  ? "amber"
                                  : "rose"
                            }
                          >
                            {p.status}
                          </StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {p.status === "open" && directory.canApprove ? (
                              <>
                                <button
                                  type="button"
                                  className="fin-btn-ghost px-2.5 py-1 text-xs"
                                  disabled={busy}
                                  onClick={() => handlePeriodAction(p.id, "lock")}
                                >
                                  Lock
                                </button>
                                <button
                                  type="button"
                                  className="fin-btn-primary px-2.5 py-1 text-xs"
                                  disabled={busy}
                                  onClick={() => handlePeriodAction(p.id, "close")}
                                >
                                  Close
                                </button>
                              </>
                            ) : null}
                            {p.status !== "open" && directory.canPost ? (
                              <button
                                type="button"
                                className="fin-btn-ghost px-2.5 py-1 text-xs"
                                onClick={() => {
                                  setReopenPeriodId(p.id);
                                  setReopenReason("");
                                }}
                              >
                                Request Reopen
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </FinCard>

          {directory.reopenRequests.length > 0 ? (
            <FinCard className="p-5">
              <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Period Reopen Requests</h2>
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Requested</th>
                      <th className="text-right">Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {directory.reopenRequests.map((r) => (
                      <tr key={r.id}>
                        <td className="text-slate-700">{r.reason}</td>
                        <td>
                          <StatusBadge
                            tone={
                              r.status === "approved"
                                ? "emerald"
                                : r.status === "rejected"
                                  ? "rose"
                                  : "amber"
                            }
                          >
                            {r.status}
                          </StatusBadge>
                        </td>
                        <td className="font-mono text-xs text-slate-500">
                          {r.created_at.slice(0, 10)}
                        </td>
                        <td className="text-right">
                          {directory.canApprove && r.status === "pending" ? (
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                className="fin-btn-primary px-2.5 py-1 text-xs"
                                disabled={busy}
                                onClick={() => handleDecideReopen(r.id, "approved")}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="fin-btn-ghost px-2.5 py-1 text-xs text-rose-700"
                                disabled={busy}
                                onClick={() => handleDecideReopen(r.id, "rejected")}
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FinCard>
          ) : null}
        </div>
      ) : null}

      <ModalDialog
        open={accModalOpen}
        title="Create Ledger Account"
        subtitle="Add a new account to the school Chart of Accounts."
        onClose={() => setAccModalOpen(false)}
      >
        <form onSubmit={handleCreateAccount} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Account Code
              </label>
              <input
                type="text"
                className="fin-input font-mono"
                placeholder="e.g. 5210"
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Account Name
              </label>
              <input
                type="text"
                className="fin-input"
                placeholder="e.g. Science Lab Consumables"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Type</label>
              <select
                className="fin-select"
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Sub-Type</label>
              <select
                className="fin-select"
                value={accSubType}
                onChange={(e) => setAccSubType(e.target.value as AccountSubType)}
              >
                <option value="bank">Bank</option>
                <option value="upi_clearing">UPI Clearing</option>
                <option value="receivable">Receivable</option>
                <option value="payable">Payable</option>
                <option value="statutory">Statutory</option>
                <option value="corpus">Corpus</option>
                <option value="fee_income">Fee Income</option>
                <option value="operating_expense">Operating Expense</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                GST Treatment
              </label>
              <select
                className="fin-select"
                value={gstTreatment}
                onChange={(e) =>
                  setGstTreatment(
                    e.target.value as
                      | "exempt_education"
                      | "taxable"
                      | "non_gst"
                      | "not_applicable",
                  )
                }
              >
                <option value="exempt_education">Exempt Education</option>
                <option value="taxable">Taxable</option>
                <option value="non_gst">Non-GST</option>
                <option value="not_applicable">Not Applicable</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" className="fin-btn-ghost" onClick={() => setAccModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              {busy ? "Creating..." : "Create Account"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={ccModalOpen}
        title="Create Cost Centre"
        subtitle="Track campus or department income and expenditure separately."
        onClose={() => setCcModalOpen(false)}
      >
        <form onSubmit={handleCreateCostCentre} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Code</label>
            <input
              type="text"
              className="fin-input font-mono"
              placeholder="e.g. CC-NORTH"
              value={ccCode}
              onChange={(e) => setCcCode(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Name</label>
            <input
              type="text"
              className="fin-input"
              placeholder="e.g. North Wing Senior Secondary"
              value={ccName}
              onChange={(e) => setCcName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Campus Code</label>
            <input
              type="text"
              className="fin-input font-mono"
              value={ccCampus}
              onChange={(e) => setCcCampus(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="fin-btn-ghost" onClick={() => setCcModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Create Cost Centre
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={taxModalOpen}
        title="Create GST / TDS Tax Code"
        subtitle="Bind a statutory tax rate to a liability or receivable ledger."
        onClose={() => setTaxModalOpen(false)}
      >
        <form onSubmit={handleCreateTaxCode} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Code</label>
              <input
                type="text"
                className="fin-input font-mono"
                placeholder="e.g. GST18 or TDS194C"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Name</label>
              <input
                type="text"
                className="fin-input"
                placeholder="e.g. GST 18% Services"
                value={taxName}
                onChange={(e) => setTaxName(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Tax Type</label>
              <select
                className="fin-select"
                value={taxType}
                onChange={(e) =>
                  setTaxType(
                    e.target.value as
                      | "gst"
                      | "cgst"
                      | "sgst"
                      | "igst"
                      | "tds"
                      | "cess"
                      | "exempt",
                  )
                }
              >
                <option value="gst">GST</option>
                <option value="cgst">CGST</option>
                <option value="sgst">SGST</option>
                <option value="igst">IGST</option>
                <option value="tds">TDS</option>
                <option value="cess">Cess</option>
                <option value="exempt">Exempt</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Rate (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                className="fin-input font-mono"
                value={taxRatePct}
                onChange={(e) => setTaxRatePct(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Statutory Ledger Account
            </label>
            <select
              className="fin-select"
              value={taxLedgerId}
              onChange={(e) => setTaxLedgerId(e.target.value)}
              required
            >
              <option value="">Select statutory ledger...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} · {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="fin-btn-ghost" onClick={() => setTaxModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Create Tax Code
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={fyModalOpen}
        title="Create Financial Year"
        subtitle="Automatically creates monthly accounting periods for the selected range."
        onClose={() => setFyModalOpen(false)}
      >
        <form onSubmit={handleCreateFinancialYear} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Year Name</label>
            <input
              type="text"
              className="fin-input"
              value={fyName}
              onChange={(e) => setFyName(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Starts On</label>
              <input
                type="date"
                className="fin-input"
                value={fyStartsOn}
                onChange={(e) => setFyStartsOn(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ends On</label>
              <input
                type="date"
                className="fin-input"
                value={fyEndsOn}
                onChange={(e) => setFyEndsOn(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Legal Entity Type
            </label>
            <select
              className="fin-select"
              value={fyEntity}
              onChange={(e) =>
                setFyEntity(
                  e.target.value as "trust" | "society" | "section8" | "private" | "other",
                )
              }
            >
              <option value="trust">Educational Trust</option>
              <option value="society">Registered Society</option>
              <option value="section8">Section 8 Company</option>
              <option value="private">Private Limited</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="fin-btn-ghost" onClick={() => setFyModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Create Financial Year
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(reopenPeriodId)}
        title="Request Period Reopen"
        subtitle="Closed or locked periods require Principal / Trustee approval to reopen."
        onClose={() => setReopenPeriodId(null)}
      >
        <form onSubmit={handleSubmitReopenRequest} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Audit Justification
            </label>
            <textarea
              className="fin-textarea"
              rows={3}
              placeholder="Specify the statutory or audit adjustment requiring period reopen..."
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setReopenPeriodId(null)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              Submit Request
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

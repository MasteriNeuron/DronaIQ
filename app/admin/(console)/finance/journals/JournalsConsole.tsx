"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildFinanceCsv,
  downloadCsv,
  financeApi,
  formatInrFromPaise,
  generateFinanceIdempotencyKey,
  parseRupeesToPaise,
  validateJournalBalance,
  type CoaAccount,
  type JournalEntryRecord,
  type LedgerRow,
  type TaxCodeRecord,
  type VoucherRecord,
  type VoucherType,
} from "../_lib/api";
import type { FinanceDirectory } from "../_lib/directory";
import {
  EmptyState,
  FinCard,
  InlineBanner,
  ModalDialog,
  StatusBadge,
} from "../_components/FinanceUI";

interface DraftJournalLine {
  key: string;
  account_id: string;
  debitRupees: string;
  creditRupees: string;
  line_memo: string;
}

function emptyLine(idx: number): DraftJournalLine {
  return {
    key: `line-${Date.now()}-${idx}`,
    account_id: "",
    debitRupees: "",
    creditRupees: "",
    line_memo: "",
  };
}

export function JournalsConsole({ directory }: { directory: FinanceDirectory }) {
  const [activeTab, setActiveTab] = useState<"journals" | "vouchers" | "ledger">("journals");
  const [selectedYearId, setSelectedYearId] = useState(directory.defaultYearId);
  const [accounts, setAccounts] = useState<CoaAccount[]>([]);
  const [taxCodes, setTaxCodes] = useState<TaxCodeRecord[]>([]);
  const [journals, setJournals] = useState<JournalEntryRecord[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);
  const [ledgerAccountId, setLedgerAccountId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Double-entry Journal Form
  const [entryDate, setEntryDate] = useState(directory.asOfDate);
  const [sourceType, setSourceType] = useState<"manual" | "opening_balance">("manual");
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<DraftJournalLine[]>([emptyLine(1), emptyLine(2)]);

  // Reversal Modal
  const [reverseTarget, setReverseTarget] = useState<JournalEntryRecord | null>(null);
  const [reversalDate, setReversalDate] = useState(directory.asOfDate);
  const [reversalReason, setReversalReason] = useState("");

  // Voucher Modal
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherType, setVoucherType] = useState<VoucherType>("expense");
  const [voucherDate, setVoucherDate] = useState(directory.asOfDate);
  const [partyName, setPartyName] = useState("");
  const [debitAccountId, setDebitAccountId] = useState("");
  const [creditAccountId, setCreditAccountId] = useState("");
  const [baseRupees, setBaseRupees] = useState("");
  const [taxCodeId, setTaxCodeId] = useState("");
  const [tdsCodeId, setTdsCodeId] = useState("");
  const [voucherNarration, setVoucherNarration] = useState("");

  // Voucher Decision Modal
  const [decideTarget, setDecideTarget] = useState<{
    voucher: VoucherRecord;
    decision: "approved" | "rejected";
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);
      try {
        const [accRes, taxRes, jRes, vRes, lRes] = await Promise.allSettled([
          financeApi.listAccounts(),
          financeApi.listTaxCodes(),
          financeApi.listJournals(selectedYearId ? { financial_year_id: selectedYearId } : {}),
          financeApi.listVouchers(),
          financeApi.getLedger({
            financial_year_id: selectedYearId || undefined,
            account_id: ledgerAccountId || undefined,
          }),
        ]);

        if (!active) return;

        if (accRes.status === "fulfilled") {
          setAccounts(accRes.value.accounts ?? accRes.value.items ?? []);
        }
        if (taxRes.status === "fulfilled") {
          setTaxCodes(taxRes.value.items ?? []);
        }
        if (jRes.status === "fulfilled") {
          setJournals(jRes.value.items ?? jRes.value.entries ?? []);
        }
        if (vRes.status === "fulfilled") {
          setVouchers(vRes.value.items ?? []);
        }
        if (lRes.status === "fulfilled") {
          setLedgerRows(lRes.value.items ?? []);
        }
      } catch (err) {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load accounting ledger data.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [selectedYearId, ledgerAccountId, reloadTick]);

  const parsedLines = useMemo(
    () =>
      lines.map((l) => ({
        account_id: l.account_id,
        debit_paise: l.debitRupees.trim() ? (parseRupeesToPaise(l.debitRupees) ?? -1) : 0,
        credit_paise: l.creditRupees.trim() ? (parseRupeesToPaise(l.creditRupees) ?? -1) : 0,
        line_memo: l.line_memo.trim() || undefined,
      })),
    [lines],
  );

  const balanceCheck = useMemo(() => {
    const hasInvalidAmount = parsedLines.some((l) => l.debit_paise < 0 || l.credit_paise < 0);
    if (hasInvalidAmount) {
      return {
        valid: false,
        totalDebitPaise: 0,
        totalCreditPaise: 0,
        diffPaise: 0,
        error: "Enter valid non-negative rupee amounts (up to 2 decimal places).",
      };
    }
    return validateJournalBalance(parsedLines);
  }, [parsedLines]);

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      map.set(a.id, `${a.account_code} · ${a.name}`);
    }
    return map;
  }, [accounts]);

  async function handlePostJournal(e: React.FormEvent) {
    e.preventDefault();
    if (!balanceCheck.valid) {
      setBanner({ tone: "error", message: balanceCheck.error ?? "Journal is not balanced." });
      return;
    }
    if (!narration.trim()) {
      setBanner({ tone: "error", message: "Narration is required before posting a journal." });
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      await financeApi.postJournal({
        entry_date: entryDate,
        source_type: sourceType,
        narration: narration.trim(),
        idempotency_key: generateFinanceIdempotencyKey("jrn"),
        lines: parsedLines,
      });
      setBanner({ tone: "success", message: "Double-entry journal posted to the general ledger." });
      setNarration("");
      setLines([emptyLine(1), emptyLine(2)]);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to post journal entry.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReverseJournal(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    if (!reversalReason.trim()) {
      setBanner({ tone: "error", message: "A reversal reason is mandatory for audit integrity." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.reverseJournal(reverseTarget.id, {
        reversal_date: reversalDate,
        reason: reversalReason.trim(),
      });
      setBanner({
        tone: "success",
        message: `Contra-reversal journal created for ${reverseTarget.entry_no}.`,
      });
      setReverseTarget(null);
      setReversalReason("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Journal reversal failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateVoucher(e: React.FormEvent) {
    e.preventDefault();
    const basePaise = parseRupeesToPaise(baseRupees);
    if (!basePaise || basePaise <= 0) {
      setBanner({ tone: "error", message: "Enter a positive base amount in INR." });
      return;
    }
    if (!debitAccountId || !creditAccountId || debitAccountId === creditAccountId) {
      setBanner({
        tone: "error",
        message: "Select two distinct Chart of Accounts ledgers for debit and credit.",
      });
      return;
    }
    if (!voucherNarration.trim()) {
      setBanner({ tone: "error", message: "Voucher narration is required." });
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      await financeApi.createVoucher({
        voucher_type: voucherType,
        voucher_date: voucherDate,
        party_name: partyName.trim() || undefined,
        debit_account_id: debitAccountId,
        credit_account_id: creditAccountId,
        base_amount_paise: basePaise,
        tax_code_id: taxCodeId || undefined,
        tds_code_id: tdsCodeId || undefined,
        narration: voucherNarration.trim(),
        idempotency_key: generateFinanceIdempotencyKey("vch"),
      });
      setBanner({
        tone: "success",
        message: "Voucher submitted to the maker-checker approval queue.",
      });
      setVoucherModalOpen(false);
      setPartyName("");
      setBaseRupees("");
      setVoucherNarration("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create voucher.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideVoucher(e: React.FormEvent) {
    e.preventDefault();
    if (!decideTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      await financeApi.decideVoucher(decideTarget.voucher.id, {
        decision: decideTarget.decision,
        decision_reason:
          decisionReason.trim() ||
          (decideTarget.decision === "approved" ? "Approved by finance authority" : "Rejected"),
      });
      setBanner({
        tone: "success",
        message: `Voucher ${decideTarget.voucher.voucher_no} marked ${decideTarget.decision}.`,
      });
      setDecideTarget(null);
      setDecisionReason("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Voucher decision failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleExportLedgerCsv() {
    const csv = buildFinanceCsv(
      [
        "Entry No",
        "Date",
        "Source",
        "Account Code",
        "Account Name",
        "Debit (INR)",
        "Credit (INR)",
        "Narration",
        "Line Memo",
      ],
      ledgerRows.map((r) => [
        r.entry_no,
        r.entry_date,
        r.source_type,
        r.account_code,
        r.account_name,
        (r.debit_paise / 100).toFixed(2),
        (r.credit_paise / 100).toFixed(2),
        r.narration,
        r.line_memo ?? "",
      ]),
    );
    downloadCsv(`general-ledger-${directory.asOfDate}.csv`, csv);
  }

  const gstCodes = taxCodes.filter((t) => t.tax_type !== "tds");
  const tdsCodes = taxCodes.filter((t) => t.tax_type === "tds");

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
                { id: "journals", label: `Double-Entry Journals (${journals.length})` },
                { id: "vouchers", label: `Vouchers & Approvals (${vouchers.length})` },
                { id: "ledger", label: `General Ledger (${ledgerRows.length})` },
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
              className="fin-select w-auto min-w-[190px]"
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
            >
              <option value="">All Financial Years</option>
              {directory.financialYears.map((fy) => (
                <option key={fy.id} value={fy.id}>
                  {fy.name}
                </option>
              ))}
            </select>
            {directory.canPost ? (
              <button
                type="button"
                className="fin-btn-gold"
                onClick={() => setVoucherModalOpen(true)}
              >
                + New Voucher
              </button>
            ) : null}
          </div>
        </div>
      </FinCard>

      {activeTab === "journals" ? (
        <div className="space-y-5">
          {directory.canPost ? (
            <FinCard className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#0f1e3c]">
                    Post Double-Entry Journal
                  </h2>
                  <p className="text-xs text-slate-500">
                    Immutable ledger entry — debits must equal credits to the exact paisa.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <StatusBadge tone={balanceCheck.valid ? "emerald" : "rose"}>
                    {balanceCheck.valid
                      ? "Balanced"
                      : `Diff: ${formatInrFromPaise(Math.abs(balanceCheck.diffPaise))}`}
                  </StatusBadge>
                  <span className="font-mono text-slate-700">
                    Dr {formatInrFromPaise(balanceCheck.totalDebitPaise)} · Cr{" "}
                    {formatInrFromPaise(balanceCheck.totalCreditPaise)}
                  </span>
                </div>
              </div>

              <form onSubmit={handlePostJournal} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Entry Date
                    </label>
                    <input
                      type="date"
                      className="fin-input"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Source Type
                    </label>
                    <select
                      className="fin-select"
                      value={sourceType}
                      onChange={(e) =>
                        setSourceType(e.target.value as "manual" | "opening_balance")
                      }
                    >
                      <option value="manual">Manual Journal</option>
                      <option value="opening_balance">Opening Balance</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Narration
                    </label>
                    <input
                      type="text"
                      className="fin-input"
                      placeholder="e.g. Monthly electricity accrual for Main Campus"
                      value={narration}
                      onChange={(e) => setNarration(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th className="min-w-[230px]">Account</th>
                        <th className="w-36">Debit (INR)</th>
                        <th className="w-36">Credit (INR)</th>
                        <th>Line Memo</th>
                        <th className="w-14" />
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, index) => (
                        <tr key={line.key}>
                          <td>
                            <select
                              className="fin-select"
                              value={line.account_id}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item, i) =>
                                    i === index ? { ...item, account_id: e.target.value } : item,
                                  ),
                                )
                              }
                            >
                              <option value="">Select CoA ledger...</option>
                              {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.account_code} · {a.name} ({a.account_type})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              className="fin-input font-mono"
                              placeholder="0.00"
                              value={line.debitRupees}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item, i) =>
                                    i === index
                                      ? { ...item, debitRupees: e.target.value, creditRupees: "" }
                                      : item,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              className="fin-input font-mono"
                              placeholder="0.00"
                              value={line.creditRupees}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item, i) =>
                                    i === index
                                      ? { ...item, creditRupees: e.target.value, debitRupees: "" }
                                      : item,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="fin-input"
                              placeholder="Optional memo"
                              value={line.line_memo}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item, i) =>
                                    i === index ? { ...item, line_memo: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            {lines.length > 2 ? (
                              <button
                                type="button"
                                className="text-xs font-semibold text-rose-600 hover:underline"
                                onClick={() =>
                                  setLines((prev) => prev.filter((_, i) => i !== index))
                                }
                              >
                                Remove
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {balanceCheck.error ? (
                  <p className="text-xs font-medium text-rose-700">{balanceCheck.error}</p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    className="fin-btn-ghost"
                    onClick={() => setLines((prev) => [...prev, emptyLine(prev.length + 1)])}
                  >
                    + Add Line
                  </button>
                  <button
                    type="submit"
                    className="fin-btn-primary"
                    disabled={busy || !balanceCheck.valid}
                  >
                    {busy ? "Posting..." : "Post Balanced Journal"}
                  </button>
                </div>
              </form>
            </FinCard>
          ) : null}

          <FinCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Posted Journal Register</h2>
            {loading ? (
              <p className="text-sm text-slate-500">Loading journals...</p>
            ) : journals.length === 0 ? (
              <EmptyState
                title="No Journals Posted Yet"
                description="Post your first manual or opening-balance journal above to populate the ledger."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Entry No</th>
                      <th>Date</th>
                      <th>Source</th>
                      <th>Narration</th>
                      <th>Status</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journals.map((j) => (
                      <tr key={j.id}>
                        <td className="font-mono font-semibold text-[#0f1e3c]">{j.entry_no}</td>
                        <td className="font-mono text-xs">{j.entry_date}</td>
                        <td>
                          <StatusBadge tone="sky">{j.source_type.replace("_", " ")}</StatusBadge>
                        </td>
                        <td className="max-w-md text-slate-700">{j.narration}</td>
                        <td>
                          <StatusBadge
                            tone={
                              j.status === "posted"
                                ? "emerald"
                                : j.status === "reversed"
                                  ? "rose"
                                  : "amber"
                            }
                          >
                            {j.status}
                          </StatusBadge>
                        </td>
                        <td className="text-right">
                          {directory.canPost && j.status === "posted" ? (
                            <button
                              type="button"
                              className="fin-btn-ghost text-xs"
                              onClick={() => {
                                setReverseTarget(j);
                                setReversalDate(directory.asOfDate);
                                setReversalReason("");
                              }}
                            >
                              Reverse
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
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

      {activeTab === "vouchers" ? (
        <FinCard className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">
                Payment, Receipt & Expense Vouchers
              </h2>
              <p className="text-xs text-slate-500">
                Maker-checker workflow: Accountants raise vouchers; Principal / Trustee approves
                for ledger posting.
              </p>
            </div>
          </div>

          {vouchers.length === 0 ? (
            <EmptyState
              title="No Vouchers Recorded"
              description="Create a payment, receipt, expense, income, or contra voucher using the button above."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Voucher No</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Party & Narration</th>
                    <th>Dr / Cr Accounts</th>
                    <th className="text-right">Base Amount</th>
                    <th>Status</th>
                    <th className="text-right">Approval</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((v) => (
                    <tr key={v.id}>
                      <td className="font-mono font-semibold text-[#0f1e3c]">{v.voucher_no}</td>
                      <td>
                        <StatusBadge tone="navy">{v.voucher_type}</StatusBadge>
                      </td>
                      <td className="font-mono text-xs">{v.voucher_date}</td>
                      <td>
                        <div className="font-semibold text-[#0f1e3c]">
                          {v.party_name || "Internal"}
                        </div>
                        <div className="text-xs text-slate-500">{v.narration}</div>
                      </td>
                      <td className="text-xs text-slate-600">
                        <div>Dr: {accountNameById.get(v.debit_account_id) ?? v.debit_account_id}</div>
                        <div>
                          Cr: {accountNameById.get(v.credit_account_id) ?? v.credit_account_id}
                        </div>
                      </td>
                      <td className="text-right font-mono font-semibold text-[#0f1e3c]">
                        {formatInrFromPaise(v.base_amount_paise)}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            v.status === "approved" || v.status === "posted"
                              ? "emerald"
                              : v.status === "rejected"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {v.status.replace("_", " ")}
                        </StatusBadge>
                      </td>
                      <td className="text-right">
                        {directory.canApprove &&
                        (v.status === "pending_approval" || v.status === "draft") ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              className="fin-btn-primary px-2.5 py-1 text-xs"
                              onClick={() => {
                                setDecideTarget({ voucher: v, decision: "approved" });
                                setDecisionReason("");
                              }}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="fin-btn-ghost px-2.5 py-1 text-xs text-rose-700"
                              onClick={() => {
                                setDecideTarget({ voucher: v, decision: "rejected" });
                                setDecisionReason("");
                              }}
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
          )}
        </FinCard>
      ) : null}

      {activeTab === "ledger" ? (
        <FinCard className="p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Filter by Ledger Account
                </label>
                <select
                  className="fin-select min-w-[250px]"
                  value={ledgerAccountId}
                  onChange={(e) => setLedgerAccountId(e.target.value)}
                >
                  <option value="">All Accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} · {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              className="fin-btn-ghost"
              disabled={ledgerRows.length === 0}
              onClick={handleExportLedgerCsv}
            >
              Export Ledger CSV
            </button>
          </div>

          {ledgerRows.length === 0 ? (
            <EmptyState
              title="No Ledger Postings Found"
              description="Select another account or post journals to inspect chronological debit/credit movements."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Entry No</th>
                    <th>Date</th>
                    <th>Account</th>
                    <th>Narration</th>
                    <th className="text-right">Debit</th>
                    <th className="text-right">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.map((row, idx) => (
                    <tr key={`${row.entry_no}-${row.account_code}-${idx}`}>
                      <td className="font-mono font-semibold text-[#0f1e3c]">{row.entry_no}</td>
                      <td className="font-mono text-xs">{row.entry_date}</td>
                      <td>
                        <span className="font-mono text-xs text-slate-500">{row.account_code}</span>{" "}
                        <span className="font-medium text-[#0f1e3c]">{row.account_name}</span>
                      </td>
                      <td className="text-xs text-slate-700">
                        <div>{row.narration}</div>
                        {row.line_memo ? (
                          <div className="text-slate-400">{row.line_memo}</div>
                        ) : null}
                      </td>
                      <td className="text-right font-mono text-emerald-700">
                        {row.debit_paise > 0 ? formatInrFromPaise(row.debit_paise) : "—"}
                      </td>
                      <td className="text-right font-mono text-rose-700">
                        {row.credit_paise > 0 ? formatInrFromPaise(row.credit_paise) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FinCard>
      ) : null}

      <ModalDialog
        open={Boolean(reverseTarget)}
        title={`Reverse Journal ${reverseTarget?.entry_no ?? ""}`}
        subtitle="Creates an immutable contra-entry reversing every debit and credit line."
        onClose={() => setReverseTarget(null)}
      >
        <form onSubmit={handleReverseJournal} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Reversal Date
            </label>
            <input
              type="date"
              className="fin-input"
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Mandatory Audit Reason
            </label>
            <textarea
              className="fin-textarea"
              rows={3}
              placeholder="Explain why this posted journal is being reversed..."
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setReverseTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              {busy ? "Reversing..." : "Confirm Reversal"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={voucherModalOpen}
        title="Create Accounting Voucher"
        subtitle="Submits a maker-checker voucher with optional GST and TDS codes."
        onClose={() => setVoucherModalOpen(false)}
      >
        <form onSubmit={handleCreateVoucher} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Voucher Type
              </label>
              <select
                className="fin-select"
                value={voucherType}
                onChange={(e) => setVoucherType(e.target.value as VoucherType)}
              >
                <option value="expense">Expense</option>
                <option value="payment">Payment</option>
                <option value="receipt">Receipt</option>
                <option value="income">Income</option>
                <option value="contra">Contra</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Voucher Date
              </label>
              <input
                type="date"
                className="fin-input"
                value={voucherDate}
                onChange={(e) => setVoucherDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Party / Vendor / Payee
              </label>
              <input
                type="text"
                className="fin-input"
                placeholder="e.g. UPPCL Electricity Board"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Base Amount (INR)
              </label>
              <input
                type="text"
                inputMode="decimal"
                className="fin-input font-mono"
                placeholder="25000.00"
                value={baseRupees}
                onChange={(e) => setBaseRupees(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Debit Account
              </label>
              <select
                className="fin-select"
                value={debitAccountId}
                onChange={(e) => setDebitAccountId(e.target.value)}
                required
              >
                <option value="">Select debit account...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Credit Account
              </label>
              <select
                className="fin-select"
                value={creditAccountId}
                onChange={(e) => setCreditAccountId(e.target.value)}
                required
              >
                <option value="">Select credit account...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                GST / Tax Code (Optional)
              </label>
              <select
                className="fin-select"
                value={taxCodeId}
                onChange={(e) => setTaxCodeId(e.target.value)}
              >
                <option value="">None</option>
                {gstCodes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} · {t.name} ({(t.rate_bps / 100).toFixed(2)}%)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                TDS Code (Optional)
              </label>
              <select
                className="fin-select"
                value={tdsCodeId}
                onChange={(e) => setTdsCodeId(e.target.value)}
              >
                <option value="">None</option>
                {tdsCodes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} · {t.name} ({(t.rate_bps / 100).toFixed(2)}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Narration</label>
            <textarea
              className="fin-textarea"
              rows={2}
              placeholder="Purpose and invoice reference..."
              value={voucherNarration}
              onChange={(e) => setVoucherNarration(e.target.value)}
              required
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setVoucherModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-gold" disabled={busy}>
              {busy ? "Submitting..." : "Submit Voucher"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(decideTarget)}
        title={`${decideTarget?.decision === "approved" ? "Approve" : "Reject"} Voucher ${
          decideTarget?.voucher.voucher_no ?? ""
        }`}
        subtitle="Maker-checker approval decision is recorded in the finance audit log."
        onClose={() => setDecideTarget(null)}
      >
        <form onSubmit={handleDecideVoucher} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Decision Reason / Remarks
            </label>
            <textarea
              className="fin-textarea"
              rows={3}
              placeholder="Add approval or rejection remarks..."
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
              required={decideTarget?.decision === "rejected"}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              onClick={() => setDecideTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="fin-btn-primary" disabled={busy}>
              {busy ? "Saving..." : "Confirm Decision"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

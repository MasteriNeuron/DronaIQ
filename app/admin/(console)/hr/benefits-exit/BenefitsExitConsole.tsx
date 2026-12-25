"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeFnfNetPayablePaise,
  formatInrFromPaise,
  generateHrIdempotencyKey,
  hrApi,
  parseRupeesToPaise,
  type FnfSettlementRecord,
  type ReimbursementRecord,
  type StaffLoanRecord,
  type StaffMember,
} from "../_lib/api";
import type { HrDirectory } from "../_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, ModalDialog, StatusBadge } from "../_components/HrUI";

type TabId = "loans" | "reimbursements" | "fnf";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.staff)) return obj.staff as T[];
  }
  return [];
}

function decisionTone(status: string): "emerald" | "amber" | "rose" | "sky" | "slate" {
  if (status === "approved" || status === "finalized" || status === "settled") return "emerald";
  if (status === "pending" || status === "draft") return "amber";
  if (status === "rejected") return "rose";
  if (status === "active") return "sky";
  return "slate";
}

export function BenefitsExitConsole({ directory }: { directory: HrDirectory }) {
  const [tab, setTab] = useState<TabId>("loans");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loans, setLoans] = useState<StaffLoanRecord[]>([]);
  const [reimbursements, setReimbursements] = useState<ReimbursementRecord[]>([]);
  const [fnfList, setFnfList] = useState<FnfSettlementRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Loan Modal
  const [showCreateLoan, setShowCreateLoan] = useState(false);
  const [loanStaffId, setLoanStaffId] = useState("");
  const [loanType, setLoanType] = useState<"loan" | "advance">("advance");
  const [loanPrincipalRs, setLoanPrincipalRs] = useState("15000");
  const [loanInstallments, setLoanInstallments] = useState("3");
  const [loanReason, setLoanReason] = useState("");

  // Recover Loan Modal
  const [recoveringLoan, setRecoveringLoan] = useState<StaffLoanRecord | null>(null);
  const [recoverAmountRs, setRecoverAmountRs] = useState("");

  // Reimbursement Modal
  const [showCreateReimb, setShowCreateReimb] = useState(false);
  const [reimbStaffId, setReimbStaffId] = useState("");
  const [reimbCategory, setReimbCategory] = useState<
    "travel" | "medical" | "books" | "training" | "food" | "communication" | "other"
  >("travel");
  const [reimbAmountRs, setReimbAmountRs] = useState("1200");
  const [reimbDesc, setReimbDesc] = useState("");
  const [reimbVaultKey, setReimbVaultKey] = useState("");

  // F&F Modal
  const [showCreateFnf, setShowCreateFnf] = useState(false);
  const [fnfStaffId, setFnfStaffId] = useState("");
  const [fnfSepDate, setFnfSepDate] = useState(directory.todayYmd);
  const [fnfUnpaidRs, setFnfUnpaidRs] = useState("0");
  const [fnfLeaveEncashRs, setFnfLeaveEncashRs] = useState("0");
  const [fnfGratuityRs, setFnfGratuityRs] = useState("0");
  const [fnfBonusRs, setFnfBonusRs] = useState("0");
  const [fnfLoanRecRs, setFnfLoanRecRs] = useState("0");
  const [fnfNoticeRecRs, setFnfNoticeRecRs] = useState("0");
  const [fnfNotes, setFnfNotes] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      hrApi.listStaff().catch(() => ({ items: [] })),
      hrApi.listLoans().catch(() => ({ items: [] })),
      hrApi.listReimbursements().catch(() => ({ items: [] })),
      hrApi.listFnfSettlements().catch(() => ({ items: [] })),
    ])
      .then(([staffRes, loansRes, reimbRes, fnfRes]) => {
        if (!active) return;
        setStaff(unwrapList<StaffMember>(staffRes));
        setLoans(unwrapList<StaffLoanRecord>(loansRes));
        setReimbursements(unwrapList<ReimbursementRecord>(reimbRes));
        setFnfList(unwrapList<FnfSettlementRecord>(fnfRes));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load benefits & exit records");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const staffMap = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const s of staff) map.set(s.id, s);
    return map;
  }, [staff]);

  const fnfPreview = useMemo(() => {
    return computeFnfNetPayablePaise({
      unpaid_salary_paise: parseRupeesToPaise(fnfUnpaidRs) ?? 0,
      leave_encashment_paise: parseRupeesToPaise(fnfLeaveEncashRs) ?? 0,
      gratuity_paise: parseRupeesToPaise(fnfGratuityRs) ?? 0,
      bonus_arrears_paise: parseRupeesToPaise(fnfBonusRs) ?? 0,
      loan_recovery_paise: parseRupeesToPaise(fnfLoanRecRs) ?? 0,
      notice_recovery_paise: parseRupeesToPaise(fnfNoticeRecRs) ?? 0,
    });
  }, [fnfUnpaidRs, fnfLeaveEncashRs, fnfGratuityRs, fnfBonusRs, fnfLoanRecRs, fnfNoticeRecRs]);

  const kpis = useMemo(() => {
    const outstandingLoans = loans.reduce(
      (sum, l) =>
        sum +
        (l.outstanding_paise ?? Math.max(0, l.principal_paise - (l.recovered_paise ?? 0))),
      0,
    );
    const pendingLoans = loans.filter((l) => l.status === "pending").length;
    const pendingReimb = reimbursements.filter((r) => r.status === "pending").length;
    const draftFnf = fnfList.filter((f) => f.status !== "finalized").length;
    return { outstandingLoans, pendingLoans, pendingReimb, draftFnf };
  }, [loans, reimbursements, fnfList]);

  async function handleCreateLoan(e: React.FormEvent) {
    e.preventDefault();
    const principal = parseRupeesToPaise(loanPrincipalRs);
    if (!loanStaffId || principal === null || !loanReason.trim()) {
      setError("Select staff, enter a valid principal amount, and provide a reason.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createLoan({
        staff_id: loanStaffId,
        loan_type: loanType,
        principal_paise: principal,
        total_installments: Math.max(1, Number(loanInstallments) || 1),
        reason: loanReason.trim(),
        idempotency_key: generateHrIdempotencyKey("loan"),
      });
      setShowCreateLoan(false);
      setLoanReason("");
      setSuccess("Staff loan/advance request submitted.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create loan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecideLoan(loanId: string, decision: "approved" | "rejected") {
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.decideLoan(loanId, {
        decision,
        decision_reason: decision === "approved" ? "Approved by HR/Principal" : "Rejected by HR/Principal",
      });
      setSuccess(`Loan ${decision}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to decide loan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecoverLoan(e: React.FormEvent) {
    e.preventDefault();
    if (!recoveringLoan) return;
    const amt = parseRupeesToPaise(recoverAmountRs);
    if (amt === null || amt <= 0) {
      setError("Enter a valid positive recovery amount.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.recoverLoan(recoveringLoan.id, {
        amount_paise: amt,
        idempotency_key: generateHrIdempotencyKey("loan-rec"),
      });
      setRecoveringLoan(null);
      setRecoverAmountRs("");
      setSuccess("Loan recovery installment posted.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to recover loan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateReimbursement(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseRupeesToPaise(reimbAmountRs);
    if (!reimbStaffId || amt === null || !reimbDesc.trim()) {
      setError("Select staff, enter a valid amount, and add a description.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createReimbursement({
        staff_id: reimbStaffId,
        category: reimbCategory,
        amount_paise: amt,
        description: reimbDesc.trim(),
        receipt_vault_key: reimbVaultKey.trim() || undefined,
        idempotency_key: generateHrIdempotencyKey("reimb"),
      });
      setShowCreateReimb(false);
      setReimbDesc("");
      setReimbVaultKey("");
      setSuccess("Reimbursement claim submitted.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit reimbursement");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecideReimbursement(id: string, decision: "approved" | "rejected") {
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.decideReimbursement(id, {
        decision,
        decision_reason: decision === "approved" ? "Approved for payout" : "Rejected",
      });
      setSuccess(`Reimbursement ${decision}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to decide reimbursement");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateFnf(e: React.FormEvent) {
    e.preventDefault();
    if (!fnfStaffId || !fnfSepDate) {
      setError("Select an employee and separation date.");
      return;
    }
    const unpaid = parseRupeesToPaise(fnfUnpaidRs);
    const encash = parseRupeesToPaise(fnfLeaveEncashRs);
    const gratuity = parseRupeesToPaise(fnfGratuityRs);
    const bonus = parseRupeesToPaise(fnfBonusRs);
    const loanRec = parseRupeesToPaise(fnfLoanRecRs);
    const noticeRec = parseRupeesToPaise(fnfNoticeRecRs);
    if (
      unpaid === null ||
      encash === null ||
      gratuity === null ||
      bonus === null ||
      loanRec === null ||
      noticeRec === null
    ) {
      setError("Enter valid non-negative rupee amounts for all F&F fields.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createFnfSettlement({
        staff_id: fnfStaffId,
        separation_date: fnfSepDate,
        unpaid_salary_paise: unpaid,
        leave_encashment_paise: encash,
        gratuity_paise: gratuity,
        bonus_arrears_paise: bonus,
        loan_recovery_paise: loanRec,
        notice_recovery_paise: noticeRec,
        notes: fnfNotes.trim() || undefined,
      });
      setShowCreateFnf(false);
      setFnfNotes("");
      setSuccess("Full & Final settlement draft created.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create F&F settlement");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFinalizeFnf(fnfId: string) {
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.finalizeFnfSettlement(fnfId);
      setSuccess("Full & Final settlement finalized.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to finalize F&F settlement");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile
          label="Outstanding Loans"
          value={formatInrFromPaise(kpis.outstandingLoans)}
          hint="Active principal balance"
          tone="navy"
        />
        <KpiTile label="Pending Loans" value={kpis.pendingLoans} hint="Awaiting approval" tone="amber" />
        <KpiTile label="Pending Reimbursements" value={kpis.pendingReimb} hint="Claims to review" tone="gold" />
        <KpiTile label="Open F&F Exits" value={kpis.draftFnf} hint="Pending finalization" tone="rose" />
      </div>

      <HrCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["loans", `Loans & Advances (${loans.length})`],
                ["reimbursements", `Reimbursements (${reimbursements.length})`],
                ["fnf", `F&F Exit Settlements (${fnfList.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "hr-btn-primary" : "hr-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "loans" ? (
              <button type="button" onClick={() => setShowCreateLoan(true)} className="hr-btn-gold">
                + New Loan / Advance
              </button>
            ) : null}
            {tab === "reimbursements" ? (
              <button type="button" onClick={() => setShowCreateReimb(true)} className="hr-btn-gold">
                + Submit Reimbursement
              </button>
            ) : null}
            {tab === "fnf" && directory.canManageHr ? (
              <button type="button" onClick={() => setShowCreateFnf(true)} className="hr-btn-gold">
                + Calculate F&F Exit
              </button>
            ) : null}
          </div>
        </div>
      </HrCard>

      {tab === "loans" ? (
        <HrCard className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading loans...</p>
          ) : loans.length === 0 ? (
            <EmptyState
              title="No staff loans or salary advances"
              description="Create a staff loan or salary advance and track EMI recoveries here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Type</th>
                    <th>Principal</th>
                    <th>Recovered / Outstanding</th>
                    <th>Installments</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.map((loan) => {
                    const member = staffMap.get(loan.staff_id);
                    const recovered = loan.recovered_paise ?? 0;
                    const outstanding =
                      loan.outstanding_paise ?? Math.max(0, loan.principal_paise - recovered);
                    return (
                      <tr key={loan.id}>
                        <td>
                          <div className="font-semibold text-slate-900">
                            {member ? member.full_name : loan.staff_id.slice(0, 8)}
                          </div>
                          <div className="text-xs text-slate-500">{loan.reason}</div>
                        </td>
                        <td className="capitalize">{loan.loan_type}</td>
                        <td className="font-semibold">{formatInrFromPaise(loan.principal_paise)}</td>
                        <td className="text-xs">
                          {formatInrFromPaise(recovered)} /{" "}
                          <strong className="text-[#0f1e3c]">{formatInrFromPaise(outstanding)}</strong>
                        </td>
                        <td>{loan.total_installments}</td>
                        <td>
                          <StatusBadge tone={decisionTone(loan.status)}>{loan.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex gap-1.5">
                            {loan.status === "pending" && directory.canApprove ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDecideLoan(loan.id, "approved")}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDecideLoan(loan.id, "rejected")}
                                  className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {(loan.status === "approved" || loan.status === "active") &&
                            outstanding > 0 &&
                            directory.canRunPayroll ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setRecoveringLoan(loan);
                                  setRecoverAmountRs(
                                    String(
                                      Math.min(
                                        outstanding,
                                        Math.ceil(loan.principal_paise / Math.max(1, loan.total_installments)),
                                      ) / 100,
                                    ),
                                  );
                                }}
                                className="hr-btn-ghost px-2.5 py-1 text-xs"
                              >
                                Record Recovery
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "reimbursements" ? (
        <HrCard className="p-5">
          {reimbursements.length === 0 ? (
            <EmptyState
              title="No expense reimbursements"
              description="Submit staff travel, training, medical, or academic book reimbursement claims."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Category</th>
                    <th>Description & Receipt</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th className="text-right">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {reimbursements.map((r) => {
                    const member = staffMap.get(r.staff_id);
                    return (
                      <tr key={r.id}>
                        <td className="font-semibold text-slate-900">
                          {member ? `${member.full_name} (${member.employee_code})` : r.staff_id.slice(0, 8)}
                        </td>
                        <td className="capitalize">{r.category}</td>
                        <td className="text-xs text-slate-700">
                          <p>{r.description}</p>
                          {r.receipt_vault_key ? (
                            <p className="font-mono text-[11px] text-slate-500">
                              Vault: {r.receipt_vault_key}
                            </p>
                          ) : null}
                        </td>
                        <td className="font-bold text-[#0f1e3c]">{formatInrFromPaise(r.amount_paise)}</td>
                        <td>
                          <StatusBadge tone={decisionTone(r.status)}>{r.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          {r.status === "pending" && directory.canApprove ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDecideReimbursement(r.id, "approved")}
                                className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDecideReimbursement(r.id, "rejected")}
                                className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Closed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "fnf" ? (
        <HrCard className="p-5">
          {fnfList.length === 0 ? (
            <EmptyState
              title="No Full & Final settlements"
              description="Calculate exit payouts including unpaid salary, leave encashment, gratuity, and recoveries."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Separation Date</th>
                    <th>Credits</th>
                    <th>Recoveries</th>
                    <th>Net Payable</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {fnfList.map((f) => {
                    const member = staffMap.get(f.staff_id);
                    const calc = computeFnfNetPayablePaise(f);
                    return (
                      <tr key={f.id}>
                        <td className="font-semibold text-slate-900">
                          {member ? `${member.full_name} (${member.employee_code})` : f.staff_id.slice(0, 8)}
                        </td>
                        <td>{f.separation_date}</td>
                        <td className="text-xs text-emerald-700">
                          +{formatInrFromPaise(calc.grossCreditsPaise)}
                        </td>
                        <td className="text-xs text-rose-700">
                          -{formatInrFromPaise(calc.totalRecoveriesPaise)}
                        </td>
                        <td className="font-bold text-[#0f1e3c]">
                          {formatInrFromPaise(f.net_payable_paise ?? calc.netPayablePaise)}
                        </td>
                        <td>
                          <StatusBadge tone={decisionTone(f.status)}>{f.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          {f.status !== "finalized" && directory.canApprove ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleFinalizeFnf(f.id)}
                              className="hr-btn-primary px-2.5 py-1 text-xs"
                            >
                              Finalize F&F
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">Finalized</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {/* Create Loan Modal */}
      <ModalDialog
        open={showCreateLoan}
        title="New Staff Loan / Salary Advance"
        subtitle="Creates an idempotent loan or salary advance request."
        onClose={() => setShowCreateLoan(false)}
      >
        <form onSubmit={handleCreateLoan} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee *</label>
              <select
                className="hr-select"
                value={loanStaffId}
                onChange={(e) => setLoanStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Type</label>
              <select
                className="hr-select"
                value={loanType}
                onChange={(e) => setLoanType(e.target.value as "loan" | "advance")}
              >
                <option value="advance">Salary Advance</option>
                <option value="loan">Staff Loan</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Principal (INR) *</label>
              <input
                className="hr-input"
                value={loanPrincipalRs}
                onChange={(e) => setLoanPrincipalRs(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Installments</label>
              <input
                type="number"
                min={1}
                className="hr-input"
                value={loanInstallments}
                onChange={(e) => setLoanInstallments(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Reason *</label>
              <input
                className="hr-input"
                placeholder="Medical / personal / festival advance"
                value={loanReason}
                onChange={(e) => setLoanReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateLoan(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Submit Request
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Recover Loan Modal */}
      <ModalDialog
        open={Boolean(recoveringLoan)}
        title="Record Loan Recovery Installment"
        subtitle="Posts an idempotent recovery against the outstanding loan balance."
        onClose={() => setRecoveringLoan(null)}
      >
        <form onSubmit={handleRecoverLoan} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Recovery Amount (INR) *</label>
            <input
              className="hr-input"
              value={recoverAmountRs}
              onChange={(e) => setRecoverAmountRs(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRecoveringLoan(null)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Post Recovery
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Reimbursement Modal */}
      <ModalDialog
        open={showCreateReimb}
        title="Submit Expense Reimbursement"
        subtitle="Attach an optional M25 private vault receipt storage key for audit verification."
        onClose={() => setShowCreateReimb(false)}
      >
        <form onSubmit={handleCreateReimbursement} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee *</label>
              <select
                className="hr-select"
                value={reimbStaffId}
                onChange={(e) => setReimbStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Category</label>
              <select
                className="hr-select"
                value={reimbCategory}
                onChange={(e) => setReimbCategory(e.target.value as typeof reimbCategory)}
              >
                <option value="travel">Travel</option>
                <option value="medical">Medical</option>
                <option value="books">Books & Materials</option>
                <option value="training">Training / Workshop</option>
                <option value="food">Food / Hospitality</option>
                <option value="communication">Communication</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Amount (INR) *</label>
              <input
                className="hr-input"
                value={reimbAmountRs}
                onChange={(e) => setReimbAmountRs(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Description *</label>
              <input
                className="hr-input"
                placeholder="CBSE regional workshop travel & registration"
                value={reimbDesc}
                onChange={(e) => setReimbDesc(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Receipt Vault Key (optional)
              </label>
              <input
                className="hr-input"
                placeholder="vault/hr/receipts/2026-12-travel.pdf"
                value={reimbVaultKey}
                onChange={(e) => setReimbVaultKey(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateReimb(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Submit Claim
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* F&F Exit Calculator Modal */}
      <ModalDialog
        open={showCreateFnf}
        title="Full & Final (F&F) Exit Settlement Calculator"
        subtitle="Compute exit payout from unpaid salary, leave encashment, gratuity, and recoveries."
        onClose={() => setShowCreateFnf(false)}
      >
        <form onSubmit={handleCreateFnf} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee *</label>
              <select
                className="hr-select"
                value={fnfStaffId}
                onChange={(e) => setFnfStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Separation Date *</label>
              <input
                type="date"
                className="hr-input"
                value={fnfSepDate}
                onChange={(e) => setFnfSepDate(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Unpaid Salary (INR)</label>
              <input className="hr-input" value={fnfUnpaidRs} onChange={(e) => setFnfUnpaidRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Encashment (INR)</label>
              <input
                className="hr-input"
                value={fnfLeaveEncashRs}
                onChange={(e) => setFnfLeaveEncashRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Gratuity (INR)</label>
              <input
                className="hr-input"
                value={fnfGratuityRs}
                onChange={(e) => setFnfGratuityRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Bonus / Arrears (INR)</label>
              <input className="hr-input" value={fnfBonusRs} onChange={(e) => setFnfBonusRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Loan Recovery (INR)</label>
              <input
                className="hr-input"
                value={fnfLoanRecRs}
                onChange={(e) => setFnfLoanRecRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Notice Recovery (INR)</label>
              <input
                className="hr-input"
                value={fnfNoticeRecRs}
                onChange={(e) => setFnfNoticeRecRs(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Exit Notes</label>
              <input
                className="hr-input"
                placeholder="Clearance / handover remarks"
                value={fnfNotes}
                onChange={(e) => setFnfNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="flex justify-between">
              <span>Gross Credits</span>
              <span className="font-semibold text-emerald-700">
                +{formatInrFromPaise(fnfPreview.grossCreditsPaise)}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>Total Recoveries</span>
              <span className="font-semibold text-rose-700">
                -{formatInrFromPaise(fnfPreview.totalRecoveriesPaise)}
              </span>
            </div>
            <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-[#0f1e3c]">
              <span>Net F&F Payable</span>
              <span>{formatInrFromPaise(fnfPreview.netPayablePaise)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateFnf(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Create F&F Draft
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AdjustmentRow, FeesDirectory, WaiverRow } from "../../_lib/directory";
import {
  buildFeesCsv,
  computeCollectionSummary,
  downloadCsv,
  feesApi,
  formatInrFromPaise,
  generateFeeIdempotencyKey,
  parseRupeesToPaise,
  type ConcessionPolicy,
  type ReconciliationRun,
} from "../../_lib/api";
import {
  AgingBarChart,
  EmptyState,
  FeeCard,
  InlineBanner,
  StatusBadge,
} from "../../_components/FeesUI";

export function GovernanceConsole({ directory }: { directory: FeesDirectory }) {
  const [concessions, setConcessions] = useState<ConcessionPolicy[]>([]);
  const [reconRuns, setReconRuns] = useState<ReconciliationRun[]>([]);
  const [waivers, setWaivers] = useState<WaiverRow[]>(directory.waivers);
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>(directory.adjustments);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Concession policy form
  const [polCode, setPolCode] = useState("merit_25");
  const [polName, setPolName] = useState("Academic Merit Scholarship (25%)");
  const [polType, setPolType] = useState<ConcessionPolicy["concession_type"]>("scholarship");
  const [polMode, setPolMode] = useState<"bps" | "fixed_paise">("bps");
  const [polValue, setPolValue] = useState("2500");

  // Waiver request form
  const [waiverStudentId, setWaiverStudentId] = useState(directory.students[0]?.id ?? "");
  const [waiverInvoiceId, setWaiverInvoiceId] = useState(directory.invoices[0]?.id ?? "");
  const [waiverType, setWaiverType] = useState<
    | "scholarship"
    | "discount"
    | "sibling"
    | "financial_aid"
    | "staff_ward"
    | "late_fee_waiver"
    | "authorized_waiver"
  >("scholarship");
  const [waiverRupees, setWaiverRupees] = useState("2500");
  const [waiverReason, setWaiverReason] = useState("");

  // Adjustment request form
  const [adjInvoiceId, setAdjInvoiceId] = useState(directory.invoices[0]?.id ?? "");
  const [adjType, setAdjType] = useState<
    "credit" | "debit" | "late_fee_waiver" | "dispute_hold" | "write_off"
  >("credit");
  const [adjRupees, setAdjRupees] = useState("500");
  const [adjReason, setAdjReason] = useState("");

  // Settlement Reconciliation Runner
  const [reconProvider, setReconProvider] = useState("razorpay");
  const [reconStart, setReconStart] = useState(directory.asOfDate);
  const [reconEnd, setReconEnd] = useState(directory.asOfDate);
  const [reconLinesText, setReconLinesText] = useState("");

  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );
  const invoiceMap = useMemo(
    () => new Map(directory.invoices.map((i) => [i.id, i])),
    [directory.invoices],
  );

  const summary = useMemo(
    () => computeCollectionSummary(directory.invoices, directory.asOfDate),
    [directory.invoices, directory.asOfDate],
  );

  const loadGovernance = useCallback(async () => {
    const [cRes, rRes] = await Promise.allSettled([
      feesApi.listConcessions(),
      feesApi.listReconciliationRuns(),
    ]);
    if (cRes.status === "fulfilled") setConcessions(cRes.value.items ?? []);
    if (rRes.status === "fulfilled") setReconRuns(rRes.value.items ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([feesApi.listConcessions(), feesApi.listReconciliationRuns()]).then(
      ([cRes, rRes]) => {
        if (!active) return;
        if (cRes.status === "fulfilled") setConcessions(cRes.value.items ?? []);
        if (rRes.status === "fulfilled") setReconRuns(rRes.value.items ?? []);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const handleCreateConcession = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal =
      polMode === "bps" ? Number(polValue) : (parseRupeesToPaise(polValue) ?? 0);
    if (!numericVal || numericVal <= 0) {
      setBanner({ tone: "warning", message: "Enter a valid basis-point (e.g. 2500 = 25%) or INR value." });
      return;
    }
    setBusyKey("concession");
    setBanner(null);
    try {
      await feesApi.createConcession({
        code: polCode.trim().toLowerCase(),
        name: polName.trim(),
        concession_type: polType,
        calc_mode: polMode,
        value: numericVal,
        requires_maker_checker: true,
      });
      setBanner({ tone: "success", message: `Concession policy "${polName}" created.` });
      await loadGovernance();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create concession policy.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRequestWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = parseRupeesToPaise(waiverRupees);
    if (!waiverStudentId || !waiverInvoiceId || !amountPaise || waiverReason.trim().length < 5) {
      setBanner({
        tone: "warning",
        message: "Select student/invoice, enter a valid INR amount, and provide a reason (5+ chars).",
      });
      return;
    }
    setBusyKey("waiver");
    setBanner(null);
    try {
      const res = await feesApi.requestWaiver({
        student_id: waiverStudentId,
        invoice_id: waiverInvoiceId,
        waiver_type: waiverType,
        amount_paise: amountPaise,
        reason: waiverReason.trim(),
        idempotency_key: generateFeeIdempotencyKey("m11-waiver"),
      });
      const created = (res.waiver as Record<string, unknown> | undefined) ?? {};
      setWaivers((prev) => [
        {
          id: String(created.id ?? generateFeeIdempotencyKey("w")),
          student_id: waiverStudentId,
          invoice_id: waiverInvoiceId,
          waiver_type: waiverType,
          amount_paise: amountPaise,
          reason: waiverReason.trim(),
          status: String(created.status ?? "pending"),
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      setWaiverReason("");
      setBanner({ tone: "success", message: "Waiver request queued for Principal approval." });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit waiver request.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideWaiver = async (waiverId: string, decision: "approved" | "rejected") => {
    setBusyKey(`w:${waiverId}`);
    setBanner(null);
    try {
      await feesApi.decideWaiver(waiverId, {
        decision,
        decision_reason:
          decision === "approved" ? "Approved by Principal" : "Rejected by Principal",
      });
      setWaivers((prev) =>
        prev.map((w) => (w.id === waiverId ? { ...w, status: decision } : w)),
      );
      setBanner({ tone: "success", message: `Waiver ${decision}.` });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to decide waiver.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRequestAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const inv = invoiceMap.get(adjInvoiceId);
    const amountPaise = adjType === "dispute_hold" ? 0 : (parseRupeesToPaise(adjRupees) ?? -1);
    if (!inv || amountPaise < 0 || adjReason.trim().length < 5) {
      setBanner({
        tone: "warning",
        message: "Select an invoice, valid INR amount, and provide an audit reason (5+ chars).",
      });
      return;
    }
    setBusyKey("adj");
    setBanner(null);
    try {
      const res = await feesApi.requestAdjustment({
        student_id: inv.student_id,
        invoice_id: inv.id,
        adjustment_type: adjType,
        amount_paise: amountPaise,
        reason: adjReason.trim(),
        idempotency_key: generateFeeIdempotencyKey("m11-adj"),
      });
      const created = (res.adjustment as Record<string, unknown> | undefined) ?? {};
      setAdjustments((prev) => [
        {
          id: String(created.id ?? generateFeeIdempotencyKey("a")),
          student_id: inv.student_id,
          invoice_id: inv.id,
          adjustment_type: adjType,
          amount_paise: amountPaise,
          reason: adjReason.trim(),
          status: String(created.status ?? "pending"),
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      setAdjReason("");
      setBanner({ tone: "success", message: "Adjustment / dispute hold queued for Principal approval." });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit adjustment.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideAdjustment = async (adjustmentId: string, decision: "approved" | "rejected") => {
    setBusyKey(`a:${adjustmentId}`);
    setBanner(null);
    try {
      await feesApi.decideAdjustment(adjustmentId, {
        decision,
        decision_reason:
          decision === "approved" ? "Approved by Principal" : "Rejected by Principal",
      });
      setAdjustments((prev) =>
        prev.map((a) => (a.id === adjustmentId ? { ...a, status: decision } : a)),
      );
      setBanner({ tone: "success", message: `Adjustment ${decision}.` });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to decide adjustment.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = reconLinesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [txnId, rupees] = line.split(",").map((s) => s.trim());
        const paise = parseRupeesToPaise(rupees ?? "");
        return txnId && paise && paise > 0 ? { external_txn_id: txnId, amount_paise: paise } : null;
      })
      .filter((x): x is { external_txn_id: string; amount_paise: number } => x !== null);

    if (lines.length === 0) {
      setBanner({
        tone: "warning",
        message: "Paste at least one settlement line formatted as: txn_id,amount_in_rupees",
      });
      return;
    }
    setBusyKey("recon");
    setBanner(null);
    try {
      await feesApi.reconcileSettlement({
        provider: reconProvider.trim(),
        period_start: reconStart,
        period_end: reconEnd,
        lines,
      });
      setReconLinesText("");
      setBanner({
        tone: "success",
        message: `Settlement reconciliation completed for ${lines.length} gateway line(s).`,
      });
      await loadGovernance();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Settlement reconciliation failed.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportDefaultersCsv = () => {
    const overdue = directory.invoices.filter(
      (i) => i.balance_paise > 0 && i.due_date.slice(0, 10) < directory.asOfDate,
    );
    if (overdue.length === 0) return;
    const csv = buildFeesCsv(
      ["Student", "Admission No.", "Invoice No.", "Period", "Due Date", "Balance (INR)"],
      overdue.map((inv) => {
        const stu = studentMap.get(inv.student_id);
        return [
          stu?.full_name ?? inv.student_id,
          stu?.admission_number ?? "",
          inv.invoice_no,
          inv.period_label,
          inv.due_date.slice(0, 10),
          (inv.balance_paise / 100).toFixed(2),
        ];
      }),
    );
    downloadCsv(`fee-defaulters-${directory.asOfDate}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Ageing Analytics + Concessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FeeCard className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">
                Outstanding Dues & Ageing Buckets
              </h2>
              <p className="text-xs text-slate-600">
                As of {directory.asOfDate} · Total Outstanding{" "}
                <strong>{formatInrFromPaise(summary.outstandingPaise)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportDefaultersCsv}
              className="fee-btn-ghost !py-1.5 text-xs"
            >
              Export Defaulters CSV
            </button>
          </div>
          <AgingBarChart buckets={summary.buckets} />
        </FeeCard>

        <FeeCard className="p-5">
          <h2 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Scholarships & Concession Policies
          </h2>
          <p className="mb-3 text-xs text-slate-600">
            Principal-approved concession templates for merit, sibling, and financial aid waivers.
          </p>
          <form onSubmit={handleCreateConcession} className="mb-4 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Policy code"
                className="fee-input font-mono text-xs"
                placeholder="code (snake_case)"
                value={polCode}
                onChange={(e) => setPolCode(e.target.value)}
                required
              />
              <input
                aria-label="Policy name"
                className="fee-input text-xs"
                placeholder="Policy Name"
                value={polName}
                onChange={(e) => setPolName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Concession type"
                className="fee-select text-xs"
                value={polType}
                onChange={(e) => setPolType(e.target.value as ConcessionPolicy["concession_type"])}
              >
                <option value="scholarship">Scholarship</option>
                <option value="merit">Merit</option>
                <option value="sibling">Sibling</option>
                <option value="staff_ward">Staff Ward</option>
                <option value="financial_aid">Financial Aid</option>
                <option value="discount">Discount</option>
              </select>
              <select
                aria-label="Calculation mode"
                className="fee-select text-xs"
                value={polMode}
                onChange={(e) => setPolMode(e.target.value as "bps" | "fixed_paise")}
              >
                <option value="bps">Basis Pts (100 = 1%)</option>
                <option value="fixed_paise">Fixed INR (₹)</option>
              </select>
              <input
                aria-label="Concession value"
                className="fee-input font-mono text-xs"
                value={polValue}
                onChange={(e) => setPolValue(e.target.value)}
                required
              />
            </div>
            <button
              type="submit"
              disabled={!directory.canApprove || busyKey !== null}
              className="fee-btn-primary !py-1.5 text-xs"
            >
              + Create Concession Policy
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {concessions.length === 0 ? (
              <span className="text-xs text-slate-500">No concession policies configured yet.</span>
            ) : (
              concessions.map((c) => (
                <StatusBadge key={c.id} tone="gold">
                  {c.name} (
                  {c.calc_mode === "bps"
                    ? `${c.value / 100}%`
                    : formatInrFromPaise(c.value)}
                  )
                </StatusBadge>
              ))
            )}
          </div>
        </FeeCard>
      </div>

      {/* Waiver & Adjustment Maker-Checker Queues */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FeeCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Waiver Requests & Principal Approval
          </h3>
          <form onSubmit={handleRequestWaiver} className="mb-4 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Waiver student"
                className="fee-select text-xs"
                value={waiverStudentId}
                onChange={(e) => setWaiverStudentId(e.target.value)}
              >
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Waiver invoice"
                className="fee-select text-xs"
                value={waiverInvoiceId}
                onChange={(e) => setWaiverInvoiceId(e.target.value)}
              >
                {directory.invoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoice_no} ({formatInrFromPaise(i.balance_paise)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Waiver type"
                className="fee-select text-xs"
                value={waiverType}
                onChange={(e) => setWaiverType(e.target.value as typeof waiverType)}
              >
                <option value="scholarship">Scholarship</option>
                <option value="sibling">Sibling Discount</option>
                <option value="financial_aid">Financial Aid</option>
                <option value="late_fee_waiver">Late Fee Waiver</option>
                <option value="authorized_waiver">Authorized Waiver</option>
              </select>
              <input
                aria-label="Waiver amount INR"
                className="fee-input font-mono text-xs"
                placeholder="Amount (₹)"
                value={waiverRupees}
                onChange={(e) => setWaiverRupees(e.target.value)}
              />
            </div>
            <input
              aria-label="Waiver reason"
              className="fee-input text-xs"
              placeholder="Approval justification (min 5 chars)"
              value={waiverReason}
              onChange={(e) => setWaiverReason(e.target.value)}
            />
            <button
              type="submit"
              disabled={!directory.canCollect || busyKey !== null}
              className="fee-btn-primary !py-1.5 text-xs"
            >
              Submit Waiver Request
            </button>
          </form>

          {waivers.length === 0 ? (
            <p className="text-xs text-slate-500">No waiver requests in queue.</p>
          ) : (
            <div className="space-y-2">
              {waivers.slice(0, 6).map((w) => (
                <div
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#0f1e3c]">
                      {studentMap.get(w.student_id)?.full_name ?? w.student_id.slice(0, 8)} ·{" "}
                      {formatInrFromPaise(w.amount_paise)}
                    </div>
                    <div className="text-slate-600">{w.reason}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      tone={
                        w.status === "approved"
                          ? "emerald"
                          : w.status === "rejected"
                            ? "rose"
                            : "amber"
                      }
                    >
                      {w.status}
                    </StatusBadge>
                    {w.status === "pending" && directory.canApprove ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecideWaiver(w.id, "approved")}
                          className="fee-btn-primary !px-2 !py-1 text-[11px]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideWaiver(w.id, "rejected")}
                          className="fee-btn-ghost !px-2 !py-1 text-[11px] text-rose-700"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </FeeCard>

        <FeeCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Invoice Adjustments & Dispute Holds
          </h3>
          <form onSubmit={handleRequestAdjustment} className="mb-4 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Adjustment invoice"
                className="fee-select text-xs"
                value={adjInvoiceId}
                onChange={(e) => setAdjInvoiceId(e.target.value)}
              >
                {directory.invoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoice_no} ({formatInrFromPaise(i.balance_paise)})
                  </option>
                ))}
              </select>
              <select
                aria-label="Adjustment type"
                className="fee-select text-xs"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as typeof adjType)}
              >
                <option value="credit">Credit Note</option>
                <option value="debit">Debit Adjustment</option>
                <option value="late_fee_waiver">Late Fee Waiver</option>
                <option value="dispute_hold">Dispute Hold</option>
                <option value="write_off">Write Off</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Adjustment amount INR"
                className="fee-input font-mono text-xs"
                disabled={adjType === "dispute_hold"}
                placeholder="Amount (₹)"
                value={adjRupees}
                onChange={(e) => setAdjRupees(e.target.value)}
              />
              <input
                aria-label="Adjustment reason"
                className="fee-input text-xs"
                placeholder="Audit reason (min 5 chars)"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              />
            </div>
            <button
              type="submit"
              disabled={!directory.canCollect || busyKey !== null}
              className="fee-btn-primary !py-1.5 text-xs"
            >
              Submit Adjustment
            </button>
          </form>

          {adjustments.length === 0 ? (
            <p className="text-xs text-slate-500">No invoice adjustments in queue.</p>
          ) : (
            <div className="space-y-2">
              {adjustments.slice(0, 6).map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#0f1e3c]">
                      {a.adjustment_type.replace(/_/g, " ")} ·{" "}
                      {formatInrFromPaise(a.amount_paise)}
                    </div>
                    <div className="text-slate-600">{a.reason}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      tone={
                        a.status === "approved"
                          ? "emerald"
                          : a.status === "rejected"
                            ? "rose"
                            : "amber"
                      }
                    >
                      {a.status}
                    </StatusBadge>
                    {a.status === "pending" && directory.canApprove ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecideAdjustment(a.id, "approved")}
                          className="fee-btn-primary !px-2 !py-1 text-[11px]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideAdjustment(a.id, "rejected")}
                          className="fee-btn-ghost !px-2 !py-1 text-[11px] text-rose-700"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </FeeCard>
      </div>

      {/* Settlement Reconciliation Runner */}
      <FeeCard className="p-5">
        <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
          Gateway Settlement Reconciliation
        </h3>
        <p className="mb-4 text-xs text-slate-600">
          Reconcile gateway settlement lines (`external_txn_id,amount_rupees` per line) against M11
          captured payments. Accounting journal posting continues in M12 Accounting.
        </p>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <form onSubmit={handleRunReconciliation} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <input
                aria-label="Provider"
                className="fee-input text-xs"
                value={reconProvider}
                onChange={(e) => setReconProvider(e.target.value)}
              />
              <input
                aria-label="Period start"
                type="date"
                className="fee-input text-xs"
                value={reconStart}
                onChange={(e) => setReconStart(e.target.value)}
              />
              <input
                aria-label="Period end"
                type="date"
                className="fee-input text-xs"
                value={reconEnd}
                onChange={(e) => setReconEnd(e.target.value)}
              />
            </div>
            <textarea
              aria-label="Settlement CSV lines"
              rows={4}
              className="fee-textarea font-mono text-xs"
              placeholder={"pay_Q123456789,12500.00\npay_Q987654321,8400.00"}
              value={reconLinesText}
              onChange={(e) => setReconLinesText(e.target.value)}
            />
            <button
              type="submit"
              disabled={!directory.canCollect || busyKey !== null}
              className="fee-btn-gold"
            >
              Run Settlement Reconciliation
            </button>
          </form>

          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Recent Reconciliation Runs ({reconRuns.length})
            </h4>
            {reconRuns.length === 0 ? (
              <EmptyState
                title="No reconciliation runs yet"
                description="Paste gateway settlement lines on the left to match captured receipts."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="fee-table">
                  <thead>
                    <tr>
                      <th>Provider</th>
                      <th>Period</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconRuns.slice(0, 6).map((r) => (
                      <tr key={r.id}>
                        <td className="font-semibold uppercase text-[#0f1e3c]">{r.provider}</td>
                        <td className="font-mono text-xs text-slate-600">
                          {r.period_start} → {r.period_end}
                        </td>
                        <td>
                          <StatusBadge tone="emerald">{r.status}</StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </FeeCard>
    </div>
  );
}

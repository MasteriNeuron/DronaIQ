"use client";

import { useEffect, useMemo, useState } from "react";
import type { FeesDirectory, PaymentRow } from "../../_lib/directory";
import {
  buildFeesCsv,
  computeCollectionSummary,
  downloadCsv,
  feesApi,
  formatInrFromPaise,
  generateFeeIdempotencyKey,
  parseRupeesToPaise,
  type GatewayOrderRecord,
  type GatewayRefundRecord,
  type PaymentMethod,
} from "../../_lib/api";
import {
  EmptyState,
  FeeCard,
  InlineBanner,
  KpiTile,
  ModalDialog,
  StatusBadge,
} from "../../_components/FeesUI";

export function CollectionsConsole({ directory }: { directory: FeesDirectory }) {
  const [payments, setPayments] = useState<PaymentRow[]>(directory.payments);
  const [orders, setOrders] = useState<GatewayOrderRecord[]>([]);
  const [refunds, setRefunds] = useState<GatewayRefundRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Record Payment form
  const [studentId, setStudentId] = useState(directory.students[0]?.id ?? "");
  const [amountRupees, setAmountRupees] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("upi_qr");
  const [targetInvoiceId, setTargetInvoiceId] = useState("");
  const [referenceNo, setReferenceNo] = useState("");
  const [bankName, setBankName] = useState("");
  const [instrumentDate, setInstrumentDate] = useState(directory.asOfDate);

  // Reversal & Receipt Modals
  const [reverseTarget, setReverseTarget] = useState<PaymentRow | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [receiptPayment, setReceiptPayment] = useState<PaymentRow | null>(null);

  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );

  const studentOpenInvoices = useMemo(
    () =>
      directory.invoices.filter(
        (i) => i.student_id === studentId && i.balance_paise > 0 && i.status !== "cancelled",
      ),
    [directory.invoices, studentId],
  );

  useEffect(() => {
    let active = true;
    Promise.allSettled([feesApi.listGatewayOrders(), feesApi.listRefunds()]).then(
      ([ordRes, refRes]) => {
        if (!active) return;
        if (ordRes.status === "fulfilled") {
          setOrders(ordRes.value.items ?? ordRes.value.data ?? []);
        }
        if (refRes.status === "fulfilled") {
          setRefunds(refRes.value.items ?? refRes.value.data ?? []);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const summary = useMemo(
    () => computeCollectionSummary(directory.invoices, directory.asOfDate),
    [directory.invoices, directory.asOfDate],
  );

  const todayCollectedPaise = useMemo(() => {
    return payments
      .filter(
        (p) =>
          p.received_at.slice(0, 10) === directory.asOfDate &&
          p.status !== "reversed" &&
          p.status !== "failed",
      )
      .reduce((acc, p) => acc + p.amount_paise, 0);
  }, [payments, directory.asOfDate]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((p) => {
      const stu = studentMap.get(p.student_id);
      return (
        (stu?.full_name ?? "").toLowerCase().includes(q) ||
        (stu?.admission_number ?? "").toLowerCase().includes(q) ||
        (p.reference_no ?? "").toLowerCase().includes(q) ||
        p.method.toLowerCase().includes(q)
      );
    });
  }, [payments, searchQuery, studentMap]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = parseRupeesToPaise(amountRupees);
    if (!studentId || !amountPaise || amountPaise <= 0) {
      setBanner({
        tone: "warning",
        message: "Select a student and enter a valid positive amount in INR.",
      });
      return;
    }
    setBusyKey("record-payment");
    setBanner(null);
    try {
      const res = await feesApi.recordPayment({
        student_id: studentId,
        amount_paise: amountPaise,
        method,
        idempotency_key: generateFeeIdempotencyKey("m11-pay"),
        reference_no: referenceNo.trim() || undefined,
        bank_name: bankName.trim() || undefined,
        instrument_date: instrumentDate || undefined,
        target_invoice_id: targetInvoiceId || undefined,
      });
      const createdId = String(
        (res.payment_id as string | undefined) ??
          ((res.payment as Record<string, unknown> | undefined)?.id as string | undefined) ??
          generateFeeIdempotencyKey("rcpt"),
      );
      const newRow: PaymentRow = {
        id: createdId,
        student_id: studentId,
        amount_paise: amountPaise,
        method,
        status: "captured",
        provider: null,
        provider_txn_id: null,
        reference_no: referenceNo.trim() || null,
        received_at: new Date().toISOString(),
      };
      setPayments((prev) => [newRow, ...prev]);
      setAmountRupees("");
      setReferenceNo("");
      setTargetInvoiceId("");
      setReceiptPayment(newRow);
      setBanner({
        tone: "success",
        message: `Payment of ${formatInrFromPaise(amountPaise)} recorded idempotently and receipt generated.`,
      });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to record payment.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    if (reverseReason.trim().length < 5) {
      setBanner({ tone: "warning", message: "Enter a reversal reason (minimum 5 characters)." });
      return;
    }
    setBusyKey("reverse");
    setBanner(null);
    try {
      await feesApi.reversePayment(reverseTarget.id, reverseReason.trim());
      setPayments((prev) =>
        prev.map((p) => (p.id === reverseTarget.id ? { ...p, status: "reversed" } : p)),
      );
      setReverseTarget(null);
      setReverseReason("");
      setBanner({
        tone: "success",
        message: "Payment reversed and student invoice balances restored atomically.",
      });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to reverse payment.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRefundDecision = async (refundId: string, action: "approve" | "reject") => {
    setBusyKey(`refund:${refundId}`);
    setBanner(null);
    try {
      if (action === "approve") {
        await feesApi.approveRefund(refundId);
      } else {
        await feesApi.rejectRefund(refundId, "Rejected by Principal / Accounts office");
      }
      setRefunds((prev) =>
        prev.map((r) =>
          r.id === refundId
            ? { ...r, status: action === "approve" ? "approved" : "rejected" }
            : r,
        ),
      );
      setBanner({
        tone: "success",
        message: `Refund request ${action === "approve" ? "approved" : "rejected"}.`,
      });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to process refund decision.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportDailyClosing = () => {
    if (filteredPayments.length === 0) return;
    const csv = buildFeesCsv(
      ["Date", "Student", "Admission No.", "Method", "Reference", "Amount (INR)", "Status"],
      filteredPayments.map((p) => {
        const stu = studentMap.get(p.student_id);
        return [
          p.received_at.slice(0, 10),
          stu?.full_name ?? p.student_id,
          stu?.admission_number ?? "",
          p.method,
          p.reference_no ?? p.provider_txn_id ?? "",
          (p.amount_paise / 100).toFixed(2),
          p.status,
        ];
      }),
    );
    downloadCsv(`daily-collections-${directory.asOfDate}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <div className="fee-no-print">
          <InlineBanner
            tone={banner.tone}
            message={banner.message}
            onDismiss={() => setBanner(null)}
          />
        </div>
      ) : null}

      {/* Daily Cashier KPIs */}
      <div className="fee-no-print grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile
          label="Today's Collection"
          value={formatInrFromPaise(todayCollectedPaise)}
          hint={`As of ${directory.asOfDate}`}
          tone="emerald"
        />
        <KpiTile
          label="Total Collected"
          value={formatInrFromPaise(summary.collectedPaise)}
          hint={
            summary.collectionPct != null
              ? `${summary.collectionPct}% of billed`
              : "No invoices billed"
          }
          tone="navy"
        />
        <KpiTile
          label="Outstanding Dues"
          value={formatInrFromPaise(summary.outstandingPaise)}
          hint={`${formatInrFromPaise(summary.overduePaise)} overdue`}
          tone={summary.overduePaise > 0 ? "rose" : "gold"}
        />
        <KpiTile
          label="Gateway Orders / Refunds"
          value={`${orders.length} / ${refunds.length}`}
          hint="Live payment gateway status"
          tone="gold"
        />
      </div>

      {/* Cashier Counter Form + Recent Receipts */}
      <div className="fee-no-print grid grid-cols-1 gap-6 xl:grid-cols-12">
        <FeeCard className="p-5 xl:col-span-5">
          <h2 className="text-base font-bold text-[#0f1e3c]">
            Record Counter / Offline Payment
          </h2>
          <p className="mb-4 text-xs text-slate-600">
            Idempotent receipt posting via `POST /api/v1/fees/payments`. Never stores raw card
            credentials.
          </p>
          <form onSubmit={handleRecordPayment} className="space-y-3">
            <div>
              <label htmlFor="pay-student" className="mb-1 block text-xs font-semibold text-slate-600">
                Student
              </label>
              <select
                id="pay-student"
                className="fee-select"
                value={studentId}
                onChange={(e) => {
                  setStudentId(e.target.value);
                  setTargetInvoiceId("");
                }}
              >
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                    {s.admission_number ? ` (${s.admission_number})` : ""}
                  </option>
                ))}
              </select>
            </div>

            {studentOpenInvoices.length > 0 ? (
              <div>
                <label htmlFor="pay-inv" className="mb-1 block text-xs font-semibold text-slate-600">
                  Target Open Invoice (optional — auto-allocates FIFO if blank)
                </label>
                <select
                  id="pay-inv"
                  className="fee-select"
                  value={targetInvoiceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTargetInvoiceId(id);
                    const inv = studentOpenInvoices.find((i) => i.id === id);
                    if (inv) setAmountRupees((inv.balance_paise / 100).toFixed(2));
                  }}
                >
                  <option value="">Auto-allocate oldest due first (FIFO)</option>
                  {studentOpenInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoice_no} · {inv.period_label} · Bal{" "}
                      {formatInrFromPaise(inv.balance_paise)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pay-amount" className="mb-1 block text-xs font-semibold text-slate-600">
                  Amount (INR ₹)
                </label>
                <input
                  id="pay-amount"
                  className="fee-input font-mono"
                  placeholder="e.g. 12500.00"
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="pay-method" className="mb-1 block text-xs font-semibold text-slate-600">
                  Payment Method
                </label>
                <select
                  id="pay-method"
                  className="fee-select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                >
                  <option value="upi_qr">UPI QR</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="bank_transfer">NEFT / IMPS / Bank</option>
                  <option value="upi_autopay">UPI AutoPay</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pay-ref" className="mb-1 block text-xs font-semibold text-slate-600">
                  UTR / Cheque / Ref No.
                </label>
                <input
                  id="pay-ref"
                  className="fee-input"
                  placeholder="Optional reference"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="pay-date" className="mb-1 block text-xs font-semibold text-slate-600">
                  Instrument Date
                </label>
                <input
                  id="pay-date"
                  type="date"
                  className="fee-input"
                  value={instrumentDate}
                  onChange={(e) => setInstrumentDate(e.target.value)}
                />
              </div>
            </div>

            {(method === "cheque" || method === "bank_transfer") && (
              <div>
                <label htmlFor="pay-bank" className="mb-1 block text-xs font-semibold text-slate-600">
                  Bank Name
                </label>
                <input
                  id="pay-bank"
                  className="fee-input"
                  placeholder="e.g. State Bank of India"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={!directory.canCollect || busyKey !== null}
              className="fee-btn-primary w-full"
            >
              {busyKey === "record-payment" ? "Recording Payment..." : "Record Payment & Issue Receipt"}
            </button>
          </form>
        </FeeCard>

        <FeeCard className="p-5 xl:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">
                Collection Register & Daily Closing
              </h2>
              <p className="text-xs text-slate-600">
                Search receipts, reprint official INR receipts, or initiate Principal reversal
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Search payments"
                className="fee-input !w-48 !py-1.5 text-xs"
                placeholder="Search student / ref..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                onClick={handleExportDailyClosing}
                disabled={filteredPayments.length === 0}
                className="fee-btn-ghost !py-1.5 text-xs"
              >
                Export CSV
              </button>
            </div>
          </div>

          {filteredPayments.length === 0 ? (
            <EmptyState
              title="No payment receipts found"
              description="Record a counter payment or wait for online parent gateway payments to settle."
            />
          ) : (
            <div className="max-h-[440px] overflow-y-auto">
              <table className="fee-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Method / Ref</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.slice(0, 40).map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="font-semibold text-[#0f1e3c]">
                          {studentMap.get(p.student_id)?.full_name ?? p.student_id.slice(0, 8)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.received_at.slice(0, 10)}
                        </div>
                      </td>
                      <td className="text-xs text-slate-700">
                        <div className="font-medium uppercase">{p.method.replace(/_/g, " ")}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {p.reference_no || p.provider_txn_id || "—"}
                        </div>
                      </td>
                      <td className="font-mono font-bold text-emerald-700">
                        {formatInrFromPaise(p.amount_paise)}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            p.status === "reversed" || p.status === "failed"
                              ? "rose"
                              : p.status === "pending"
                                ? "amber"
                                : "emerald"
                          }
                        >
                          {p.status}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReceiptPayment(p)}
                            className="fee-btn-ghost !px-2 !py-1 text-xs"
                          >
                            Receipt
                          </button>
                          {directory.canApprove && p.status !== "reversed" ? (
                            <button
                              type="button"
                              onClick={() => setReverseTarget(p)}
                              className="fee-btn-ghost !px-2 !py-1 text-xs text-rose-700"
                            >
                              Reverse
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
        </FeeCard>
      </div>

      {/* Gateway Transactions & Refunds Queue */}
      <div className="fee-no-print grid grid-cols-1 gap-5 lg:grid-cols-2">
        <FeeCard className="p-5">
          <h3 className="mb-2 text-base font-bold text-[#0f1e3c]">
            Online Gateway Transactions ({orders.length})
          </h3>
          {orders.length === 0 ? (
            <p className="text-xs text-slate-500">No gateway orders returned for this tenant.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="fee-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 8).map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono text-xs text-slate-700">
                        {o.provider_order_id ?? o.id.slice(0, 12)}
                      </td>
                      <td className="font-mono font-semibold text-[#0f1e3c]">
                        {formatInrFromPaise(o.amount_paise)}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            o.status === "captured" || o.status === "paid"
                              ? "emerald"
                              : o.status === "failed"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {o.status}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FeeCard>

        <FeeCard className="p-5">
          <h3 className="mb-2 text-base font-bold text-[#0f1e3c]">
            Refund Requests & Approval Queue ({refunds.length})
          </h3>
          {refunds.length === 0 ? (
            <p className="text-xs text-slate-500">No refund requests pending or processed.</p>
          ) : (
            <div className="space-y-2">
              {refunds.slice(0, 8).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-mono font-bold text-[#0f1e3c]">
                      {formatInrFromPaise(r.amount_paise)}
                    </div>
                    <div className="text-slate-600">{r.reason || r.id.slice(0, 12)}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      tone={
                        r.status === "approved" || r.status === "processed"
                          ? "emerald"
                          : r.status === "rejected"
                            ? "rose"
                            : "amber"
                      }
                    >
                      {r.status}
                    </StatusBadge>
                    {r.status === "pending" && directory.canApprove ? (
                      <>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => handleRefundDecision(r.id, "approve")}
                          className="fee-btn-primary !px-2 !py-1 text-[11px]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => handleRefundDecision(r.id, "reject")}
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

      {/* Printable Official Fee Receipt Modal */}
      <ModalDialog
        open={receiptPayment !== null}
        title="Official Fee Receipt"
        subtitle="Print or save PDF copy for guardian records."
        onClose={() => setReceiptPayment(null)}
      >
        {receiptPayment ? (
          <div className="space-y-4">
            <div className="fee-receipt-sheet space-y-4 text-xs">
              <div className="border-b-2 border-[#0f1e3c] pb-3 text-center">
                <h3 className="text-base font-extrabold uppercase text-[#0f1e3c]">
                  {directory.tenantName}
                </h3>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9c7216]">
                  Official Fee Receipt
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">Receipt Ref:</span>{" "}
                  <strong className="font-mono">{receiptPayment.id.slice(0, 12).toUpperCase()}</strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-500">Date:</span>{" "}
                  <strong>{receiptPayment.received_at.slice(0, 10)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Student:</span>{" "}
                  <strong>
                    {studentMap.get(receiptPayment.student_id)?.full_name ??
                      receiptPayment.student_id.slice(0, 10)}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-500">Method:</span>{" "}
                  <strong className="uppercase">{receiptPayment.method.replace(/_/g, " ")}</strong>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
                <span className="block text-[10px] uppercase text-slate-500">Amount Received</span>
                <span className="text-xl font-extrabold text-emerald-700">
                  {formatInrFromPaise(receiptPayment.amount_paise)}
                </span>
              </div>
              <div className="flex justify-between pt-4 text-[11px] text-slate-500">
                <span>Ref: {receiptPayment.reference_no || "Counter Receipt"}</span>
                <span>Authorized Cashier Signature</span>
              </div>
            </div>
            <div className="fee-no-print flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceiptPayment(null)}
                className="fee-btn-ghost"
              >
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="fee-btn-gold">
                Print Receipt
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Payment Reversal Modal */}
      <ModalDialog
        open={reverseTarget !== null}
        title="Reverse Recorded Payment"
        subtitle="Principal approval required. Restores linked invoice balances and logs audit entry."
        onClose={() => {
          setReverseTarget(null);
          setReverseReason("");
        }}
      >
        <form onSubmit={handleReversePayment} className="space-y-4">
          <div>
            <label htmlFor="rev-pay-reason" className="mb-1 block text-xs font-semibold text-slate-600">
              Mandatory Reversal Reason
            </label>
            <textarea
              id="rev-pay-reason"
              rows={3}
              className="fee-textarea"
              placeholder="e.g. Cheque dishonoured / duplicate counter entry"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setReverseTarget(null);
                setReverseReason("");
              }}
              className="fee-btn-ghost"
            >
              Cancel
            </button>
            <button type="submit" disabled={busyKey !== null} className="fee-btn-primary">
              Confirm Reversal
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import type { FeesDirectory } from "../../_lib/directory";
import {
  feesApi,
  formatInrFromPaise,
  type StudentStatementResponse,
} from "../../_lib/api";
import {
  EmptyState,
  FeeCard,
  InlineBanner,
  KpiTile,
  StatusBadge,
} from "../../_components/FeesUI";

export function StudentStatementConsole({ directory }: { directory: FeesDirectory }) {
  const [studentId, setStudentId] = useState(directory.students[0]?.id ?? "");
  const [statement, setStatement] = useState<StudentStatementResponse | null>(null);
  const [noDues, setNoDues] = useState<Record<string, unknown> | null>(null);
  const [initiatingPay, setInitiatingPay] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  const selectedStudent = useMemo(
    () => directory.students.find((s) => s.id === studentId) ?? null,
    [directory.students, studentId],
  );

  useEffect(() => {
    let active = true;
    if (!studentId) return;
    Promise.allSettled([
      feesApi.getStudentStatement(studentId, directory.asOfDate),
      feesApi.getStudentNoDues(studentId, directory.asOfDate),
    ]).then(([stRes, ndRes]) => {
      if (!active) return;
      if (stRes.status === "fulfilled") {
        setStatement(stRes.value);
      } else {
        setStatement(null);
        setBanner({
          tone: "error",
          message:
            stRes.reason instanceof Error
              ? stRes.reason.message
              : "Failed to load student fee statement.",
        });
      }
      if (ndRes.status === "fulfilled") {
        setNoDues(ndRes.value);
      } else {
        setNoDues(null);
      }
    });
    return () => {
      active = false;
    };
  }, [studentId, directory.asOfDate]);

  const totals = useMemo(() => {
    const invoices = statement?.invoices ?? [];
    const billed = invoices.reduce((acc, i) => acc + Number(i.total_paise ?? 0), 0);
    const paid = invoices.reduce((acc, i) => acc + Number(i.paid_paise ?? 0), 0);
    const balance = invoices.reduce((acc, i) => acc + Number(i.balance_paise ?? 0), 0);
    return { billed, paid, balance };
  }, [statement]);

  const isNoDuesClear = Boolean(noDues?.cleared ?? noDues?.is_clear ?? noDues?.no_dues);

  const handleStartOnlinePayment = async () => {
    if (!studentId || totals.balance <= 0) return;
    setInitiatingPay(true);
    setBanner(null);
    try {
      const openInvoiceIds = (statement?.invoices ?? [])
        .filter((i) => Number(i.balance_paise ?? 0) > 0)
        .map((i) => i.id);
      const order = await feesApi.startDuesPayment({
        student_id: studentId,
        invoice_ids: openInvoiceIds.length > 0 ? openInvoiceIds : undefined,
      });
      const orderRef = String(
        order.provider_order_id ?? order.order_id ?? order.id ?? "gateway_order_created",
      );
      setBanner({
        tone: "info",
        message: `Gateway payment order created (${orderRef}). Complete checkout via the configured Razorpay / UPI gateway on the Parent Fee Portal.`,
      });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not initiate online gateway payment.",
      });
    } finally {
      setInitiatingPay(false);
    }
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

      {/* Student Selector */}
      <FeeCard className="fee-no-print p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="stmt-student" className="mb-1 block text-xs font-semibold text-slate-600">
              Student Fee Statement & No-Dues Profile
            </label>
            <select
              id="stmt-student"
              className="fee-select"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
            >
              {directory.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                  {s.admission_number ? ` · ${s.admission_number}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!statement}
              className="fee-btn-ghost"
            >
              Print Statement
            </button>
            <button
              type="button"
              onClick={handleStartOnlinePayment}
              disabled={!studentId || totals.balance <= 0 || initiatingPay}
              className="fee-btn-gold"
            >
              {initiatingPay ? "Creating Gateway Order..." : "Initiate Secure Online Payment"}
            </button>
          </div>
        </div>
      </FeeCard>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile
          label="Total Billed"
          value={formatInrFromPaise(totals.billed)}
          hint={`${statement?.invoices.length ?? 0} invoice(s)`}
        />
        <KpiTile
          label="Total Paid"
          value={formatInrFromPaise(totals.paid)}
          hint={`${statement?.receipts.length ?? 0} receipt(s)`}
          tone="emerald"
        />
        <KpiTile
          label="Outstanding Balance"
          value={formatInrFromPaise(totals.balance)}
          hint={
            statement?.aging?.total_overdue_paise
              ? `${formatInrFromPaise(statement.aging.total_overdue_paise)} overdue`
              : "No overdue balance"
          }
          tone={totals.balance > 0 ? "rose" : "emerald"}
        />
        <KpiTile
          label="M25 No-Dues Clearance"
          value={isNoDuesClear ? "Cleared" : "Pending Dues"}
          hint="Required for TC / Certificates"
          tone={isNoDuesClear ? "emerald" : "amber"}
        />
      </div>

      {/* Printable Statement Sheet */}
      <div className="fee-receipt-sheet space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#0f1e3c] pb-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#0f1e3c]">{directory.tenantName}</h2>
            <p className="text-xs text-slate-600">
              Student Fee Ledger Statement · As of {statement?.as_of ?? directory.asOfDate}
            </p>
          </div>
          <div className="text-right text-xs">
            <div className="font-bold text-[#0f1e3c]">
              {selectedStudent?.full_name ?? "Student"}
            </div>
            <div className="font-mono text-slate-500">
              Adm No: {selectedStudent?.admission_number ?? "—"}
            </div>
          </div>
        </div>

        {/* Invoices Table */}
        <div>
          <h3 className="mb-2 text-sm font-bold text-[#0f1e3c]">Installment & Invoice Schedule</h3>
          {!statement || statement.invoices.length === 0 ? (
            <EmptyState
              title="No fee invoices on record"
              description="Fee demands generated for this student will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fee-table">
                <thead>
                  <tr>
                    <th>Invoice No.</th>
                    <th>Period</th>
                    <th>Due Date</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="font-mono text-xs font-semibold text-[#0f1e3c]">
                        {inv.invoice_no}
                      </td>
                      <td className="text-xs text-slate-700">{inv.period_label}</td>
                      <td className="font-mono text-xs text-slate-600">
                        {inv.due_date.slice(0, 10)}
                      </td>
                      <td className="font-mono text-xs">{formatInrFromPaise(inv.total_paise)}</td>
                      <td className="font-mono text-xs text-emerald-700">
                        {formatInrFromPaise(inv.paid_paise)}
                      </td>
                      <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                        {formatInrFromPaise(inv.balance_paise)}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            inv.balance_paise === 0
                              ? "emerald"
                              : inv.status === "overdue"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {inv.balance_paise === 0 ? "Paid" : inv.status}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Payment Receipts History */}
        <div>
          <h3 className="mb-2 text-sm font-bold text-[#0f1e3c]">Payment History & Receipts</h3>
          {!statement || statement.payments.length === 0 ? (
            <p className="text-xs text-slate-500">No payments recorded for this student yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="fee-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Method</th>
                    <th>Reference / UTR</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="font-mono text-xs text-slate-600">
                        {p.received_at.slice(0, 10)}
                      </td>
                      <td className="text-xs font-semibold uppercase text-[#0f1e3c]">
                        {p.method.replace(/_/g, " ")}
                      </td>
                      <td className="font-mono text-xs text-slate-600">
                        {p.reference_no || p.provider_txn_id || "—"}
                      </td>
                      <td className="font-mono text-xs font-bold text-emerald-700">
                        {formatInrFromPaise(p.amount_paise)}
                      </td>
                      <td>
                        <StatusBadge tone={p.status === "reversed" ? "rose" : "emerald"}>
                          {p.status}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

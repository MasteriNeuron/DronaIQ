"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  daysAgoIstDate,
  formatDateTimeIst,
  formatPaise,
  hasCapability,
  makeIdempotencyKey,
  mapCafeteriaError,
  parseRupeesToPaise,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaFacility,
  type CafeteriaOrder,
  type CafeteriaRefund,
  type CafeteriaShift,
  type CafeteriaStudentCharge,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/CafeteriaUI";

type OrdersTab = "orders" | "refunds" | "shifts" | "charges";

export function OrdersReconciliationConsole() {
  const [tab, setTab] = useState<OrdersTab>("orders");
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [fromDate, setFromDate] = useState(daysAgoIstDate(7));
  const [toDate, setToDate] = useState(todayIstDate());
  const [orders, setOrders] = useState<CafeteriaOrder[]>([]);
  const [refunds, setRefunds] = useState<CafeteriaRefund[]>([]);
  const [shifts, setShifts] = useState<CafeteriaShift[]>([]);
  const [charges, setCharges] = useState<CafeteriaStudentCharge[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Detail modal
  const [orderDetail, setOrderDetail] = useState<CafeteriaOrder | null>(null);
  const [shiftDetail, setShiftDetail] = useState<CafeteriaShift | null>(null);

  // Refund request modal
  const [refundOrder, setRefundOrder] = useState<CafeteriaOrder | null>(null);
  const [refundAmountRupees, setRefundAmountRupees] = useState("");
  const [refundReason, setRefundReason] = useState("");

  // Settle M11 student charge form
  const [settleStudentId, setSettleStudentId] = useState("");
  const [settleInvoiceId, setSettleInvoiceId] = useState("");

  const loadData = useCallback(async (facId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      const list = facRes.facilities ?? [];
      setFacilities(list);
      const targetId = facId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) setSelectedId(targetId);

      if (targetId) {
        const [fDet, ordRes, refRes, shRes, chgRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.listOrders({ facility_id: targetId, from: fromDate, to: toDate }),
          cafeteriaApi.listRefunds({ facility_id: targetId, from: fromDate, to: toDate }),
          cafeteriaApi.listShifts({ facility_id: targetId, from: fromDate, to: toDate }),
          cafeteriaApi.listCharges(targetId),
        ]);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        setOrders(ordRes.orders ?? []);
        setRefunds(refRes.refunds ?? []);
        setShifts(shRes.shifts ?? []);
        setCharges(chgRes.charges ?? []);
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, fromDate, toDate]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, fromDate, toDate, loadData]);

  const canApprove = hasCapability(caps, "approve");
  const canSettle = hasCapability(caps, "settle");

  const handleInspectOrder = async (orderId: string) => {
    setError(null);
    try {
      const full = await cafeteriaApi.getOrder(orderId);
      setOrderDetail(full);
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.cancelOrder(orderId, "Cancelled before payment");
      setSuccess("Draft/confirmed order cancelled.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVoidOrder = async (orderId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.voidOrder(orderId, "Manager void after verification");
      setSuccess("Paid order voided by manager.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOrder) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.requestRefund(refundOrder.id, {
        amount_paise: refundAmountRupees ? parseRupeesToPaise(refundAmountRupees) : undefined,
        reason: refundReason.trim(),
        idempotency_key: makeIdempotencyKey("ref"),
      });
      setRefundOrder(null);
      setRefundReason("");
      setRefundAmountRupees("");
      setSuccess("Refund requested. A different manager must approve or reject it.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDecideRefund = async (refundId: string, approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.decideRefund(refundId, {
        approve,
        note: approve ? "Approved after receipt check" : "Rejected by reviewer",
      });
      setSuccess(`Refund ${approve ? "approved" : "rejected"}.`);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRefund = async (refundId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.completeRefund(refundId, {
        payout_reference: `PAYOUT-${Date.now().toString().slice(-8)}`,
      });
      setSuccess("Refund payout completed.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInspectShift = async (shiftId: string) => {
    setError(null);
    try {
      const full = await cafeteriaApi.getShift(shiftId);
      setShiftDetail(full);
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  const handleReviewShift = async (shiftId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.reviewShift(shiftId, { note: "Cash variance verified by supervisor" });
      setSuccess("Cashier shift reviewed and signed off.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSettleCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.settleCharge(selectedId, {
        student_id: settleStudentId.trim(),
        invoice_id: settleInvoiceId.trim(),
      });
      setSettleStudentId("");
      setSettleInvoiceId("");
      setSuccess("Student charge receivables settled against M11 invoice.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Financial Controls & Separation of Duties"
        title="Orders, Refunds, Shifts & Student Charges"
        subtitle="Audit POS order history, execute manager voids, run multi-person refund approvals, review cashier drawer variances, and settle M11 student receivables."
        actions={
          <>
            <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
            <input className="caf-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <input className="caf-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </>
        }
      />

      <BoundaryDisclosure
        title="Separation of Duties & M12 Ledger Boundary"
        text="The database enforces separation of duties: cashiers cannot void paid orders, requesters cannot approve their own refunds, and cashiers cannot review their own shifts. M12 accounting_state remains not_posted."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="caf-tabbar">
        {(
          [
            ["orders", `Orders (${orders.length})`],
            ["refunds", `Refunds (${refunds.length})`],
            ["shifts", `Cashier Shifts (${shifts.length})`],
            ["charges", `Student Charges (${charges.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="caf-tab"
            data-active={tab === id ? "true" : "false"}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Panel title="Loading reconciliation records">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {tab === "orders" ? (
            <Panel title="POS Order History" subtitle="Inspect line items, cancel drafts, void paid orders (manager), or initiate refunds.">
              {orders.length === 0 ? (
                <EmptyState title="No orders in selected range" description="Adjust the date range or record orders in POS & Cashier." />
              ) : (
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Date (IST)</th>
                        <th>Customer</th>
                        <th>Payment</th>
                        <th>Total</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="font-mono text-xs font-semibold">{ord.order_no ?? ord.id.slice(0, 8)}</td>
                          <td className="caf-num text-xs">{formatDateTimeIst(ord.created_at)}</td>
                          <td className="text-xs">{ord.customer_kind}</td>
                          <td>
                            <div className="flex flex-wrap gap-1 items-center">
                              {ord.payment_method ? <StatusBadge status={ord.payment_method} /> : "—"}
                              {ord.payment_method === "upi_manual" ? (
                                <span className="text-[11px] text-[#b45309]">unverified</span>
                              ) : null}
                            </div>
                          </td>
                          <td className="caf-num font-bold">{formatPaise(ord.total_paise)}</td>
                          <td><StatusBadge status={ord.status} /></td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={() => void handleInspectOrder(ord.id)}>
                                Detail
                              </button>
                              {ord.status === "draft" || ord.status === "confirmed" ? (
                                <button type="button" className="caf-btn caf-btn-sm caf-btn-danger" disabled={busy} onClick={() => void handleCancelOrder(ord.id)}>
                                  Cancel
                                </button>
                              ) : null}
                              {ord.status === "paid" ? (
                                <>
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" disabled={busy} onClick={() => setRefundOrder(ord)}>
                                    Request Refund
                                  </button>
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-danger" disabled={busy || !canApprove} onClick={() => void handleVoidOrder(ord.id)}>
                                    Void
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          ) : null}

          {tab === "refunds" ? (
            <Panel title="Refund Lifecycle Queue" subtitle="Requested → Approved/Rejected (by a different approver) → Completed.">
              {refunds.length === 0 ? (
                <EmptyState title="No refunds in selected range" description="Refund requests initiated from paid orders appear here." />
              ) : (
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Amount</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Payout Ref</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refunds.map((rf) => (
                        <tr key={rf.id}>
                          <td className="font-mono text-xs">{rf.order_no ?? rf.order_id.slice(0, 8)}</td>
                          <td className="caf-num font-bold">{formatPaise(rf.amount_paise)}</td>
                          <td className="text-xs">{rf.reason}</td>
                          <td><StatusBadge status={rf.status} /></td>
                          <td className="font-mono text-xs">{rf.payout_reference ?? "—"}</td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              {rf.status === "requested" ? (
                                <>
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-primary" disabled={busy || !canApprove} onClick={() => void handleDecideRefund(rf.id, true)}>
                                    Approve
                                  </button>
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-danger" disabled={busy || !canApprove} onClick={() => void handleDecideRefund(rf.id, false)}>
                                    Reject
                                  </button>
                                </>
                              ) : null}
                              {rf.status === "approved" ? (
                                <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" disabled={busy} onClick={() => void handleCompleteRefund(rf.id)}>
                                  Complete Payout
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
            </Panel>
          ) : null}

          {tab === "shifts" ? (
            <Panel title="Cashier Shifts & Cash Variance Review" subtitle="Closed shifts must be reviewed by a different supervisor.">
              {shifts.length === 0 ? (
                <EmptyState title="No shifts in selected range" description="Cashier shifts opened on the POS terminal appear here." />
              ) : (
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Opened (IST)</th>
                        <th>Opening</th>
                        <th>Expected</th>
                        <th>Counted</th>
                        <th>Variance</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shifts.map((sh) => (
                        <tr key={sh.id}>
                          <td className="caf-num text-xs">{formatDateTimeIst(sh.opened_at)}</td>
                          <td className="caf-num">{formatPaise(sh.opening_cash_paise)}</td>
                          <td className="caf-num">{sh.expected_cash_paise !== undefined && sh.expected_cash_paise !== null ? formatPaise(sh.expected_cash_paise) : "—"}</td>
                          <td className="caf-num">{sh.counted_cash_paise !== undefined && sh.counted_cash_paise !== null ? formatPaise(sh.counted_cash_paise) : "—"}</td>
                          <td className="caf-num font-semibold">
                            {sh.variance_paise !== undefined && sh.variance_paise !== null ? formatPaise(sh.variance_paise) : "—"}
                          </td>
                          <td><StatusBadge status={sh.reviewed_at ? "completed" : sh.status} /></td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={() => void handleInspectShift(sh.id)}>
                                Detail
                              </button>
                              {sh.status === "closed" && !sh.reviewed_at ? (
                                <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" disabled={busy || !canApprove} onClick={() => void handleReviewShift(sh.id)}>
                                  Review &amp; Sign Off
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
            </Panel>
          ) : null}

          {tab === "charges" ? (
            <div className="flex flex-col gap-4">
              <Panel title="Settle Student Charges Against M11 Invoice" subtitle="Links open POS student receivables to an M11 fee invoice.">
                <form className="caf-form-grid" onSubmit={handleSettleCharge}>
                  <div className="caf-field">
                    <label className="caf-label">Student UUID</label>
                    <PersonSelect kind="student" className="caf-input font-mono" value={settleStudentId} onChange={setSettleStudentId} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">M11 Invoice UUID</label>
                    <input className="caf-input font-mono" value={settleInvoiceId} onChange={(e) => setSettleInvoiceId(e.target.value)} required />
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="caf-btn caf-btn-primary w-full" disabled={busy || !canSettle || !selectedId}>
                      Settle Receivables
                    </button>
                  </div>
                </form>
              </Panel>

              <Panel title="Student Charge Receivables" subtitle="Open and settled student_charge orders at this facility.">
                {charges.length === 0 ? (
                  <EmptyState title="No student charges recorded" description="Orders paid via student_charge appear here until settled." />
                ) : (
                  <div className="caf-table-wrap">
                    <table className="caf-table">
                      <thead>
                        <tr>
                          <th>Student ID</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th>M11 Invoice</th>
                          <th>Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {charges.map((ch) => (
                          <tr key={ch.id}>
                            <td className="font-mono text-xs">{ch.student_id}</td>
                            <td className="caf-num font-bold">{formatPaise(ch.amount_paise)}</td>
                            <td><StatusBadge status={ch.status} /></td>
                            <td className="font-mono text-xs">{ch.invoice_id ?? "Unsettled"}</td>
                            <td className="caf-num text-xs">{formatDateTimeIst(ch.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </div>
          ) : null}
        </>
      )}

      <ModalShell open={Boolean(orderDetail)} title={`Order Detail — ${orderDetail?.order_no ?? orderDetail?.id ?? ""}`} onClose={() => setOrderDetail(null)}>
        <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
          {JSON.stringify(orderDetail, null, 2)}
        </pre>
      </ModalShell>

      <ModalShell open={Boolean(shiftDetail)} title="Cashier Shift Detail" onClose={() => setShiftDetail(null)}>
        <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
          {JSON.stringify(shiftDetail, null, 2)}
        </pre>
      </ModalShell>

      <ModalShell open={Boolean(refundOrder)} title={`Request Refund — ${refundOrder?.order_no ?? ""}`} onClose={() => setRefundOrder(null)}>
        <form className="flex flex-col gap-3" onSubmit={handleRequestRefund}>
          <div className="caf-field">
            <label className="caf-label">Refund Amount (₹, leave blank for full {formatPaise(refundOrder?.total_paise)})</label>
            <input className="caf-input caf-num" value={refundAmountRupees} onChange={(e) => setRefundAmountRupees(e.target.value)} />
          </div>
          <div className="caf-field">
            <label className="caf-label">Reason (min 3 chars)</label>
            <input className="caf-input" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required minLength={3} />
          </div>
          <button type="submit" className="caf-btn caf-btn-gold self-start" disabled={busy}>
            Submit Refund Request
          </button>
        </form>
      </ModalShell>
    </div>
  );
}

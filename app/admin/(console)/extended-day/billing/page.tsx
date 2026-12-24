"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extApi,
  formatInr,
  makeIdempotencyKey,
  type ExtBillingRow,
  type ExtEnrolment,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, KpiCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function ExtendedDayBillingPage() {
  const [rows, setRows] = useState<ExtBillingRow[]>([]);
  const [enrolments, setEnrolments] = useState<ExtEnrolment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create billing link form
  const [enrolmentId, setEnrolmentId] = useState("");
  const [grossRupees, setGrossRupees] = useState("2500");
  const [discountRupees, setDiscountRupees] = useState("0");
  const [concessionReason, setConcessionReason] = useState("");
  const [m11InvoiceId, setM11InvoiceId] = useState("");

  // Refund request modal/panel state
  const [refundTargetId, setRefundTargetId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [billingData, enrolmentData] = await Promise.all([
        extApi.listBilling(),
        extApi.listEnrolments({ status: "active" }),
      ]);
      setRows(billingData);
      setEnrolments(enrolmentData);
      const firstEnrolment = enrolmentData[0];
      if (!enrolmentId && firstEnrolment) {
        setEnrolmentId(firstEnrolment.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load billing records.");
    } finally {
      setLoading(false);
    }
  }, [enrolmentId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleCreateBilling(e: React.FormEvent) {
    e.preventDefault();
    if (!enrolmentId) {
      setError("Select an active enrolment first.");
      return;
    }
    const grossPaise = Math.round(Number(grossRupees || 0) * 100);
    const discountPaise = Math.round(Number(discountRupees || 0) * 100);
    if (!Number.isFinite(grossPaise) || grossPaise < 0 || !Number.isFinite(discountPaise) || discountPaise < 0) {
      setError("Enter valid non-negative rupee amounts.");
      return;
    }
    if (discountPaise > grossPaise) {
      setError("Concession discount cannot exceed gross fee.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.createBilling({
        enrolment_id: enrolmentId,
        gross_paise: grossPaise,
        discount_paise: discountPaise,
        concession_reason: concessionReason.trim() || null,
        m11_invoice_id: m11InvoiceId.trim() || null,
        idempotency_key: makeIdempotencyKey("ext-bill"),
      });
      setNotice("Billing link created and synced to M11 reference.");
      setDiscountRupees("0");
      setConcessionReason("");
      setM11InvoiceId("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create billing record.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTargetId || refundReason.trim().length < 3) {
      setError("Provide a refund justification (minimum 3 characters).");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.requestRefund(refundTargetId, refundReason.trim());
      setNotice("Refund request recorded. A different authorised approver must review it (maker-checker enforced).");
      setRefundTargetId(null);
      setRefundReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refund request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideRefund(id: string, approve: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.decideRefund(id, approve);
      setNotice(
        approve
          ? "Refund approved in M35 and queued for M11 Finance settlement (not marked completed until M11 confirms)."
          : "Refund request rejected.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refund decision failed.");
    } finally {
      setBusy(false);
    }
  }

  const totalNet = rows.reduce((acc, r) => acc + Number(r.net_paise || 0), 0);
  const totalDiscount = rows.reduce((acc, r) => acc + Number(r.discount_paise || 0), 0);
  const pendingRefunds = rows.filter((r) => r.billing_status === "refund_requested").length;
  const approvedAwaitingM11 = rows.filter((r) => r.billing_status === "refund_approved").length;

  return (
    <div className="ext-stack">
      <PageHero
        title="Fees, Concessions & M11 Billing Bridge"
        subtitle="Link extended-day enrolments to Module 11 Finance invoices, apply documented concessions, and enforce maker-checker refund approvals."
      />

      <Banner
        kind="info"
        message="M11 Finance Ownership Boundary: M35 never marks a refund completed locally. Approved refunds remain in 'Refund Approved' status until Module 11 Finance confirms disbursement, and self-approval is blocked server-side."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="ext-kpi-grid">
        <KpiCard label="Billing Links" value={rows.length} note="Enrolments bridged to M11" />
        <KpiCard label="Total Net Fees" value={formatInr(totalNet)} note="After approved concessions" accent="gold" />
        <KpiCard label="Total Concessions" value={formatInr(totalDiscount)} note="Documented discounts" />
        <KpiCard
          label="Pending Refund Reviews"
          value={pendingRefunds}
          note={`${approvedAwaitingM11} approved awaiting M11`}
          accent={pendingRefunds > 0 ? "danger" : "default"}
        />
      </div>

      <GlassCard title="Create Enrolment Billing Link">
        <form onSubmit={handleCreateBilling} className="ext-form-grid">
          <div className="ext-field">
            <label className="ext-label" htmlFor="bill-enrolment">Active Enrolment</label>
            <select
              id="bill-enrolment"
              className="ext-select"
              value={enrolmentId}
              onChange={(e) => setEnrolmentId(e.target.value)}
              required
            >
              <option value="">Select active enrolment...</option>
              {enrolments.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.student_name} — {en.programme_title}
                </option>
              ))}
            </select>
          </div>

          <div className="ext-field">
            <label className="ext-label" htmlFor="bill-gross">Gross Fee (INR)</label>
            <input
              id="bill-gross"
              type="number"
              min="0"
              step="0.01"
              className="ext-input ext-tabular"
              value={grossRupees}
              onChange={(e) => setGrossRupees(e.target.value)}
              required
            />
          </div>

          <div className="ext-field">
            <label className="ext-label" htmlFor="bill-discount">Concession Discount (INR)</label>
            <input
              id="bill-discount"
              type="number"
              min="0"
              step="0.01"
              className="ext-input ext-tabular"
              value={discountRupees}
              onChange={(e) => setDiscountRupees(e.target.value)}
            />
          </div>

          <div className="ext-field">
            <label className="ext-label" htmlFor="bill-concession">Concession Reason (Optional)</label>
            <input
              id="bill-concession"
              type="text"
              className="ext-input"
              placeholder="e.g., Sibling concession / scholarship"
              value={concessionReason}
              onChange={(e) => setConcessionReason(e.target.value)}
            />
          </div>

          <div className="ext-field">
            <label className="ext-label" htmlFor="bill-m11">M11 Invoice UUID (Optional)</label>
            <input
              id="bill-m11"
              type="text"
              className="ext-input"
              placeholder="Existing M11 invoice ID if already issued"
              value={m11InvoiceId}
              onChange={(e) => setM11InvoiceId(e.target.value)}
            />
          </div>

          <div className="ext-field" style={{ justifyContent: "flex-end" }}>
            <button type="submit" className="ext-btn ext-btn-primary" disabled={busy || enrolments.length === 0}>
              {busy ? "Saving..." : "Create Billing Link"}
            </button>
          </div>
        </form>
      </GlassCard>

      {refundTargetId ? (
        <GlassCard
          title="Request Refund (Maker Step)"
          actions={
            <button
              type="button"
              className="ext-btn ext-btn-secondary ext-btn-sm"
              onClick={() => {
                setRefundTargetId(null);
                setRefundReason("");
              }}
            >
              Cancel
            </button>
          }
        >
          <form onSubmit={handleRequestRefund} className="ext-form-grid">
            <div className="ext-field" style={{ gridColumn: "1 / -1" }}>
              <label className="ext-label" htmlFor="refund-reason">Refund Justification</label>
              <input
                id="refund-reason"
                type="text"
                className="ext-input"
                placeholder="e.g., Mid-term withdrawal approved per school policy"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                required
              />
            </div>
            <div className="ext-actions">
              <button type="submit" className="ext-btn ext-btn-gold" disabled={busy}>
                Submit Refund Request
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="Billing & Refund Ledger">
        {loading ? (
          <EmptyState message="Loading billing records..." />
        ) : rows.length === 0 ? (
          <EmptyState message="No extended-day billing links recorded yet." />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Programme</th>
                  <th>Gross</th>
                  <th>Discount</th>
                  <th>Net Fee</th>
                  <th>Status</th>
                  <th>M11 Invoice</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.student_name}</div>
                      {r.concession_reason ? (
                        <div className="ext-muted" style={{ fontSize: "0.78rem" }}>
                          Concession: {r.concession_reason}
                        </div>
                      ) : null}
                    </td>
                    <td>{r.programme_title}</td>
                    <td className="ext-tabular">{formatInr(r.gross_paise)}</td>
                    <td className="ext-tabular">{formatInr(r.discount_paise)}</td>
                    <td className="ext-tabular" style={{ fontWeight: 600 }}>
                      {formatInr(r.net_paise)}
                    </td>
                    <td>
                      <StatusPill status={r.billing_status} />
                      {r.refund_reason ? (
                        <div className="ext-muted" style={{ fontSize: "0.75rem", marginTop: "0.25rem" }}>
                          {r.refund_reason}
                        </div>
                      ) : null}
                    </td>
                    <td className="ext-tabular" style={{ fontSize: "0.8rem" }}>
                      {r.m11_invoice_id ? r.m11_invoice_id.slice(0, 8) + "…" : "Pending M11"}
                    </td>
                    <td>
                      <div className="ext-actions">
                        {r.billing_status === "pending" || r.billing_status === "invoiced" || r.billing_status === "paid" ? (
                          <button
                            type="button"
                            className="ext-btn ext-btn-secondary ext-btn-sm"
                            disabled={busy}
                            onClick={() => setRefundTargetId(r.id)}
                          >
                            Request Refund
                          </button>
                        ) : null}
                        {r.billing_status === "refund_requested" ? (
                          <>
                            <button
                              type="button"
                              className="ext-btn ext-btn-gold ext-btn-sm"
                              disabled={busy}
                              onClick={() => void handleDecideRefund(r.id, true)}
                            >
                              Approve (Checker)
                            </button>
                            <button
                              type="button"
                              className="ext-btn ext-btn-danger ext-btn-sm"
                              disabled={busy}
                              onClick={() => void handleDecideRefund(r.id, false)}
                            >
                              Reject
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
      </GlassCard>
    </div>
  );
}

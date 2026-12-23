"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  type AllocationRecord,
  type AllocationStatus,
  describeHostelError,
  formatDate,
  formatDateTime,
  hostelApi,
  type HostelRecord,
  isValidUuid,
  type StudentHistoryResponse,
  type StudentOverviewResponse,
  type TransferRecord,
  type TransferStatus,
} from "../_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  LoadingBlock,
  Modal,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

type TabKey = "allocations" | "transfers" | "student_lookup";

export function AllocationsConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [tab, setTab] = useState<TabKey>("allocations");

  const [allocStatus, setAllocStatus] = useState<"" | AllocationStatus>("");
  const [allocations, setAllocations] = useState<AllocationRecord[]>([]);
  const [transferStatus, setTransferStatus] = useState<"" | TransferStatus>("");
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Action modals
  const [reasonModal, setReasonModal] = useState<{
    mode: "checkout" | "cancel";
    allocation: AllocationRecord;
  } | null>(null);
  const [reasonText, setReasonText] = useState("");

  const [renewTarget, setRenewTarget] = useState<AllocationRecord | null>(null);
  const [renewSessionId, setRenewSessionId] = useState("");
  const [renewExpires, setRenewExpires] = useState("168");

  const [transferTarget, setTransferTarget] = useState<AllocationRecord | null>(null);
  const [toBedId, setToBedId] = useState("");
  const [transferReason, setTransferReason] = useState("");

  const [decideTransferTarget, setDecideTransferTarget] = useState<TransferRecord | null>(null);
  const [dtApprove, setDtApprove] = useState(true);
  const [dtNote, setDtNote] = useState("");

  // Student lookup
  const [lookupStudentId, setLookupStudentId] = useState("");
  const [history, setHistory] = useState<StudentHistoryResponse | null>(null);
  const [overview, setOverview] = useState<StudentOverviewResponse | null>(null);

  const loadHostels = useCallback(async () => {
    try {
      const list = await hostelApi.listHostels();
      setHostels(list);
      const param = new URLSearchParams(window.location.search).get("hostel");
      const first = list[0];
      const next = param && list.some((h) => h.id === param) ? param : first ? first.id : "";
      setHostelId(next);
    } catch (err) {
      setError(describeHostelError(err));
      setLoading(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    if (!hostelId) {
      setAllocations([]);
      setTransfers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [aList, tList] = await Promise.all([
        hostelApi.listAllocations({
          hostel_id: hostelId,
          status: allocStatus || undefined,
          limit: 100,
        }),
        hostelApi.listTransfers(hostelId, transferStatus || undefined),
      ]);
      setAllocations(aList);
      setTransfers(tList);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, allocStatus, transferStatus]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHostels();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHostels]);

  useEffect(() => {
    if (!hostelId) return;
    const id = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [hostelId, loadData]);

  const handleRespond = async (id: string, accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.respondOffer(id, accept);
      setNotice(accept ? "Offer accepted." : "Offer declined; bed released.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckIn = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.checkIn(id);
      setNotice(
        `Boarder checked in. M11 billing state: ${res.billing_state ?? "unknown"}.`,
      );
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRetryBilling = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.retryBilling(id);
      setNotice(
        res.billing_state === "billed"
          ? `M11 invoice issued (${res.invoice_id ?? "linked"}).`
          : `Billing retry result: ${res.billing_state}.`,
      );
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReasonSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonModal) return;
    if (reasonText.trim().length < 3) {
      setError("A reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (reasonModal.mode === "checkout") {
        await hostelApi.checkOut(reasonModal.allocation.id, reasonText.trim());
        setNotice(
          "Boarder checked out. Any fee refund adjustments are handled directly in M11 Finance.",
        );
      } else {
        await hostelApi.cancelAllocation(reasonModal.allocation.id, reasonText.trim());
        setNotice("Allocation cancelled and bed released.");
      }
      setReasonModal(null);
      setReasonText("");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    if (!isValidUuid(renewSessionId)) {
      setError("Next Academic Session ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.renewAllocation(renewTarget.id, {
        session_id: renewSessionId.trim(),
        expires_hours: Number(renewExpires) || 168,
      });
      setRenewTarget(null);
      setRenewSessionId("");
      setNotice("Renewal offer created on the same bed for the selected session.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTransferRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget) return;
    if (!isValidUuid(toBedId)) {
      setError("Destination Bed ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.requestTransfer(transferTarget.id, {
        to_bed_id: toBedId.trim(),
        reason: transferReason.trim(),
      });
      setTransferTarget(null);
      setToBedId("");
      setTransferReason("");
      setNotice("Room transfer requested (requires maker-checker approval).");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTransferDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideTransferTarget) return;
    if (!dtApprove && dtNote.trim().length < 3) {
      setError("A rejection note of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.decideTransfer(decideTransferTarget.id, {
        approve: dtApprove,
        note: dtNote.trim() || undefined,
      });
      setDecideTransferTarget(null);
      setDtNote("");
      setNotice(
        dtApprove
          ? "Transfer approved and executed atomically."
          : "Transfer request rejected.",
      );
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLookupStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUuid(lookupStudentId)) {
      setError("Student ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    setHistory(null);
    setOverview(null);
    try {
      const h = await hostelApi.studentHistory(lookupStudentId.trim());
      setHistory(h);
      try {
        const ov = await hostelApi.studentOverview(lookupStudentId.trim());
        setOverview(ov);
      } catch {
        // Overview endpoint enforces M4 family scope; staff without guardian link still see full history.
      }
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Lifecycle · Check-In · Transfers · M11 Billing"
        title="Allocations, Transfers & Student History"
        subtitle="Manage bed offers, check-in/check-out, session renewals, atomic room transfers, M11 invoice retries, and student boarding timelines."
        actions={
          <button
            type="button"
            className="hst-btn hst-btn-hero"
            onClick={() => void loadData()}
            disabled={loading}
          >
            Refresh
          </button>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}
      {notice ? (
        <FeedbackBanner tone="ok" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker hostels={hostels} value={hostelId} onChange={setHostelId} />
          {tab === "allocations" ? (
            <select
              aria-label="Filter allocations"
              className="hst-select"
              style={{ width: "auto" }}
              value={allocStatus}
              onChange={(e) => setAllocStatus(e.target.value as "" | AllocationStatus)}
            >
              <option value="">All statuses</option>
              <option value="offered">Offered</option>
              <option value="accepted">Accepted</option>
              <option value="checked_in">Checked In</option>
              <option value="checked_out">Checked Out</option>
              <option value="transferred">Transferred</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Expired</option>
            </select>
          ) : null}
          {tab === "transfers" ? (
            <select
              aria-label="Filter transfers"
              className="hst-select"
              style={{ width: "auto" }}
              value={transferStatus}
              onChange={(e) => setTransferStatus(e.target.value as "" | TransferStatus)}
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          ) : null}
        </div>
        <div className="hst-tabs" role="tablist" aria-label="Allocation views">
          {(
            [
              ["allocations", "Allocations"],
              ["transfers", "Room Transfers"],
              ["student_lookup", "Student History"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className="hst-tab"
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {tab === "allocations" ? (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Hostel Allocations ({allocations.length})</h2>
              <p className="hst-card-sub">
                Check-in triggers M11 invoicing when the room type is fee-linked. Check-out releases the bed; M11 owns fee refunds.
              </p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock />
          ) : allocations.length === 0 ? (
            <EmptyState
              title="No allocations for this hostel"
              detail="Issue an offer from Applications & Waitlist to create an allocation."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    <th>Boarder</th>
                    <th>Room / Bed</th>
                    <th>Status</th>
                    <th>Validity</th>
                    <th>M11 Billing</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allocations.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{a.student_name ?? a.student_id}</div>
                        <div className="hst-hint">{a.class_label ?? "—"}</div>
                      </td>
                      <td className="hst-mono">
                        {a.room_no ?? "—"} / {a.bed_no ?? "—"}
                      </td>
                      <td>
                        <StatusBadge value={a.status} />
                        {a.status === "offered" && a.offer_expires_at ? (
                          <div className="hst-hint">
                            Expires {formatDateTime(a.offer_expires_at)}
                          </div>
                        ) : null}
                      </td>
                      <td className="hst-num">
                        {formatDate(a.valid_from)} → {formatDate(a.valid_to)}
                      </td>
                      <td>
                        <StatusBadge value={a.billing_state ?? "pending"} />
                        {a.invoice_id ? (
                          <div className="hst-mono hst-hint">
                            Inv: {a.invoice_id.slice(0, 8)}…
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="hst-row-actions">
                          {a.status === "offered" ? (
                            <>
                              <button
                                type="button"
                                className="hst-btn hst-btn-ok hst-btn-sm"
                                disabled={busy}
                                onClick={() => void handleRespond(a.id, true)}
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                className="hst-btn hst-btn-danger hst-btn-sm"
                                disabled={busy}
                                onClick={() => void handleRespond(a.id, false)}
                              >
                                Decline
                              </button>
                            </>
                          ) : null}
                          {a.status === "accepted" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-primary hst-btn-sm"
                              disabled={busy}
                              onClick={() => void handleCheckIn(a.id)}
                            >
                              Check In
                            </button>
                          ) : null}
                          {a.status === "offered" || a.status === "accepted" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-ghost hst-btn-sm"
                              onClick={() => {
                                setReasonModal({ mode: "cancel", allocation: a });
                                setReasonText("");
                              }}
                            >
                              Cancel
                            </button>
                          ) : null}
                          {a.status === "checked_in" ? (
                            <>
                              <button
                                type="button"
                                className="hst-btn hst-btn-ghost hst-btn-sm"
                                onClick={() => {
                                  setTransferTarget(a);
                                  setToBedId("");
                                  setTransferReason("");
                                }}
                              >
                                Transfer
                              </button>
                              <button
                                type="button"
                                className="hst-btn hst-btn-ghost hst-btn-sm"
                                onClick={() => {
                                  setRenewTarget(a);
                                  setRenewSessionId("");
                                  setRenewExpires("168");
                                }}
                              >
                                Renew
                              </button>
                              {a.billing_state === "blocked" ? (
                                <button
                                  type="button"
                                  className="hst-btn hst-btn-gold hst-btn-sm"
                                  disabled={busy}
                                  onClick={() => void handleRetryBilling(a.id)}
                                >
                                  Retry M11 Bill
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="hst-btn hst-btn-danger hst-btn-sm"
                                onClick={() => {
                                  setReasonModal({ mode: "checkout", allocation: a });
                                  setReasonText("");
                                }}
                              >
                                Check Out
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
        </section>
      ) : null}

      {tab === "transfers" ? (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Room &amp; Hostel Transfers ({transfers.length})</h2>
              <p className="hst-card-sub">
                Maker-checker enforced: transfer requesters cannot approve their own requests.
              </p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock />
          ) : transfers.length === 0 ? (
            <EmptyState
              title="No transfers found"
              detail="Request a transfer from any checked-in boarder on the Allocations tab."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    <th>Boarder</th>
                    <th>Destination Bed</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Requested</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 600 }}>{t.student_name ?? t.student_id}</td>
                      <td className="hst-mono">{t.to_bed_id}</td>
                      <td>{t.reason ?? "—"}</td>
                      <td>
                        <StatusBadge value={t.status} />
                        {t.decision_note ? (
                          <div className="hst-hint">{t.decision_note}</div>
                        ) : null}
                      </td>
                      <td className="hst-num">{formatDateTime(t.created_at)}</td>
                      <td>
                        {t.status === "pending" ? (
                          <button
                            type="button"
                            className="hst-btn hst-btn-primary hst-btn-sm"
                            onClick={() => {
                              setDecideTransferTarget(t);
                              setDtApprove(true);
                              setDtNote("");
                            }}
                          >
                            Decide
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "student_lookup" ? (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Student Boarding History &amp; Overview</h2>
              <p className="hst-card-sub">
                Inspect a student&apos;s allocation timeline and transfer records.
              </p>
            </div>
          </div>
          <div className="hst-card-body">
            <form
              onSubmit={(e) => void handleLookupStudent(e)}
              style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}
            >
              <input
                aria-label="Student UUID"
                className="hst-input hst-mono"
                style={{ maxWidth: 380 }}
                placeholder="Enter student UUID"
                value={lookupStudentId}
                onChange={(e) => setLookupStudentId(e.target.value)}
              />
              <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
                {busy ? "Looking up..." : "Lookup Student"}
              </button>
            </form>

            {overview ? (
              <div className="hst-banner" data-tone="info" style={{ marginBottom: 14 }}>
                <span>
                  Family Overview: {overview.allocation ? `${overview.allocation.hostel} · Room ${overview.allocation.room_no} / ${overview.allocation.bed_no} (${overview.allocation.status})` : "No active allocation"} · {overview.open_leaves.length} open leave(s) · {overview.visible_incidents.length} guardian-visible incident(s).
                </span>
              </div>
            ) : null}

            {history ? (
              <div className="hst-grid-2">
                <div>
                  <h3 className="hst-card-title" style={{ marginBottom: 8 }}>
                    Allocations ({history.allocations.length})
                  </h3>
                  {history.allocations.length === 0 ? (
                    <div className="hst-hint">No allocation history.</div>
                  ) : (
                    <div className="hst-table-wrap">
                      <table className="hst-table">
                        <thead>
                          <tr>
                            <th>Status</th>
                            <th>Validity</th>
                            <th>Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.allocations.map((al) => (
                            <tr key={al.id}>
                              <td>
                                <StatusBadge value={al.status} />
                              </td>
                              <td className="hst-num">
                                {formatDate(al.valid_from)} → {formatDate(al.valid_to)}
                              </td>
                              <td>{al.end_reason ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                <div>
                  <h3 className="hst-card-title" style={{ marginBottom: 8 }}>
                    Transfers ({history.transfers.length})
                  </h3>
                  {history.transfers.length === 0 ? (
                    <div className="hst-hint">No transfers recorded.</div>
                  ) : (
                    <div className="hst-table-wrap">
                      <table className="hst-table">
                        <thead>
                          <tr>
                            <th>Status</th>
                            <th>To Bed</th>
                            <th>Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.transfers.map((tr) => (
                            <tr key={tr.id}>
                              <td>
                                <StatusBadge value={tr.status} />
                              </td>
                              <td className="hst-mono">{tr.to_bed_id.slice(0, 8)}…</td>
                              <td className="hst-num">{formatDateTime(tr.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Checkout / Cancel Modal */}
      <Modal
        open={Boolean(reasonModal)}
        title={
          reasonModal?.mode === "checkout"
            ? `Check Out · ${reasonModal.allocation.student_name ?? ""}`
            : `Cancel Allocation · ${reasonModal?.allocation.student_name ?? ""}`
        }
        onClose={() => setReasonModal(null)}
      >
        <form onSubmit={(e) => void handleReasonSubmit(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="al-reason">
              Reason (3–300 chars) *
            </label>
            <textarea
              id="al-reason"
              className="hst-textarea"
              required
              minLength={3}
              maxLength={300}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setReasonModal(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-danger" disabled={busy}>
              Confirm
            </button>
          </div>
        </form>
      </Modal>

      {/* Renew Modal */}
      <Modal
        open={Boolean(renewTarget)}
        title={`Renew Allocation · ${renewTarget?.student_name ?? ""}`}
        onClose={() => setRenewTarget(null)}
      >
        <form onSubmit={(e) => void handleRenew(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="ren-sess">
              Target Academic Session UUID *
            </label>
            <input
              id="ren-sess"
              className="hst-input hst-mono"
              required
              value={renewSessionId}
              onChange={(e) => setRenewSessionId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="ren-exp">
              Offer Expiry (hours, 1–720)
            </label>
            <input
              id="ren-exp"
              type="number"
              min={1}
              max={720}
              className="hst-input"
              value={renewExpires}
              onChange={(e) => setRenewExpires(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setRenewTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Issue Renewal Offer
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Request Modal */}
      <Modal
        open={Boolean(transferTarget)}
        title={`Request Room Transfer · ${transferTarget?.student_name ?? ""}`}
        onClose={() => setTransferTarget(null)}
      >
        <form onSubmit={(e) => void handleTransferRequest(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="tr-bed">
              Destination Bed UUID *
            </label>
            <input
              id="tr-bed"
              className="hst-input hst-mono"
              required
              value={toBedId}
              onChange={(e) => setToBedId(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="tr-reason">
              Reason (3–300 chars) *
            </label>
            <textarea
              id="tr-reason"
              className="hst-textarea"
              required
              minLength={3}
              maxLength={300}
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setTransferTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Submit Transfer
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Decision Modal */}
      <Modal
        open={Boolean(decideTransferTarget)}
        title={`Decide Transfer · ${decideTransferTarget?.student_name ?? ""}`}
        onClose={() => setDecideTransferTarget(null)}
      >
        <form onSubmit={(e) => void handleTransferDecision(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dt-choice">
              Decision
            </label>
            <select
              id="dt-choice"
              className="hst-select"
              value={dtApprove ? "approve" : "reject"}
              onChange={(e) => setDtApprove(e.target.value === "approve")}
            >
              <option value="approve">Approve &amp; Move Boarder</option>
              <option value="reject">Reject Transfer</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dt-note">
              Note {!dtApprove ? "* (required)" : "(optional)"}
            </label>
            <textarea
              id="dt-note"
              className="hst-textarea"
              required={!dtApprove}
              minLength={!dtApprove ? 3 : 0}
              maxLength={300}
              value={dtNote}
              onChange={(e) => setDtNote(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setDecideTransferTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Decision
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}

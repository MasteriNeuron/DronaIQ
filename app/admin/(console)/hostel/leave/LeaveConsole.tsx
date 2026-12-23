"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  describeHostelError,
  formatDateTime,
  generateIdempotencyKey,
  hostelApi,
  type HostelRecord,
  isValidUuid,
  type LeaveKind,
  type LeaveRecord,
  type LeaveStatus,
} from "../_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  KpiTile,
  LoadingBlock,
  Modal,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

const GUARDIAN_CONSENT_KINDS: readonly LeaveKind[] = ["weekend", "home", "medical"];

export function LeaveConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | LeaveStatus>("");
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Request modal
  const [createOpen, setCreateOpen] = useState(false);
  const [fStudentId, setFStudentId] = useState("");
  const [fKind, setFKind] = useState<LeaveKind>("weekend");
  const [fFrom, setFFrom] = useState("");
  const [fTo, setFTo] = useState("");
  const [fEscort, setFEscort] = useState("");
  const [fReason, setFReason] = useState("");

  // Decision modal
  const [decideTarget, setDecideTarget] = useState<LeaveRecord | null>(null);
  const [dApprove, setDApprove] = useState(true);
  const [dNote, setDNote] = useState("");

  // Return modal
  const [returnTarget, setReturnTarget] = useState<LeaveRecord | null>(null);
  const [retNote, setRetNote] = useState("");

  const loadHostels = useCallback(async () => {
    try {
      const list = await hostelApi.listHostels();
      setHostels(list);
      const first = list[0];
      setHostelId(first ? first.id : "");
    } catch (err) {
      setError(describeHostelError(err));
      setLoading(false);
    }
  }, []);

  const loadLeaves = useCallback(async () => {
    if (!hostelId) {
      setLeaves([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.listLeaves({
        hostel_id: hostelId,
        status: statusFilter || undefined,
        limit: 100,
      });
      setLeaves(data);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, statusFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHostels();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHostels]);

  useEffect(() => {
    if (!hostelId) return;
    const id = window.setTimeout(() => {
      void loadLeaves();
    }, 0);
    return () => window.clearTimeout(id);
  }, [hostelId, loadLeaves]);

  const counts = useMemo(() => {
    let requested = 0;
    let departed = 0;
    let overdue = 0;
    let missing = 0;
    for (const l of leaves) {
      if (l.status === "requested") requested += 1;
      else if (l.status === "departed") departed += 1;
      else if (l.status === "overdue") overdue += 1;
      else if (l.status === "missing") missing += 1;
    }
    return { requested, departed, overdue, missing };
  }, [leaves]);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUuid(fStudentId)) {
      setError("Student ID must be a valid UUID.");
      return;
    }
    if (!fFrom || !fTo) {
      setError("Departure and expected return timestamps are required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.requestLeave({
        student_id: fStudentId.trim(),
        kind: fKind,
        from_at: new Date(fFrom).toISOString(),
        to_at: new Date(fTo).toISOString(),
        reason: fReason.trim(),
        escort_name: fEscort.trim() || undefined,
        idempotency_key: generateIdempotencyKey("hst-leave"),
      });
      setCreateOpen(false);
      setFStudentId("");
      setFEscort("");
      setFReason("");
      setNotice("Leave request submitted. Guardians are notified for consent when required.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConsent = async (leaveId: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.consentLeave(leaveId);
      setNotice("Guardian consent recorded.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideTarget) return;
    if (!dApprove && dNote.trim().length < 3) {
      setError("A rejection reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.decideLeave(decideTarget.id, {
        approve: dApprove,
        note: dNote.trim() || undefined,
      });
      setDecideTarget(null);
      setDNote("");
      setNotice(dApprove ? "Leave approved." : "Leave rejected.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDepart = async (leaveId: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.departLeave(leaveId);
      setNotice("Boarder departure recorded. Guardians notified in-app.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    setBusy(true);
    setError(null);
    try {
      await hostelApi.returnLeave(returnTarget.id, retNote.trim() || undefined);
      setReturnTarget(null);
      setRetNote("");
      setNotice("Boarder return recorded. Guardians notified in-app.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (leaveId: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.cancelLeave(leaveId);
      setNotice("Leave cancelled.");
      await loadLeaves();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Leave · Gate Pass · Safeguarding"
        title="Hostel Leave & Pass Management"
        subtitle="Track leave requests, verified guardian consent, warden approvals, gate departure/return logs, and overdue or missing boarder alerts."
        actions={
          <>
            <button
              type="button"
              className="hst-btn hst-btn-gold"
              onClick={() => setCreateOpen(true)}
            >
              + Request Leave
            </button>
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => void loadLeaves()}
              disabled={loading}
            >
              Refresh
            </button>
          </>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}
      {notice ? (
        <FeedbackBanner tone="ok" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}

      {counts.missing > 0 || counts.overdue > 0 ? (
        <FeedbackBanner
          tone="danger"
          message={`Active safeguarding alert in this hostel: ${counts.missing} missing and ${counts.overdue} overdue boarder(s). Record return immediately once verified at the gate.`}
        />
      ) : null}

      <section className="hst-kpi-grid">
        <KpiTile label="Awaiting Decision" value={counts.requested} tone="warn" />
        <KpiTile label="Currently Departed" value={counts.departed} tone="default" />
        <KpiTile
          label="Overdue Returns"
          value={counts.overdue}
          tone={counts.overdue > 0 ? "danger" : "ok"}
        />
        <KpiTile
          label="Missing Escalations"
          value={counts.missing}
          tone={counts.missing > 0 ? "danger" : "ok"}
        />
      </section>

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker hostels={hostels} value={hostelId} onChange={setHostelId} />
          <select
            aria-label="Filter leave status"
            className="hst-select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | LeaveStatus)}
          >
            <option value="">All statuses</option>
            <option value="requested">Requested</option>
            <option value="approved">Approved</option>
            <option value="departed">Departed</option>
            <option value="overdue">Overdue</option>
            <option value="missing">Missing</option>
            <option value="returned">Returned</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div className="hst-hint">
          Weekend, home, and medical leaves require verified guardian tap consent before approval.
        </div>
      </section>

      <section className="hst-card">
        <div className="hst-card-head">
          <div>
            <h2 className="hst-card-title">Leave &amp; Pass Register ({leaves.length})</h2>
            <p className="hst-card-sub">
              Staff cannot approve their own leave requests. Guardian consent cannot be bypassed by verbal confirmation.
            </p>
          </div>
        </div>
        {loading ? (
          <LoadingBlock />
        ) : leaves.length === 0 ? (
          <EmptyState
            title="No leave records found"
            detail="Submit a leave request or adjust the status filter."
          />
        ) : (
          <div className="hst-table-wrap">
            <table className="hst-table">
              <thead>
                <tr>
                  <th>Boarder</th>
                  <th>Kind &amp; Window</th>
                  <th>Guardian Consent</th>
                  <th>Status</th>
                  <th>Movement Log</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map((l) => {
                  const needsConsent = GUARDIAN_CONSENT_KINDS.includes(l.kind);
                  return (
                    <tr key={l.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{l.student_name ?? l.student_id}</div>
                        <div className="hst-hint">{l.class_label ?? "—"}</div>
                      </td>
                      <td>
                        <StatusBadge value={l.kind} tone="gold" />
                        <div className="hst-hint hst-num" style={{ marginTop: 4 }}>
                          {formatDateTime(l.from_at)} → {formatDateTime(l.to_at)}
                        </div>
                        {l.reason ? <div className="hst-hint">{l.reason}</div> : null}
                      </td>
                      <td>
                        {l.guardian_confirmed ? (
                          <StatusBadge value="approved" label="Verified" />
                        ) : needsConsent ? (
                          <StatusBadge value="requested" label="Required (Pending)" />
                        ) : (
                          <span className="hst-hint">Optional</span>
                        )}
                      </td>
                      <td>
                        <StatusBadge value={l.status} />
                        {l.overdue_at ? (
                          <div className="hst-hint">Overdue: {formatDateTime(l.overdue_at)}</div>
                        ) : null}
                        {l.missing_at ? (
                          <div className="hst-hint">Missing: {formatDateTime(l.missing_at)}</div>
                        ) : null}
                      </td>
                      <td className="hst-num hst-hint">
                        <div>Out: {formatDateTime(l.departed_at)}</div>
                        <div>In: {formatDateTime(l.returned_at)}</div>
                      </td>
                      <td>
                        <div className="hst-row-actions">
                          {l.status === "requested" && !l.guardian_confirmed ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-ghost hst-btn-sm"
                              disabled={busy}
                              title="Only a verified guardian of this student can record consent"
                              onClick={() => void handleConsent(l.id)}
                            >
                              Guardian Consent
                            </button>
                          ) : null}
                          {l.status === "requested" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-primary hst-btn-sm"
                              onClick={() => {
                                setDecideTarget(l);
                                setDApprove(true);
                                setDNote("");
                              }}
                            >
                              Decide
                            </button>
                          ) : null}
                          {l.status === "approved" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-gold hst-btn-sm"
                              disabled={busy}
                              onClick={() => void handleDepart(l.id)}
                            >
                              Mark Departed
                            </button>
                          ) : null}
                          {l.status === "departed" ||
                          l.status === "overdue" ||
                          l.status === "missing" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-ok hst-btn-sm"
                              onClick={() => {
                                setReturnTarget(l);
                                setRetNote("");
                              }}
                            >
                              Mark Returned
                            </button>
                          ) : null}
                          {l.status === "requested" || l.status === "approved" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-danger hst-btn-sm"
                              disabled={busy}
                              onClick={() => void handleCancel(l.id)}
                            >
                              Cancel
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
      </section>

      {/* Request Leave Modal */}
      <Modal open={createOpen} title="Request Hostel Leave" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleRequest(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="lv-stu">
              Boarder Student UUID *
            </label>
            <input
              id="lv-stu"
              className="hst-input hst-mono"
              required
              value={fStudentId}
              onChange={(e) => setFStudentId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="lv-kind">
              Leave Type *
            </label>
            <select
              id="lv-kind"
              className="hst-select"
              value={fKind}
              onChange={(e) => setFKind(e.target.value as LeaveKind)}
            >
              <option value="weekend">Weekend (guardian consent required)</option>
              <option value="home">Home (guardian consent required)</option>
              <option value="medical">Medical (guardian consent required)</option>
              <option value="emergency">Emergency</option>
              <option value="outing">Outing</option>
              <option value="event">School Event</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="lv-from">
              Departure Date &amp; Time *
            </label>
            <input
              id="lv-from"
              type="datetime-local"
              className="hst-input"
              required
              value={fFrom}
              onChange={(e) => setFFrom(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="lv-to">
              Expected Return Date &amp; Time *
            </label>
            <input
              id="lv-to"
              type="datetime-local"
              className="hst-input"
              required
              value={fTo}
              onChange={(e) => setFTo(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="lv-escort">
              Escort Name (optional)
            </label>
            <input
              id="lv-escort"
              className="hst-input"
              maxLength={120}
              value={fEscort}
              onChange={(e) => setFEscort(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="lv-reason">
              Reason (3–500 chars) *
            </label>
            <textarea
              id="lv-reason"
              className="hst-textarea"
              required
              minLength={3}
              maxLength={500}
              value={fReason}
              onChange={(e) => setFReason(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Submit Leave Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Decide Leave Modal */}
      <Modal
        open={Boolean(decideTarget)}
        title={`Decide Leave · ${decideTarget?.student_name ?? ""}`}
        onClose={() => setDecideTarget(null)}
      >
        <form onSubmit={(e) => void handleDecide(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dl-choice">
              Decision
            </label>
            <select
              id="dl-choice"
              className="hst-select"
              value={dApprove ? "approve" : "reject"}
              onChange={(e) => setDApprove(e.target.value === "approve")}
            >
              <option value="approve">Approve Leave</option>
              <option value="reject">Reject Leave</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dl-note">
              Decision Note {!dApprove ? "* (required)" : "(optional)"}
            </label>
            <textarea
              id="dl-note"
              className="hst-textarea"
              required={!dApprove}
              minLength={!dApprove ? 3 : 0}
              maxLength={300}
              value={dNote}
              onChange={(e) => setDNote(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setDecideTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Decision
            </button>
          </div>
        </form>
      </Modal>

      {/* Return Modal */}
      <Modal
        open={Boolean(returnTarget)}
        title={`Record Return · ${returnTarget?.student_name ?? ""}`}
        onClose={() => setReturnTarget(null)}
      >
        <form onSubmit={(e) => void handleReturn(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="ret-note">
              Return Note (optional, 3–300 chars if provided)
            </label>
            <textarea
              id="ret-note"
              className="hst-textarea"
              maxLength={300}
              value={retNote}
              onChange={(e) => setRetNote(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setReturnTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-ok" disabled={busy}>
              Confirm Return
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}

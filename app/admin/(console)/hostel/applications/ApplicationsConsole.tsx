"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  type ApplicationRecord,
  type ApplicationStatus,
  describeHostelError,
  formatDateTime,
  generateIdempotencyKey,
  hostelApi,
  type HostelRecord,
  isValidUuid,
  type RoomTypeRecord,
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

export function ApplicationsConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomTypeRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | ApplicationStatus>("");
  const [apps, setApps] = useState<ApplicationRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New application modal
  const [createOpen, setCreateOpen] = useState(false);
  const [fStudentId, setFStudentId] = useState("");
  const [fSessionId, setFSessionId] = useState("");
  const [fHostelId, setFHostelId] = useState("");
  const [fRoomTypeId, setFRoomTypeId] = useState("");
  const [fDocs, setFDocs] = useState("");
  const [fNote, setFNote] = useState("");

  // Decision modal
  const [decideTarget, setDecideTarget] = useState<ApplicationRecord | null>(null);
  const [dChoice, setDChoice] = useState<"approve" | "waitlist" | "reject">("approve");
  const [dPriority, setDPriority] = useState("0");
  const [dNote, setDNote] = useState("");

  // Offer modal
  const [offerTarget, setOfferTarget] = useState<ApplicationRecord | null>(null);
  const [oBedId, setOBedId] = useState("");
  const [oValidFrom, setOValidFrom] = useState("");
  const [oValidTo, setOValidTo] = useState("");
  const [oExpires, setOExpires] = useState("72");

  const loadMeta = useCallback(async () => {
    try {
      const [hList, rtList] = await Promise.all([
        hostelApi.listHostels(),
        hostelApi.listRoomTypes(),
      ]);
      setHostels(hList);
      setRoomTypes(rtList);
    } catch (err) {
      setError(describeHostelError(err));
    }
  }, []);

  const loadApps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.listApplications({
        hostel_id: hostelId || undefined,
        status: statusFilter || undefined,
        limit: 100,
      });
      setApps(data);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, statusFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadMeta();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadMeta]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadApps();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadApps]);

  const counts = useMemo(() => {
    let submitted = 0;
    let approved = 0;
    let waitlisted = 0;
    let allocated = 0;
    for (const a of apps) {
      if (a.status === "submitted") submitted += 1;
      else if (a.status === "approved") approved += 1;
      else if (a.status === "waitlisted") waitlisted += 1;
      else if (a.status === "allocated") allocated += 1;
    }
    return { submitted, approved, waitlisted, allocated };
  }, [apps]);

  const hostelNameMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const h of hostels) m[h.id] = `${h.code} · ${h.name}`;
    return m;
  }, [hostels]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUuid(fStudentId) || !isValidUuid(fSessionId)) {
      setError("Student ID and Academic Session ID must be valid UUIDs.");
      return;
    }
    const docList = fDocs
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    for (const d of docList) {
      if (!isValidUuid(d)) {
        setError(`Invalid M25 document UUID: ${d}`);
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.createApplication({
        student_id: fStudentId.trim(),
        academic_session_id: fSessionId.trim(),
        hostel_id: fHostelId || null,
        room_type_id: fRoomTypeId || null,
        note: fNote.trim() || undefined,
        document_ids: docList.length > 0 ? docList : undefined,
        idempotency_key: generateIdempotencyKey("hst-app"),
      });
      setCreateOpen(false);
      setFStudentId("");
      setFDocs("");
      setFNote("");
      setNotice("Hostel application submitted.");
      await loadApps();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideTarget) return;
    if (dChoice === "reject" && dNote.trim().length < 3) {
      setError("A rejection reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.decideApplication(decideTarget.id, {
        decision: dChoice,
        note: dNote.trim() || undefined,
        priority: Number(dPriority) || 0,
      });
      setDecideTarget(null);
      setDNote("");
      setNotice(`Application marked ${dChoice === "approve" ? "approved" : dChoice === "waitlist" ? "waitlisted" : "rejected"}.`);
      await loadApps();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.withdrawApplication(id);
      setNotice("Application withdrawn.");
      await loadApps();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTarget) return;
    if (oBedId.trim() && !isValidUuid(oBedId)) {
      setError("Bed ID must be a valid UUID or left blank for automatic bed assignment.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.offerApplication(offerTarget.id, {
        bed_id: oBedId.trim() || undefined,
        valid_from: oValidFrom || undefined,
        valid_to: oValidTo || undefined,
        expires_hours: Number(oExpires) || 72,
      });
      setOfferTarget(null);
      setOBedId("");
      setNotice("Hostel bed offer issued. Guardian notified in-app.");
      await loadApps();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Admissions · Waitlist · Bed Offers"
        title="Hostel Applications & Waitlist"
        subtitle="Review boarding applications, manage priority-ordered waitlists, verify M25 supporting documents, and issue bed offers with maker-checker enforcement."
        actions={
          <>
            <button
              type="button"
              className="hst-btn hst-btn-gold"
              onClick={() => setCreateOpen(true)}
            >
              + Submit Application
            </button>
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => void loadApps()}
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

      <section className="hst-kpi-grid">
        <KpiTile label="Submitted" value={counts.submitted} sub="Awaiting review" tone="warn" />
        <KpiTile label="Approved" value={counts.approved} sub="Ready for bed offer" tone="ok" />
        <KpiTile
          label="Waitlisted"
          value={counts.waitlisted}
          sub="Manual promotion by position"
          tone="gold"
        />
        <KpiTile label="Allocated" value={counts.allocated} sub="Bed offered or checked in" />
      </section>

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker
            hostels={hostels}
            value={hostelId}
            onChange={setHostelId}
            includeAll
            allLabel="All accessible hostels"
          />
          <select
            aria-label="Filter by status"
            className="hst-select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | ApplicationStatus)}
          >
            <option value="">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="approved">Approved</option>
            <option value="waitlisted">Waitlisted</option>
            <option value="allocated">Allocated</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="expired">Expired</option>
          </select>
        </div>
        <div className="hst-hint">
          Waitlist promotion is manual: wardens offer beds in waitlist position order.
        </div>
      </section>

      <section className="hst-card">
        <div className="hst-card-head">
          <div>
            <h2 className="hst-card-title">Applications ({apps.length})</h2>
            <p className="hst-card-sub">
              Ordered by priority and submission timestamp. Applicants cannot decide their own applications.
            </p>
          </div>
        </div>

        {loading ? (
          <LoadingBlock label="Loading applications..." />
        ) : apps.length === 0 ? (
          <EmptyState
            title="No applications found"
            detail="Submit a new hostel application or clear your filters."
          />
        ) : (
          <div className="hst-table-wrap">
            <table className="hst-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Hostel</th>
                  <th>Status / Waitlist</th>
                  <th>Priority &amp; Docs</th>
                  <th>Submitted</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {apps.map((app) => (
                  <tr key={app.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {app.student_name ?? app.student_id ?? "Student"}
                      </div>
                      <div className="hst-hint">
                        {app.class_label ? `${app.class_label}` : ""}
                        {app.gender ? ` · ${app.gender}` : ""}
                      </div>
                    </td>
                    <td>
                      {app.hostel_id ? hostelNameMap[app.hostel_id] ?? app.hostel_id : "Any eligible"}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <StatusBadge value={app.status} />
                        {app.status === "waitlisted" && app.waitlist_position ? (
                          <StatusBadge
                            value="waitlisted"
                            tone="gold"
                            label={`Waitlist #${app.waitlist_position}`}
                          />
                        ) : null}
                      </div>
                      {app.decision_note ? (
                        <div className="hst-hint" style={{ marginTop: 4 }}>
                          {app.decision_note}
                        </div>
                      ) : null}
                    </td>
                    <td className="hst-num">
                      <div>Priority: {app.priority ?? 0}</div>
                      <div className="hst-hint">
                        {app.document_ids?.length ?? 0} M25 doc(s)
                      </div>
                    </td>
                    <td className="hst-num">{formatDateTime(app.created_at)}</td>
                    <td>
                      <div className="hst-row-actions">
                        {app.status === "submitted" ||
                        app.status === "waitlisted" ||
                        app.status === "approved" ? (
                          <button
                            type="button"
                            className="hst-btn hst-btn-ghost hst-btn-sm"
                            onClick={() => {
                              setDecideTarget(app);
                              setDChoice(app.status === "approved" ? "waitlist" : "approve");
                              setDPriority(String(app.priority ?? 0));
                              setDNote("");
                            }}
                          >
                            Decide
                          </button>
                        ) : null}
                        {app.status === "approved" || app.status === "waitlisted" ? (
                          <button
                            type="button"
                            className="hst-btn hst-btn-primary hst-btn-sm"
                            onClick={() => {
                              setOfferTarget(app);
                              setOBedId("");
                              setOValidFrom("");
                              setOValidTo("");
                              setOExpires("72");
                            }}
                          >
                            Make Offer
                          </button>
                        ) : null}
                        {app.status === "submitted" ||
                        app.status === "approved" ||
                        app.status === "waitlisted" ? (
                          <button
                            type="button"
                            className="hst-btn hst-btn-danger hst-btn-sm"
                            disabled={busy}
                            onClick={() => void handleWithdraw(app.id)}
                          >
                            Withdraw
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
      </section>

      {/* Submit Application Modal */}
      <Modal
        open={createOpen}
        title="Submit Hostel Application"
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={(e) => void handleCreate(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="app-stu">
              Student UUID *
            </label>
            <input
              id="app-stu"
              className="hst-input hst-mono"
              required
              value={fStudentId}
              onChange={(e) => setFStudentId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="app-sess">
              Academic Session UUID *
            </label>
            <input
              id="app-sess"
              className="hst-input hst-mono"
              required
              value={fSessionId}
              onChange={(e) => setFSessionId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="app-hst">
              Preferred Hostel (optional)
            </label>
            <select
              id="app-hst"
              className="hst-select"
              value={fHostelId}
              onChange={(e) => setFHostelId(e.target.value)}
            >
              <option value="">Any eligible hostel</option>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.code} — {h.name} ({h.kind})
                </option>
              ))}
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="app-rt">
              Preferred Room Type (optional)
            </label>
            <select
              id="app-rt"
              className="hst-select"
              value={fRoomTypeId}
              onChange={(e) => setFRoomTypeId(e.target.value)}
            >
              <option value="">Any room type</option>
              {roomTypes
                .filter((r) => r.status === "active")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.bed_capacity} beds)
                  </option>
                ))}
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="app-docs">
              M25 Supporting Document UUIDs (comma-separated, optional)
            </label>
            <input
              id="app-docs"
              className="hst-input hst-mono"
              placeholder="Up to 10 verified student document UUIDs"
              value={fDocs}
              onChange={(e) => setFDocs(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="app-note">
              Application Note (optional)
            </label>
            <textarea
              id="app-note"
              className="hst-textarea"
              maxLength={500}
              value={fNote}
              onChange={(e) => setFNote(e.target.value)}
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
              {busy ? "Submitting..." : "Submit Application"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Decide Modal */}
      <Modal
        open={Boolean(decideTarget)}
        title={`Decide Application · ${decideTarget?.student_name ?? ""}`}
        onClose={() => setDecideTarget(null)}
      >
        <form onSubmit={(e) => void handleDecide(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="dec-choice">
              Decision *
            </label>
            <select
              id="dec-choice"
              className="hst-select"
              value={dChoice}
              onChange={(e) =>
                setDChoice(e.target.value as "approve" | "waitlist" | "reject")
              }
            >
              <option value="approve">Approve</option>
              <option value="waitlist">Waitlist</option>
              <option value="reject">Reject</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="dec-prio">
              Priority (0–100)
            </label>
            <input
              id="dec-prio"
              type="number"
              min={0}
              max={100}
              className="hst-input"
              value={dPriority}
              onChange={(e) => setDPriority(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dec-note">
              Decision Note {dChoice === "reject" ? "* (required)" : "(optional)"}
            </label>
            <textarea
              id="dec-note"
              className="hst-textarea"
              required={dChoice === "reject"}
              minLength={dChoice === "reject" ? 3 : 0}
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
              Confirm Decision
            </button>
          </div>
        </form>
      </Modal>

      {/* Offer Modal */}
      <Modal
        open={Boolean(offerTarget)}
        title={`Issue Bed Offer · ${offerTarget?.student_name ?? ""}`}
        onClose={() => setOfferTarget(null)}
      >
        <form onSubmit={(e) => void handleOffer(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="off-bed">
              Specific Bed UUID (leave blank to auto-pick first eligible free bed)
            </label>
            <input
              id="off-bed"
              className="hst-input hst-mono"
              placeholder="Optional bed UUID"
              value={oBedId}
              onChange={(e) => setOBedId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="off-from">
              Valid From (optional)
            </label>
            <input
              id="off-from"
              type="date"
              className="hst-input"
              value={oValidFrom}
              onChange={(e) => setOValidFrom(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="off-to">
              Valid To (optional)
            </label>
            <input
              id="off-to"
              type="date"
              className="hst-input"
              value={oValidTo}
              onChange={(e) => setOValidTo(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="off-exp">
              Offer Expiry (hours, 1–720)
            </label>
            <input
              id="off-exp"
              type="number"
              min={1}
              max={720}
              className="hst-input"
              value={oExpires}
              onChange={(e) => setOExpires(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setOfferTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Issue Offer
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}

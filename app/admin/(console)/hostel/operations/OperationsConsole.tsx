"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  describeHostelError,
  formatDateTime,
  generateIdempotencyKey,
  hostelApi,
  type HostelRecord,
  type HostelRequestRecord,
  isValidUuid,
  type NoticeAudience,
  type RequestKind,
  type RequestStatus,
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

type TabKey = "requests" | "notices";

export function OperationsConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [tab, setTab] = useState<TabKey>("requests");

  const [statusFilter, setStatusFilter] = useState<"" | RequestStatus>("");
  const [kindFilter, setKindFilter] = useState<"" | RequestKind>("");
  const [requests, setRequests] = useState<HostelRequestRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create request modal
  const [createOpen, setCreateOpen] = useState(false);
  const [rKind, setRKind] = useState<RequestKind>("maintenance");
  const [rTitle, setRTitle] = useState("");
  const [rDesc, setRDesc] = useState("");
  const [rRoomId, setRRoomId] = useState("");
  const [rStudentId, setRStudentId] = useState("");

  // Link modal
  const [linkTarget, setLinkTarget] = useState<HostelRequestRecord | null>(null);
  const [facReqId, setFacReqId] = useState("");
  const [deskTicketId, setDeskTicketId] = useState("");

  // Resolve modal
  const [resolveTarget, setResolveTarget] = useState<HostelRequestRecord | null>(null);
  const [resStatus, setResStatus] = useState<"resolved" | "closed">("resolved");
  const [resNote, setResNote] = useState("");

  // Notice composer
  const [nTitle, setNTitle] = useState("");
  const [nBody, setNBody] = useState("");
  const [nAudience, setNAudience] = useState<NoticeAudience>("guardians");
  const [lastQueued, setLastQueued] = useState<{
    notice_id: string;
    recipients: number;
    audience: NoticeAudience;
  } | null>(null);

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

  const loadRequests = useCallback(async () => {
    if (!hostelId) {
      setRequests([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.listRequests({
        hostel_id: hostelId,
        status: statusFilter || undefined,
        kind: kindFilter || undefined,
        limit: 100,
      });
      setRequests(data);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, statusFilter, kindFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHostels();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHostels]);

  useEffect(() => {
    if (!hostelId) return;
    const id = window.setTimeout(() => {
      void loadRequests();
    }, 0);
    return () => window.clearTimeout(id);
  }, [hostelId, loadRequests]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostelId) return;
    if (rRoomId.trim() && !isValidUuid(rRoomId)) {
      setError("Room ID must be a valid UUID or left blank.");
      return;
    }
    if (rStudentId.trim() && !isValidUuid(rStudentId)) {
      setError("Student ID must be a valid UUID or left blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.createRequest({
        hostel_id: hostelId,
        room_id: rRoomId.trim() || undefined,
        student_id: rStudentId.trim() || undefined,
        kind: rKind,
        title: rTitle.trim(),
        description: rDesc.trim() || undefined,
        idempotency_key: generateIdempotencyKey("hst-req"),
      });
      setCreateOpen(false);
      setRTitle("");
      setRDesc("");
      setRRoomId("");
      setRStudentId("");
      setNotice("Hostel request logged.");
      await loadRequests();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTarget) return;
    if (!facReqId.trim() && !deskTicketId.trim()) {
      setError("Provide an M23 Facilities Request UUID or a Helpdesk Ticket UUID.");
      return;
    }
    if (facReqId.trim() && !isValidUuid(facReqId)) {
      setError("M23 Facilities Request ID must be a valid UUID.");
      return;
    }
    if (deskTicketId.trim() && !isValidUuid(deskTicketId)) {
      setError("Helpdesk Ticket ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.linkRequest(linkTarget.id, {
        fac_request_id: facReqId.trim() || undefined,
        desk_ticket_id: deskTicketId.trim() || undefined,
      });
      setLinkTarget(null);
      setFacReqId("");
      setDeskTicketId("");
      setNotice("Request linked and marked forwarded.");
      await loadRequests();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    if (resNote.trim().length < 3) {
      setError("A resolution summary of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.resolveRequest(resolveTarget.id, {
        status: resStatus,
        resolution: resNote.trim(),
      });
      setResolveTarget(null);
      setResNote("");
      setNotice(`Request marked ${resStatus}.`);
      await loadRequests();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePublishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostelId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.publishNotice(hostelId, {
        title: nTitle.trim(),
        body: nBody.trim(),
        audience: nAudience,
      });
      setLastQueued({
        notice_id: res.notice_id,
        recipients: res.recipients,
        audience: nAudience,
      });
      setNTitle("");
      setNBody("");
      setNotice(
        `In-app notice queued for ${res.recipients} recipient(s) and domain event emitted for M18.`,
      );
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Maintenance · Complaints · Hostel Notices"
        title="Hostel Requests & Notices"
        subtitle="Track hostel maintenance requests and boarder complaints with M23 Facilities linkage, and queue single-hostel notices via M18."
        actions={
          <>
            {tab === "requests" ? (
              <button
                type="button"
                className="hst-btn hst-btn-gold"
                onClick={() => setCreateOpen(true)}
              >
                + Log Request
              </button>
            ) : null}
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => void loadRequests()}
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

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker hostels={hostels} value={hostelId} onChange={setHostelId} />
          {tab === "requests" ? (
            <>
              <select
                aria-label="Filter request status"
                className="hst-select"
                style={{ width: "auto" }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "" | RequestStatus)}
              >
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="forwarded">Forwarded</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
              <select
                aria-label="Filter request kind"
                className="hst-select"
                style={{ width: "auto" }}
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as "" | RequestKind)}
              >
                <option value="">All kinds</option>
                <option value="maintenance">Maintenance</option>
                <option value="complaint">Complaint</option>
                <option value="other">Other</option>
              </select>
            </>
          ) : null}
        </div>
        <div className="hst-tabs" role="tablist" aria-label="Operations tabs">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "requests"}
            className="hst-tab"
            onClick={() => setTab("requests")}
          >
            Complaints &amp; Maintenance
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "notices"}
            className="hst-tab"
            onClick={() => setTab("notices")}
          >
            Hostel Notices (M18)
          </button>
        </div>
      </section>

      {tab === "requests" ? (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Hostel Requests ({requests.length})</h2>
              <p className="hst-card-sub">
                Link maintenance work to verified M23 Facilities requests or store an optional Helpdesk ticket reference.
              </p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock />
          ) : requests.length === 0 ? (
            <EmptyState
              title="No requests for this hostel"
              detail="Log a maintenance issue or boarder complaint above."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    <th>Created</th>
                    <th>Kind</th>
                    <th>Title &amp; Details</th>
                    <th>External Links</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td className="hst-num">{formatDateTime(r.created_at)}</td>
                      <td>
                        <StatusBadge value={r.kind} tone="neutral" />
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.title}</div>
                        {r.description ? <div className="hst-hint">{r.description}</div> : null}
                        {r.resolution ? (
                          <div className="hst-hint">Resolution: {r.resolution}</div>
                        ) : null}
                      </td>
                      <td className="hst-mono hst-hint">
                        <div>
                          M23 Fac: {r.fac_request_id ? r.fac_request_id.slice(0, 8) + "…" : "—"}
                        </div>
                        <div>
                          Desk (soft):{" "}
                          {r.desk_ticket_id ? r.desk_ticket_id.slice(0, 8) + "…" : "—"}
                        </div>
                      </td>
                      <td>
                        <StatusBadge value={r.status} />
                      </td>
                      <td>
                        <div className="hst-row-actions">
                          {r.status !== "closed" ? (
                            <>
                              <button
                                type="button"
                                className="hst-btn hst-btn-ghost hst-btn-sm"
                                onClick={() => {
                                  setLinkTarget(r);
                                  setFacReqId(r.fac_request_id ?? "");
                                  setDeskTicketId(r.desk_ticket_id ?? "");
                                }}
                              >
                                Link M23 / Desk
                              </button>
                              <button
                                type="button"
                                className="hst-btn hst-btn-primary hst-btn-sm"
                                onClick={() => {
                                  setResolveTarget(r);
                                  setResStatus("resolved");
                                  setResNote(r.resolution ?? "");
                                }}
                              >
                                Resolve
                              </button>
                            </>
                          ) : (
                            "—"
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Publish Single-Hostel Notice</h2>
              <p className="hst-card-sub">
                Notices target one hostel at a time. In-app notifications are queued immediately and a hostel.notice.published event is emitted for M18. External SMS, email, or WhatsApp delivery is handled by M18 and is not verified on this screen.
              </p>
            </div>
          </div>
          <div className="hst-card-body">
            {lastQueued ? (
              <div style={{ marginBottom: 16 }}>
                <FeedbackBanner
                  tone="info"
                  message={`Notice queued (${lastQueued.notice_id.slice(0, 8)}…) for ${lastQueued.recipients} in-app recipient(s) (${lastQueued.audience}). External channel delivery status is tracked in M18 Communications.`}
                />
              </div>
            ) : null}

            <form
              onSubmit={(e) => void handlePublishNotice(e)}
              className="hst-form-grid"
              style={{ maxWidth: 720 }}
            >
              <div className="hst-field">
                <label className="hst-label" htmlFor="not-aud">
                  Audience *
                </label>
                <select
                  id="not-aud"
                  className="hst-select"
                  value={nAudience}
                  onChange={(e) => setNAudience(e.target.value as NoticeAudience)}
                >
                  <option value="guardians">Guardians of checked-in boarders</option>
                  <option value="staff">Hostel staff (warden, matron, security)</option>
                  <option value="both">Both guardians and hostel staff</option>
                </select>
              </div>
              <div className="hst-field">
                <label className="hst-label" htmlFor="not-title">
                  Title (3–120 chars) *
                </label>
                <input
                  id="not-title"
                  className="hst-input"
                  required
                  minLength={3}
                  maxLength={120}
                  placeholder="e.g. Weekend Inspection & Curfew Schedule"
                  value={nTitle}
                  onChange={(e) => setNTitle(e.target.value)}
                />
              </div>
              <div className="hst-field hst-form-full">
                <label className="hst-label" htmlFor="not-body">
                  Message Body (3–1000 chars) *
                </label>
                <textarea
                  id="not-body"
                  className="hst-textarea"
                  style={{ minHeight: 120 }}
                  required
                  minLength={3}
                  maxLength={1000}
                  value={nBody}
                  onChange={(e) => setNBody(e.target.value)}
                />
              </div>
              <div className="hst-form-full">
                <button
                  type="submit"
                  className="hst-btn hst-btn-primary"
                  disabled={busy || !hostelId}
                >
                  {busy ? "Queueing..." : "Queue Hostel Notice"}
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Create Request Modal */}
      <Modal open={createOpen} title="Log Hostel Request" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreateRequest(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="req-kind">
              Kind *
            </label>
            <select
              id="req-kind"
              className="hst-select"
              value={rKind}
              onChange={(e) => setRKind(e.target.value as RequestKind)}
            >
              <option value="maintenance">Maintenance</option>
              <option value="complaint">Complaint</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="req-room">
              Room UUID (optional)
            </label>
            <input
              id="req-room"
              className="hst-input hst-mono"
              value={rRoomId}
              onChange={(e) => setRRoomId(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="req-stu">
              Boarder Student UUID (optional)
            </label>
            <input
              id="req-stu"
              className="hst-input hst-mono"
              value={rStudentId}
              onChange={(e) => setRStudentId(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="req-title">
              Title (3–160 chars) *
            </label>
            <input
              id="req-title"
              className="hst-input"
              required
              minLength={3}
              maxLength={160}
              value={rTitle}
              onChange={(e) => setRTitle(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="req-desc">
              Description (optional)
            </label>
            <textarea
              id="req-desc"
              className="hst-textarea"
              maxLength={1500}
              value={rDesc}
              onChange={(e) => setRDesc(e.target.value)}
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
              Log Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Link Request Modal */}
      <Modal
        open={Boolean(linkTarget)}
        title={`Link External Ticket · ${linkTarget?.title ?? ""}`}
        onClose={() => setLinkTarget(null)}
      >
        <form onSubmit={(e) => void handleLinkRequest(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="lnk-fac">
              M23 Facilities Request UUID (verified)
            </label>
            <input
              id="lnk-fac"
              className="hst-input hst-mono"
              value={facReqId}
              onChange={(e) => setFacReqId(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="lnk-desk">
              Helpdesk Ticket UUID (unchecked soft link)
            </label>
            <input
              id="lnk-desk"
              className="hst-input hst-mono"
              value={deskTicketId}
              onChange={(e) => setDeskTicketId(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setLinkTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Link &amp; Forward
            </button>
          </div>
        </form>
      </Modal>

      {/* Resolve Request Modal */}
      <Modal
        open={Boolean(resolveTarget)}
        title={`Resolve Request · ${resolveTarget?.title ?? ""}`}
        onClose={() => setResolveTarget(null)}
      >
        <form onSubmit={(e) => void handleResolveRequest(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="res-st">
              Status
            </label>
            <select
              id="res-st"
              className="hst-select"
              value={resStatus}
              onChange={(e) => setResStatus(e.target.value as "resolved" | "closed")}
            >
              <option value="resolved">Resolved</option>
              <option value="closed">Closed (final)</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="res-note">
              Resolution (3–500 chars) *
            </label>
            <textarea
              id="res-note"
              className="hst-textarea"
              required
              minLength={3}
              maxLength={500}
              value={resNote}
              onChange={(e) => setResNote(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setResolveTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-ok" disabled={busy}>
              Confirm Resolution
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}

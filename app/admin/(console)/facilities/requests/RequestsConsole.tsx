"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardList, Paperclip, Plus, RefreshCw, Trash2, X } from "lucide-react";
import {
  FACILITY_CATEGORIES,
  facilitiesApi,
  generateIdempotencyKey,
  isUuid,
  type FacilityCategory,
  type FacilityLocation,
  type FacilityPriority,
  type MaintenanceRequest,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  formatFacDateTime,
  statusTone,
} from "../_components/FacilitiesUI";

export default function RequestsConsole() {
  const [requests, setRequests] = useState<MaintenanceRequest[]>([]);
  const [locations, setLocations] = useState<FacilityLocation[]>([]);
  const [selected, setSelected] = useState<MaintenanceRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  // New request form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<FacilityCategory>("electrical");
  const [priority, setPriority] = useState<FacilityPriority>("normal");
  const [locationId, setLocationId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [description, setDescription] = useState("");
  const [safetyRisk, setSafetyRisk] = useState(false);
  const [deskTicketId, setDeskTicketId] = useState("");
  const [incidentRef, setIncidentRef] = useState("");

  // Decision / document attachment
  const [decisionNote, setDecisionNote] = useState("");
  const [docRef, setDocRef] = useState("");
  const [docLabel, setDocLabel] = useState("");

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilitiesApi.requests.list({
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        mine: mineOnly ? "true" : undefined,
        limit: 100,
      });
      setRequests(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, mineOnly]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [reqRes, locRes] = await Promise.all([
          facilitiesApi.requests.list({ limit: 100 }),
          facilitiesApi.locations.list({ limit: 100 }),
        ]);
        if (!active) return;
        setRequests(reqRes.items ?? []);
        setLocations(locRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const inspectRequest = async (id: string) => {
    setError(null);
    try {
      const detail = await facilitiesApi.requests.get(id);
      setSelected(detail);
    } catch (err) {
      setError(err);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("req"),
        category,
        priority,
        title: title.trim(),
        safety_risk: safetyRisk,
      };
      if (locationId.trim() && isUuid(locationId)) body.location_id = locationId.trim();
      if (assetId.trim() && isUuid(assetId)) body.asset_id = assetId.trim();
      if (description.trim()) body.description = description.trim();
      if (deskTicketId.trim() && isUuid(deskTicketId)) body.desk_ticket_id = deskTicketId.trim();
      if (incidentRef.trim()) body.incident_ref = incidentRef.trim();

      const created = await facilitiesApi.requests.submit(body);
      setNotice(`Maintenance request ${created.request_no} submitted.`);
      setTitle("");
      setDescription("");
      setAssetId("");
      setDeskTicketId("");
      setIncidentRef("");
      setSafetyRisk(false);
      await loadRequests();
      await inspectRequest(created.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (decision: "approve" | "reject" | "duplicate") => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.requests.decide(selected.id, {
        decision,
        note: decisionNote.trim() || undefined,
      });
      setNotice(`Request ${selected.request_no} marked as ${decision}.`);
      setDecisionNote("");
      await inspectRequest(selected.id);
      await loadRequests();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.requests.cancel(selected.id, decisionNote.trim() || undefined);
      setNotice(`Request ${selected.request_no} cancelled.`);
      setDecisionNote("");
      await inspectRequest(selected.id);
      await loadRequests();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !docRef.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.documents.link({
        entity_kind: "request",
        entity_id: selected.id,
        document_ref: docRef.trim(),
        doc_kind: "photo",
        label: docLabel.trim() || undefined,
      });
      setNotice("M25 document reference linked to request.");
      setDocRef("");
      setDocLabel("");
      await inspectRequest(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveDoc = async (docId: string) => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.documents.remove(docId);
      await inspectRequest(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      r.request_no.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      r.category.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <ClipboardList size={13} aria-hidden />
              Maintenance Intake &amp; Triage
            </span>
            <h1 className="fac-hero-title fac-display">Maintenance Requests</h1>
            <p className="fac-hero-subtitle">
              Log campus repair issues with M38 helpdesk or M22 medical incident references, attach M25 photo
              references, and triage approved requests into tracked work orders.
            </p>
          </div>
        </div>
      </section>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice error={error} onRetry={() => void loadRequests()} />

      <div className="fac-grid-2">
        <section className="fac-card">
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display">Request Queue</h2>
              <p className="fac-card-desc">Select a request to approve, reject, mark duplicate, cancel, or attach M25 files.</p>
            </div>
            <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadRequests()}>
              <RefreshCw size={14} aria-hidden />
              Refresh
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            <input
              className="fac-input"
              style={{ flex: "1 1 180px" }}
              placeholder="Search request # or title…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <select
              className="fac-select"
              style={{ width: "auto" }}
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="submitted">Submitted</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="duplicate">Duplicate</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select
              className="fac-select"
              style={{ width: "auto" }}
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="">All priorities</option>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <label className="fac-checkbox-row">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
              Mine only
            </label>
          </div>

          {loading ? (
            <div className="fac-skeleton" style={{ height: 180 }} />
          ) : filteredRequests.length === 0 ? (
            <FacEmptyState
              icon={<ClipboardList size={22} aria-hidden />}
              title="No maintenance requests found"
              description="Submit a new maintenance request or clear your filters."
            />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>Request #</th>
                    <th>Title</th>
                    <th>Priority</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequests.map((req) => (
                    <tr
                      key={req.id}
                      style={{ cursor: "pointer", background: selected?.id === req.id ? "rgba(210,166,74,0.08)" : undefined }}
                      onClick={() => void inspectRequest(req.id)}
                    >
                      <td className="fac-tabular" style={{ fontWeight: 700, color: "var(--fac-navy)", whiteSpace: "nowrap" }}>
                        {req.request_no}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{req.title}</div>
                        <div style={{ fontSize: "0.74rem", color: "var(--fac-muted)" }}>
                          {req.category.replace(/_/g, " ")}
                          {req.safety_risk ? " · Safety risk" : ""}
                        </div>
                      </td>
                      <td>
                        <FacBadge tone={statusTone(req.priority)}>{req.priority}</FacBadge>
                      </td>
                      <td>
                        <FacBadge tone={statusTone(req.status)}>{req.status}</FacBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
          {selected ? (
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">{selected.request_no}</h2>
                  <p className="fac-card-desc">
                    {selected.title} · Submitted {formatFacDateTime(selected.created_at)}
                  </p>
                </div>
                <FacBadge tone={statusTone(selected.status)}>{selected.status}</FacBadge>
              </div>

              {selected.description ? <p style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.5 }}>{selected.description}</p> : null}

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                <FacBadge tone="navy">{selected.category.replace(/_/g, " ")}</FacBadge>
                <FacBadge tone={statusTone(selected.priority)}>{selected.priority}</FacBadge>
                {selected.safety_risk ? <FacBadge tone="coral">Safety Risk</FacBadge> : null}
                {selected.work_order_id ? <FacBadge tone="teal">Linked WO Created</FacBadge> : null}
                {selected.incident_ref ? <FacBadge tone="amber">M22 Ref: {selected.incident_ref}</FacBadge> : null}
              </div>

              {selected.status === "submitted" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.8rem" }}>
                  <input
                    className="fac-input"
                    placeholder="Decision or cancellation note (optional)"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                  />
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className="fac-btn fac-btn-primary fac-btn-sm"
                      disabled={submitting}
                      onClick={() => void handleDecision("approve")}
                    >
                      <Check size={14} aria-hidden />
                      Approve &amp; Create WO
                    </button>
                    <button
                      type="button"
                      className="fac-btn fac-btn-danger fac-btn-sm"
                      disabled={submitting}
                      onClick={() => void handleDecision("reject")}
                    >
                      <X size={14} aria-hidden />
                      Reject
                    </button>
                    <button
                      type="button"
                      className="fac-btn fac-btn-secondary fac-btn-sm"
                      disabled={submitting}
                      onClick={() => void handleDecision("duplicate")}
                    >
                      Mark Duplicate
                    </button>
                    <button
                      type="button"
                      className="fac-btn fac-btn-secondary fac-btn-sm"
                      disabled={submitting}
                      onClick={() => void handleCancel()}
                    >
                      Cancel Request
                    </button>
                  </div>
                </div>
              ) : null}

              <div style={{ borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.8rem" }}>
                <div className="fac-label" style={{ marginBottom: "0.45rem" }}>
                  M25 Document Attachments ({selected.documents?.length ?? 0})
                </div>
                {selected.documents && selected.documents.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginBottom: "0.65rem" }}>
                    {selected.documents.map((d) => (
                      <div key={d.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.82rem" }}>
                        <span>
                          <Paperclip size={13} style={{ display: "inline", marginRight: 5 }} aria-hidden />
                          {d.label || d.document_ref}
                        </span>
                        <button
                          type="button"
                          className="fac-btn fac-btn-secondary fac-btn-sm"
                          onClick={() => void handleRemoveDoc(d.id)}
                          aria-label="Remove document link"
                        >
                          <Trash2 size={13} aria-hidden />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <form onSubmit={(e) => void handleAttachDoc(e)} style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                  <input
                    className="fac-input"
                    style={{ flex: "1 1 150px" }}
                    placeholder="M25 document ref"
                    value={docRef}
                    onChange={(e) => setDocRef(e.target.value)}
                  />
                  <input
                    className="fac-input"
                    style={{ flex: "1 1 130px" }}
                    placeholder="Label (optional)"
                    value={docLabel}
                    onChange={(e) => setDocLabel(e.target.value)}
                  />
                  <button type="submit" className="fac-btn fac-btn-secondary fac-btn-sm" disabled={submitting || !docRef.trim()}>
                    Attach
                  </button>
                </form>
              </div>
            </section>
          ) : null}

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">
                  <Plus size={16} aria-hidden />
                  Submit Maintenance Request
                </h2>
                <p className="fac-card-desc">Every submission uses an automatic idempotency key to prevent duplicates.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="fac-form-grid">
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="req-title">
                  Issue Summary *
                </label>
                <input
                  id="req-title"
                  className="fac-input"
                  required
                  placeholder="Leaking chilled-water pipe outside Physics Lab"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-cat">
                  Category
                </label>
                <select
                  id="req-cat"
                  className="fac-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FacilityCategory)}
                >
                  {FACILITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-prio">
                  Priority
                </label>
                <select
                  id="req-prio"
                  className="fac-select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as FacilityPriority)}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-loc">
                  Location
                </label>
                <select id="req-loc" className="fac-select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">Select location (optional)</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-asset">
                  M17 Asset UUID (optional)
                </label>
                <input
                  id="req-asset"
                  className="fac-input"
                  placeholder="Asset UUID"
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-desk">
                  M38 Helpdesk Ticket UUID (optional)
                </label>
                <input
                  id="req-desk"
                  className="fac-input"
                  placeholder="Desk ticket UUID"
                  value={deskTicketId}
                  onChange={(e) => setDeskTicketId(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="req-m22">
                  M22 Medical Incident Ref (optional)
                </label>
                <input
                  id="req-m22"
                  className="fac-input"
                  placeholder="e.g. M22-INC-2026-014"
                  value={incidentRef}
                  onChange={(e) => setIncidentRef(e.target.value)}
                />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="req-desc">
                  Description
                </label>
                <textarea
                  id="req-desc"
                  className="fac-textarea"
                  placeholder="Exact room detail, observed hazard, or access hours…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-checkbox-row">
                  <input type="checkbox" checked={safetyRisk} onChange={(e) => setSafetyRisk(e.target.checked)} />
                  Flag as safety risk (elevates approval &amp; visibility)
                </label>
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Submit Request
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}

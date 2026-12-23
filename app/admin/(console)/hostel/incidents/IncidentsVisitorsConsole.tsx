"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  describeHostelError,
  formatDateTime,
  generateIdempotencyKey,
  hasHostelCap,
  hostelApi,
  type HostelRecord,
  type IncidentDetail,
  type IncidentKind,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentSummary,
  isValidIndianMobile,
  isValidUuid,
  isValidWelfareRef,
  type VisitorIdProofType,
  type VisitorRecord,
  type VisitorStatus,
} from "../_lib/api";
import {
  Drawer,
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  LoadingBlock,
  Modal,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

type TabKey = "incidents" | "visitors";

export function IncidentsVisitorsConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [tab, setTab] = useState<TabKey>("incidents");

  // Incidents state
  const [incStatus, setIncStatus] = useState<"" | IncidentStatus>("");
  const [incSeverity, setIncSeverity] = useState<"" | IncidentSeverity>("");
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [incidentDetail, setIncidentDetail] = useState<IncidentDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Visitors state
  const [visStatus, setVisStatus] = useState<"" | VisitorStatus>("");
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Report incident modal
  const [reportOpen, setReportOpen] = useState(false);
  const [iKind, setIKind] = useState<IncidentKind>("discipline");
  const [iSeverity, setISeverity] = useState<IncidentSeverity>("medium");
  const [iSummary, setISummary] = useState("");
  const [iDetails, setIDetails] = useState("");
  const [iGuardianVis, setIGuardianVis] = useState(false);
  const [iWelfareRef, setIWelfareRef] = useState("");
  const [iDiscId, setIDiscId] = useState("");
  const [iStudentIds, setIStudentIds] = useState("");

  // Update incident state inside drawer
  const [uStatus, setUStatus] = useState<IncidentStatus>("under_review");
  const [uResolution, setUResolution] = useState("");
  const [uGuardianVis, setUGuardianVis] = useState(false);
  const [uWelfareRef, setUWelfareRef] = useState("");
  const [uDiscId, setUDiscId] = useState("");

  // Visitor modals
  const [visitOpen, setVisitOpen] = useState(false);
  const [vStudentId, setVStudentId] = useState("");
  const [vName, setVName] = useState("");
  const [vPhone, setVPhone] = useState("+91");
  const [vRel, setVRel] = useState("");
  const [vProofType, setVProofType] = useState<VisitorIdProofType>("aadhaar_masked");
  const [vProofLast4, setVProofLast4] = useState("");
  const [vPurpose, setVPurpose] = useState("");
  const [vExpectedAt, setVExpectedAt] = useState("");

  const [decideVisitorTarget, setDecideVisitorTarget] = useState<VisitorRecord | null>(null);
  const [dvApprove, setDvApprove] = useState(true);
  const [dvNote, setDvNote] = useState("");

  const [checkInVisitorTarget, setCheckInVisitorTarget] = useState<VisitorRecord | null>(null);
  const [gateVisitorId, setGateVisitorId] = useState("");

  const selectedHostel = useMemo(
    () => hostels.find((h) => h.id === hostelId) ?? null,
    [hostels, hostelId],
  );
  const canIncident = hasHostelCap(selectedHostel, "incident");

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

  const loadData = useCallback(async () => {
    if (!hostelId) {
      setIncidents([]);
      setVisitors([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (tab === "incidents") {
        if (!canIncident) {
          setIncidents([]);
          setLoading(false);
          return;
        }
        const list = await hostelApi.listIncidents(hostelId, {
          status: incStatus || undefined,
          severity: incSeverity || undefined,
          limit: 100,
        });
        setIncidents(list);
      } else {
        const list = await hostelApi.listVisitors({
          hostel_id: hostelId,
          status: visStatus || undefined,
          limit: 100,
        });
        setVisitors(list);
      }
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, tab, canIncident, incStatus, incSeverity, visStatus]);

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

  const handleOpenIncidentDetail = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const full = await hostelApi.getIncident(id);
      setIncidentDetail(full);
      setUStatus(full.status);
      setUResolution(full.resolution ?? "");
      setUGuardianVis(full.guardian_visible);
      setUWelfareRef(full.welfare_ref ?? "");
      setUDiscId(full.discipline_record_id ?? "");
      setDetailOpen(true);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostelId) return;
    if (iWelfareRef.trim() && !isValidWelfareRef(iWelfareRef)) {
      setError("M22 Welfare Reference must match m22:incident:<uuid>.");
      return;
    }
    if (iDiscId.trim() && !isValidUuid(iDiscId)) {
      setError("Discipline Record ID must be a valid UUID.");
      return;
    }
    const stuIds = iStudentIds
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    for (const s of stuIds) {
      if (!isValidUuid(s)) {
        setError(`Invalid student UUID: ${s}`);
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.reportIncident(hostelId, {
        kind: iKind,
        severity: iSeverity,
        summary: iSummary.trim(),
        details: iDetails.trim() || undefined,
        guardian_visible: iGuardianVis,
        welfare_ref: iWelfareRef.trim() || undefined,
        discipline_record_id: iDiscId.trim() || undefined,
        students: stuIds.map((student_id) => ({ student_id, role: "involved" })),
        idempotency_key: generateIdempotencyKey("hst-inc"),
      });
      setReportOpen(false);
      setISummary("");
      setIDetails("");
      setIWelfareRef("");
      setIDiscId("");
      setIStudentIds("");
      setNotice("Restricted hostel incident reported.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incidentDetail) return;
    if (
      (uStatus === "resolved" || uStatus === "closed") &&
      uResolution.trim().length < 3
    ) {
      setError("A resolution note of at least 3 characters is required to resolve or close.");
      return;
    }
    if (uWelfareRef.trim() && !isValidWelfareRef(uWelfareRef)) {
      setError("M22 Welfare Reference must match m22:incident:<uuid>.");
      return;
    }
    if (uDiscId.trim() && !isValidUuid(uDiscId)) {
      setError("Discipline Record ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.updateIncident(incidentDetail.id, {
        status: uStatus,
        resolution: uResolution.trim() || undefined,
        guardian_visible: uGuardianVis,
        welfare_ref: uWelfareRef.trim() || undefined,
        discipline_record_id: uDiscId.trim() || undefined,
      });
      setDetailOpen(false);
      setNotice("Incident updated.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRequestVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostelId) return;
    if (!isValidUuid(vStudentId)) {
      setError("Boarder Student ID must be a valid UUID.");
      return;
    }
    if (!isValidIndianMobile(vPhone)) {
      setError("Phone must be a valid Indian mobile number (+91 followed by 10 digits starting with 6-9).");
      return;
    }
    if (!vExpectedAt) {
      setError("Expected visit date & time is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.requestVisitor({
        hostel_id: hostelId,
        student_id: vStudentId.trim(),
        visitor_name: vName.trim(),
        phone: vPhone.trim(),
        relationship: vRel.trim(),
        id_proof_type: vProofType,
        id_proof_last4: vProofLast4.trim() || undefined,
        purpose: vPurpose.trim(),
        expected_at: new Date(vExpectedAt).toISOString(),
        idempotency_key: generateIdempotencyKey("hst-vis"),
      });
      setVisitOpen(false);
      setVStudentId("");
      setVName("");
      setVPhone("+91");
      setVRel("");
      setVProofLast4("");
      setVPurpose("");
      setNotice("Visitor pass requested (phone masked in registers).");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDecideVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideVisitorTarget) return;
    if (!dvApprove && dvNote.trim().length < 3) {
      setError("A rejection reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.decideVisitor(decideVisitorTarget.id, {
        approve: dvApprove,
        note: dvNote.trim() || undefined,
      });
      setDecideVisitorTarget(null);
      setDvNote("");
      setNotice(dvApprove ? "Visitor pass approved." : "Visitor pass rejected.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVisitorIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInVisitorTarget) return;
    if (gateVisitorId.trim() && !isValidUuid(gateVisitorId)) {
      setError("M21 Gate Visitor ID must be a valid UUID or left blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.visitorIn(
        checkInVisitorTarget.id,
        gateVisitorId.trim() || undefined,
      );
      setCheckInVisitorTarget(null);
      setGateVisitorId("");
      setNotice("Visitor checked in.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVisitorOut = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.visitorOut(id);
      setNotice("Visitor checked out.");
      await loadData();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Safeguarding · Restricted Incidents · Visitor Gate"
        title="Incidents & Hostel Visitor Register"
        subtitle="Manage restricted hostel incidents with audited detail access and oversee pre-approved hostel visitors with masked phone numbers and M21 gate linkage."
        actions={
          <>
            {tab === "incidents" && canIncident ? (
              <button
                type="button"
                className="hst-btn hst-btn-gold"
                onClick={() => setReportOpen(true)}
              >
                + Report Incident
              </button>
            ) : null}
            {tab === "visitors" ? (
              <button
                type="button"
                className="hst-btn hst-btn-gold"
                onClick={() => setVisitOpen(true)}
              >
                + Request Visitor Pass
              </button>
            ) : null}
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => void loadData()}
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
          {tab === "incidents" ? (
            <>
              <select
                aria-label="Filter incident status"
                className="hst-select"
                style={{ width: "auto" }}
                value={incStatus}
                onChange={(e) => setIncStatus(e.target.value as "" | IncidentStatus)}
              >
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="under_review">Under Review</option>
                <option value="escalated">Escalated</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
              <select
                aria-label="Filter incident severity"
                className="hst-select"
                style={{ width: "auto" }}
                value={incSeverity}
                onChange={(e) => setIncSeverity(e.target.value as "" | IncidentSeverity)}
              >
                <option value="">All severities</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </>
          ) : (
            <select
              aria-label="Filter visitor status"
              className="hst-select"
              style={{ width: "auto" }}
              value={visStatus}
              onChange={(e) => setVisStatus(e.target.value as "" | VisitorStatus)}
            >
              <option value="">All statuses</option>
              <option value="requested">Requested</option>
              <option value="approved">Approved</option>
              <option value="checked_in">Checked In</option>
              <option value="checked_out">Checked Out</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Expired</option>
            </select>
          )}
        </div>
        <div className="hst-tabs" role="tablist" aria-label="Incidents and visitors">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "incidents"}
            className="hst-tab"
            onClick={() => setTab("incidents")}
          >
            Restricted Incidents
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "visitors"}
            className="hst-tab"
            onClick={() => setTab("visitors")}
          >
            Visitor Register
          </button>
        </div>
      </section>

      {tab === "incidents" ? (
        !canIncident ? (
          <FeedbackBanner
            tone="warn"
            message="Restricted access: hostel incident records are limited to administrators, wardens, assistant wardens, and matrons. Security and mess roles cannot view incidents."
          />
        ) : (
          <section className="hst-card">
            <div className="hst-card-head">
              <div>
                <h2 className="hst-card-title">
                  Hostel Incidents ({incidents.length})
                </h2>
                <p className="hst-card-sub">
                  Lists display summaries only. Clicking &quot;Open Audited Detail&quot; records an immutable incident.read audit event. Reporters of high/critical incidents cannot close them.
                </p>
              </div>
            </div>
            {loading ? (
              <LoadingBlock />
            ) : incidents.length === 0 ? (
              <EmptyState
                title="No incidents matching filter"
                detail="Report an incident if a discipline, safety, property, or conduct event occurs."
              />
            ) : (
              <div className="hst-table-wrap">
                <table className="hst-table">
                  <thead>
                    <tr>
                      <th>Occurred</th>
                      <th>Kind &amp; Severity</th>
                      <th>Summary</th>
                      <th>Status</th>
                      <th>Students</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incidents.map((inc) => (
                      <tr key={inc.id}>
                        <td className="hst-num">{formatDateTime(inc.occurred_at)}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            <StatusBadge value={inc.kind} tone="neutral" />
                            <StatusBadge value={inc.severity} />
                          </div>
                        </td>
                        <td>
                          <div>{inc.summary}</div>
                          {inc.guardian_visible ? (
                            <span className="hst-hint">Guardian-visible when resolved/closed</span>
                          ) : null}
                        </td>
                        <td>
                          <StatusBadge value={inc.status} />
                        </td>
                        <td className="hst-num">{inc.student_count}</td>
                        <td>
                          <button
                            type="button"
                            className="hst-btn hst-btn-ghost hst-btn-sm"
                            disabled={busy}
                            onClick={() => void handleOpenIncidentDetail(inc.id)}
                          >
                            Open Audited Detail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )
      ) : (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Hostel Visitor Register ({visitors.length})</h2>
              <p className="hst-card-sub">
                Phone numbers are always masked in lists. Guardian Match indicates the phone matches a verified M4 guardian on file.
              </p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock />
          ) : visitors.length === 0 ? (
            <EmptyState
              title="No visitor passes found"
              detail="Request a visitor pass for a checked-in boarder above."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    <th>Visitor</th>
                    <th>Boarder</th>
                    <th>ID Proof &amp; Phone</th>
                    <th>Expected / Movement</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visitors.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.visitor_name}</div>
                        <div className="hst-hint">
                          {v.relationship} · {v.purpose}
                        </div>
                        {v.guardian_match ? (
                          <div style={{ marginTop: 4 }}>
                            <StatusBadge value="approved" label="Guardian Match" />
                          </div>
                        ) : null}
                      </td>
                      <td>{v.student_name ?? v.student_id}</td>
                      <td className="hst-mono">
                        <div>{v.phone_masked ?? "Masked"}</div>
                        <div className="hst-hint">
                          {v.id_proof_type?.replace(/_/g, " ") ?? "ID"}{" "}
                          {v.id_proof_last4 ? `••••${v.id_proof_last4}` : ""}
                        </div>
                      </td>
                      <td className="hst-num hst-hint">
                        <div>Exp: {formatDateTime(v.expected_at)}</div>
                        <div>In: {formatDateTime(v.in_at)}</div>
                        <div>Out: {formatDateTime(v.out_at)}</div>
                      </td>
                      <td>
                        <StatusBadge value={v.status} />
                      </td>
                      <td>
                        <div className="hst-row-actions">
                          {v.status === "requested" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-primary hst-btn-sm"
                              onClick={() => {
                                setDecideVisitorTarget(v);
                                setDvApprove(true);
                                setDvNote("");
                              }}
                            >
                              Decide
                            </button>
                          ) : null}
                          {v.status === "approved" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-gold hst-btn-sm"
                              onClick={() => {
                                setCheckInVisitorTarget(v);
                                setGateVisitorId("");
                              }}
                            >
                              Check In
                            </button>
                          ) : null}
                          {v.status === "checked_in" ? (
                            <button
                              type="button"
                              className="hst-btn hst-btn-ok hst-btn-sm"
                              disabled={busy}
                              onClick={() => void handleVisitorOut(v.id)}
                            >
                              Check Out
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
      )}

      {/* Incident Audited Detail Drawer */}
      <Drawer
        open={detailOpen && Boolean(incidentDetail)}
        title={`Incident Detail · ${incidentDetail?.kind ?? ""}`}
        subtitle="This read has been logged to the immutable hostel audit trail."
        onClose={() => setDetailOpen(false)}
      >
        {incidentDetail ? (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <StatusBadge value={incidentDetail.severity} />
              <StatusBadge value={incidentDetail.status} />
              <span className="hst-hint">{formatDateTime(incidentDetail.occurred_at)}</span>
            </div>
            <div>
              <div className="hst-label">Summary</div>
              <div style={{ marginTop: 4 }}>{incidentDetail.summary}</div>
            </div>
            <div>
              <div className="hst-label">Restricted Details</div>
              <div
                style={{
                  marginTop: 4,
                  padding: 12,
                  borderRadius: 9,
                  background: "#f8fafc",
                  border: "1px solid var(--hst-border)",
                  whiteSpace: "pre-wrap",
                  fontSize: 13,
                }}
              >
                {incidentDetail.details ?? "No extended narrative recorded."}
              </div>
            </div>
            <div>
              <div className="hst-label">Involved Students ({incidentDetail.students.length})</div>
              {incidentDetail.students.length === 0 ? (
                <div className="hst-hint">No individual students linked.</div>
              ) : (
                <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
                  {incidentDetail.students.map((s) => (
                    <li key={s.student_id}>
                      {s.student_name} ({s.role})
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {incidentDetail.status !== "closed" ? (
              <form onSubmit={(e) => void handleUpdateIncident(e)} className="hst-form-grid">
                <div className="hst-field hst-form-full">
                  <label className="hst-label" htmlFor="inc-u-status">
                    Update Status
                  </label>
                  <select
                    id="inc-u-status"
                    className="hst-select"
                    value={uStatus}
                    onChange={(e) => setUStatus(e.target.value as IncidentStatus)}
                  >
                    <option value="open">Open</option>
                    <option value="under_review">Under Review</option>
                    <option value="escalated">Escalated</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed (final)</option>
                  </select>
                </div>
                <div className="hst-field hst-form-full">
                  <label className="hst-label" htmlFor="inc-u-res">
                    Resolution Note (required to resolve/close)
                  </label>
                  <textarea
                    id="inc-u-res"
                    className="hst-textarea"
                    maxLength={1000}
                    value={uResolution}
                    onChange={(e) => setUResolution(e.target.value)}
                  />
                </div>
                <div className="hst-field hst-form-full">
                  <label className="hst-label" htmlFor="inc-u-welf">
                    M22 Welfare Soft Reference (m22:incident:&lt;uuid&gt;, optional)
                  </label>
                  <input
                    id="inc-u-welf"
                    className="hst-input hst-mono"
                    value={uWelfareRef}
                    onChange={(e) => setUWelfareRef(e.target.value)}
                  />
                </div>
                <div className="hst-field hst-form-full">
                  <label className="hst-label" htmlFor="inc-u-disc">
                    Discipline Record UUID (optional)
                  </label>
                  <input
                    id="inc-u-disc"
                    className="hst-input hst-mono"
                    value={uDiscId}
                    onChange={(e) => setUDiscId(e.target.value)}
                  />
                </div>
                <div className="hst-field hst-form-full">
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={uGuardianVis}
                      onChange={(e) => setUGuardianVis(e.target.checked)}
                    />
                    Allow guardians of linked students to see summary once resolved/closed
                  </label>
                </div>
                <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                  <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
                    Save Incident Update
                  </button>
                </div>
              </form>
            ) : (
              <FeedbackBanner
                tone="info"
                message={`Incident closed on ${formatDateTime(incidentDetail.closed_at)}. Resolution: ${incidentDetail.resolution ?? "—"}`}
              />
            )}
          </>
        ) : null}
      </Drawer>

      {/* Report Incident Modal */}
      <Modal
        open={reportOpen}
        title="Report Restricted Hostel Incident"
        onClose={() => setReportOpen(false)}
      >
        <form onSubmit={(e) => void handleReportIncident(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="ri-kind">
              Kind *
            </label>
            <select
              id="ri-kind"
              className="hst-select"
              value={iKind}
              onChange={(e) => setIKind(e.target.value as IncidentKind)}
            >
              <option value="discipline">Discipline</option>
              <option value="safety">Safety</option>
              <option value="health">Health (non-clinical operational note)</option>
              <option value="property">Property</option>
              <option value="conduct">Conduct</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="ri-sev">
              Severity *
            </label>
            <select
              id="ri-sev"
              className="hst-select"
              value={iSeverity}
              onChange={(e) => setISeverity(e.target.value as IncidentSeverity)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High (maker-checker close)</option>
              <option value="critical">Critical (maker-checker close)</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="ri-sum">
              Summary (5–300 chars) *
            </label>
            <input
              id="ri-sum"
              className="hst-input"
              required
              minLength={5}
              maxLength={300}
              value={iSummary}
              onChange={(e) => setISummary(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="ri-det">
              Restricted Details (never shown in list views)
            </label>
            <textarea
              id="ri-det"
              className="hst-textarea"
              maxLength={3000}
              value={iDetails}
              onChange={(e) => setIDetails(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="ri-stu">
              Involved Student UUIDs (comma-separated, optional)
            </label>
            <input
              id="ri-stu"
              className="hst-input hst-mono"
              value={iStudentIds}
              onChange={(e) => setIStudentIds(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="ri-welf">
              M22 Welfare Ref (optional)
            </label>
            <input
              id="ri-welf"
              className="hst-input hst-mono"
              placeholder="m22:incident:<uuid>"
              value={iWelfareRef}
              onChange={(e) => setIWelfareRef(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="ri-disc">
              Discipline Record UUID (optional)
            </label>
            <input
              id="ri-disc"
              className="hst-input hst-mono"
              value={iDiscId}
              onChange={(e) => setIDiscId(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={iGuardianVis}
                onChange={(e) => setIGuardianVis(e.target.checked)}
              />
              Guardian-visible summary once resolved/closed
            </label>
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setReportOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Report Incident
            </button>
          </div>
        </form>
      </Modal>

      {/* Request Visitor Modal */}
      <Modal open={visitOpen} title="Request Hostel Visitor Pass" onClose={() => setVisitOpen(false)}>
        <form onSubmit={(e) => void handleRequestVisitor(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="vis-stu">
              Boarder Student UUID *
            </label>
            <input
              id="vis-stu"
              className="hst-input hst-mono"
              required
              value={vStudentId}
              onChange={(e) => setVStudentId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-name">
              Visitor Full Name *
            </label>
            <input
              id="vis-name"
              className="hst-input"
              required
              minLength={2}
              maxLength={120}
              value={vName}
              onChange={(e) => setVName(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-phone">
              Mobile (+91XXXXXXXXXX) *
            </label>
            <input
              id="vis-phone"
              className="hst-input hst-mono"
              required
              placeholder="+919876543210"
              value={vPhone}
              onChange={(e) => setVPhone(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-rel">
              Relationship *
            </label>
            <input
              id="vis-rel"
              className="hst-input"
              required
              placeholder="e.g. Mother, Uncle"
              value={vRel}
              onChange={(e) => setVRel(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-exp">
              Expected Visit Time *
            </label>
            <input
              id="vis-exp"
              type="datetime-local"
              className="hst-input"
              required
              value={vExpectedAt}
              onChange={(e) => setVExpectedAt(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-id-type">
              ID Proof Type *
            </label>
            <select
              id="vis-id-type"
              className="hst-select"
              value={vProofType}
              onChange={(e) => setVProofType(e.target.value as VisitorIdProofType)}
            >
              <option value="aadhaar_masked">Aadhaar (Masked)</option>
              <option value="driving_license">Driving License</option>
              <option value="pan">PAN</option>
              <option value="voter_id">Voter ID</option>
              <option value="passport">Passport</option>
              <option value="school_id">School ID</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="vis-id-last4">
              ID Last 4 Chars (optional)
            </label>
            <input
              id="vis-id-last4"
              className="hst-input hst-mono"
              maxLength={4}
              value={vProofLast4}
              onChange={(e) => setVProofLast4(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="vis-purp">
              Purpose (3–200 chars) *
            </label>
            <input
              id="vis-purp"
              className="hst-input"
              required
              minLength={3}
              maxLength={200}
              value={vPurpose}
              onChange={(e) => setVPurpose(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setVisitOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Submit Visitor Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Decide Visitor Modal */}
      <Modal
        open={Boolean(decideVisitorTarget)}
        title={`Decide Visitor Pass · ${decideVisitorTarget?.visitor_name ?? ""}`}
        onClose={() => setDecideVisitorTarget(null)}
      >
        <form onSubmit={(e) => void handleDecideVisitor(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dv-choice">
              Decision
            </label>
            <select
              id="dv-choice"
              className="hst-select"
              value={dvApprove ? "approve" : "reject"}
              onChange={(e) => setDvApprove(e.target.value === "approve")}
            >
              <option value="approve">Approve Visit</option>
              <option value="reject">Reject Visit</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="dv-note">
              Note {!dvApprove ? "* (required)" : "(optional)"}
            </label>
            <textarea
              id="dv-note"
              className="hst-textarea"
              required={!dvApprove}
              minLength={!dvApprove ? 3 : 0}
              maxLength={300}
              value={dvNote}
              onChange={(e) => setDvNote(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setDecideVisitorTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Confirm Decision
            </button>
          </div>
        </form>
      </Modal>

      {/* Visitor Check-In Modal */}
      <Modal
        open={Boolean(checkInVisitorTarget)}
        title={`Check In Visitor · ${checkInVisitorTarget?.visitor_name ?? ""}`}
        onClose={() => setCheckInVisitorTarget(null)}
      >
        <form onSubmit={(e) => void handleVisitorIn(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="gv-id">
              M21 Gate Visitor UUID (optional verified link)
            </label>
            <input
              id="gv-id"
              className="hst-input hst-mono"
              placeholder="Optional M21 gate visitor record UUID"
              value={gateVisitorId}
              onChange={(e) => setGateVisitorId(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setCheckInVisitorTarget(null)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-gold" disabled={busy}>
              Record Check-In
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}

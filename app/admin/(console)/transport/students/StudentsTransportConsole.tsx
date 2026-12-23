"use client";

import { useEffect, useState } from "react";
import type {
  TransportAssignmentRow,
  TransportOperationsSnapshot,
} from "@/lib/modules/transport-operations/types";
import {
  generateIdempotencyKey,
  transportApi,
  type TransportZoneRow,
} from "../_lib/api";
import { filterAssignments } from "../_lib/directory";
import { TrnBadge, TrnBanner, TrnCard, TrnEmpty } from "../_components/TransportUI";

export function StudentsTransportConsole() {
  const [tab, setTab] = useState<"allocations" | "applications" | "charges" | "nodues">("allocations");
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [zones, setZones] = useState<TransportZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Allocation filters
  const [search, setSearch] = useState("");
  const [routeFilter, setRouteFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "ended">("all");

  // Direct assignment form
  const [assignStudentId, setAssignStudentId] = useState("");
  const [assignRouteId, setAssignRouteId] = useState("");
  const [assignPickupStopId, setAssignPickupStopId] = useState("");
  const [assignDropStopId, setAssignDropStopId] = useState("");
  const [savingAssign, setSavingAssign] = useState(false);

  // Seat application form
  const [appStudentId, setAppStudentId] = useState("");
  const [appSessionId, setAppSessionId] = useState("");
  const [appRouteId, setAppRouteId] = useState("");
  const [appPickupStopId, setAppPickupStopId] = useState("");
  const [appDropStopId, setAppDropStopId] = useState("");
  const [appAccessibility, setAppAccessibility] = useState(false);
  const [savingApp, setSavingApp] = useState(false);

  // Application decision (allocate/cancel)
  const [targetAppId, setTargetAppId] = useState("");
  const [allowWaitlist, setAllowWaitlist] = useState(true);
  const [cancelReason, setCancelReason] = useState("");
  const [busyAppAction, setBusyAppAction] = useState(false);

  // Charge schedule form
  const [schedSessionId, setSchedSessionId] = useState("");
  const [schedZoneId, setSchedZoneId] = useState("");
  const [schedCycle, setSchedCycle] = useState<"monthly" | "quarterly" | "term" | "annual">("monthly");
  const [schedAmountRs, setSchedAmountRs] = useState("1500");
  const [schedFrom, setSchedFrom] = useState(new Date().toISOString().slice(0, 10));
  const [schedTo, setSchedTo] = useState("");
  const [savingSched, setSavingSched] = useState(false);
  const [publishScheduleId, setPublishScheduleId] = useState("");

  // No-dues maker-checker state
  const [ndStudentId, setNdStudentId] = useState("");
  const [ndSessionId, setNdSessionId] = useState("");
  const [ndStatus, setNdStatus] = useState<"cleared" | "pending_dues" | "waived" | "not_applicable">("cleared");
  const [ndOutstandingRs, setNdOutstandingRs] = useState("0");
  const [ndEvidenceRef, setNdEvidenceRef] = useState("");
  const [ndReason, setNdReason] = useState("");
  const [savingProposal, setSavingProposal] = useState(false);

  const [proposalId, setProposalId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [decidingProposal, setDecidingProposal] = useState(false);

  const [lookupStudentId, setLookupStudentId] = useState("");
  const [lookupSessionId, setLookupSessionId] = useState("");
  const [noDuesResult, setNoDuesResult] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([transportApi.getSnapshot(), transportApi.listZones()])
      .then(([snap, zoneRes]) => {
        if (!active) return;
        setSnapshot(snap);
        setZones(zoneRes.items ?? []);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load student transport data.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const routes = snapshot?.routes ?? [];
  const students = snapshot?.students ?? [];
  const assignments = snapshot?.assignments ?? [];
  const filteredAssignments = filterAssignments(assignments, search, routeFilter, statusFilter);

  const selectedAssignRoute = routes.find((r) => r.id === assignRouteId);
  const selectedAppRoute = routes.find((r) => r.id === appRouteId);

  async function handleCreateAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!assignStudentId || !assignRouteId || !assignPickupStopId || !assignDropStopId) {
      setError("Select student, route, pickup stop, and drop stop.");
      return;
    }
    setSavingAssign(true);
    setError(null);
    try {
      await transportApi.createAssignment({
        student_id: assignStudentId,
        route_id: assignRouteId,
        pickup_stop_id: assignPickupStopId,
        drop_stop_id: assignDropStopId,
        status: "active",
      });
      setNotice("Student assigned to route.");
      setAssignStudentId("");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to assign student.");
    } finally {
      setSavingAssign(false);
    }
  }

  async function handleUpdateAssignmentStatus(row: TransportAssignmentRow, status: "active" | "paused" | "ended") {
    setError(null);
    try {
      await transportApi.updateAssignment(row.id, { status });
      setNotice(`Updated ${row.student_name}'s assignment to ${status}.`);
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update assignment status.");
    }
  }

  async function handleApplySeat(e: React.FormEvent) {
    e.preventDefault();
    if (!appStudentId || !appSessionId.trim() || !appRouteId || !appPickupStopId || !appDropStopId) {
      setError("All seat application fields (including academic session UUID) are required.");
      return;
    }
    setSavingApp(true);
    setError(null);
    try {
      const res = await transportApi.applyForSeat({
        student_id: appStudentId,
        academic_session_id: appSessionId.trim(),
        requested_route_id: appRouteId,
        pickup_stop_id: appPickupStopId,
        drop_stop_id: appDropStopId,
        needs_accessibility: appAccessibility,
        idempotency_key: generateIdempotencyKey("seat-app"),
      });
      const id = typeof res?.id === "string" ? res.id : "";
      if (id) setTargetAppId(id);
      setNotice(id ? `Seat application submitted (ID: ${id}).` : "Seat application submitted.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit seat application.");
    } finally {
      setSavingApp(false);
    }
  }

  async function handleAllocateSeat() {
    if (!targetAppId.trim()) {
      setError("Enter an application UUID to allocate.");
      return;
    }
    setBusyAppAction(true);
    setError(null);
    try {
      const res = await transportApi.allocateSeat(targetAppId.trim(), allowWaitlist);
      const outcome = typeof res?.status === "string" ? res.status : "processed";
      setNotice(`Application ${targetAppId.trim().slice(0, 8)}… ${outcome}.`);
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to allocate seat.");
    } finally {
      setBusyAppAction(false);
    }
  }

  async function handleCancelApplication() {
    if (!targetAppId.trim()) {
      setError("Enter an application UUID to cancel.");
      return;
    }
    setBusyAppAction(true);
    setError(null);
    try {
      await transportApi.cancelApplication(targetAppId.trim(), cancelReason);
      setNotice(`Application ${targetAppId.trim().slice(0, 8)}… cancelled.`);
      setCancelReason("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to cancel application.");
    } finally {
      setBusyAppAction(false);
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!schedSessionId.trim() || !schedZoneId || !schedFrom) {
      setError("Academic session UUID, distance zone, and effective start date are required.");
      return;
    }
    setSavingSched(true);
    setError(null);
    try {
      const res = await transportApi.createChargeSchedule({
        academic_session_id: schedSessionId.trim(),
        zone_id: schedZoneId,
        billing_cycle: schedCycle,
        amount_paise: Math.round(Number(schedAmountRs || "0") * 100),
        effective_from: schedFrom,
        effective_to: schedTo.trim() || undefined,
      });
      const id = typeof res?.id === "string" ? res.id : "";
      if (id) setPublishScheduleId(id);
      setNotice(id ? `Draft charge schedule created (ID: ${id}).` : "Draft charge schedule created.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create charge schedule.");
    } finally {
      setSavingSched(false);
    }
  }

  async function handlePublishSchedule() {
    if (!publishScheduleId.trim()) {
      setError("Enter a draft schedule UUID to publish.");
      return;
    }
    setError(null);
    try {
      await transportApi.publishChargeSchedule(publishScheduleId.trim());
      setNotice(`Charge schedule ${publishScheduleId.trim().slice(0, 8)}… published.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to publish charge schedule.");
    }
  }

  async function handleProposeClearance(e: React.FormEvent) {
    e.preventDefault();
    if (!ndStudentId || !ndSessionId.trim()) {
      setError("Select a student and provide the academic session UUID.");
      return;
    }
    setSavingProposal(true);
    setError(null);
    try {
      const res = await transportApi.proposeClearance({
        student_id: ndStudentId,
        academic_session_id: ndSessionId.trim(),
        clearance_status: ndStatus,
        outstanding_paise: Math.round(Number(ndOutstandingRs || "0") * 100),
        evidence_ref: ndEvidenceRef.trim() || undefined,
        reason: ndReason.trim() || undefined,
        idempotency_key: generateIdempotencyKey("nodues"),
      });
      const id = typeof res?.id === "string" ? res.id : "";
      if (id) setProposalId(id);
      setNotice(
        id
          ? `Clearance proposal created (ID: ${id}). A different authorized staff member must approve or reject it.`
          : "Clearance proposal submitted for checker approval.",
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to propose no-dues clearance.");
    } finally {
      setSavingProposal(false);
    }
  }

  async function handleDecideProposal(approve: boolean) {
    if (!proposalId.trim()) {
      setError("Enter a proposal UUID to decide.");
      return;
    }
    setDecidingProposal(true);
    setError(null);
    try {
      await transportApi.decideClearance(proposalId.trim(), {
        approve,
        note: decisionNote.trim() || undefined,
      });
      setNotice(`Proposal ${proposalId.trim().slice(0, 8)}… ${approve ? "approved" : "rejected"}.`);
      setDecisionNote("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to decide proposal.");
    } finally {
      setDecidingProposal(false);
    }
  }

  async function handleCheckNoDues(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupStudentId) {
      setError("Select a student to check no-dues clearance.");
      return;
    }
    setError(null);
    try {
      const res = await transportApi.checkNoDues(lookupStudentId, lookupSessionId);
      setNoDuesResult(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to check no-dues status.");
    }
  }

  return (
    <div>
      <div className="trn-header">
        <div>
          <h1 className="trn-title">Students, Seat Applications &amp; No-Dues Clearance</h1>
          <p className="trn-subtitle">
            Manage route allocations, capacity-checked seat applications, transport charge schedules, and dual-control no-dues clearance.
          </p>
        </div>
      </div>

      {error ? (
        <TrnBanner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </TrnBanner>
      ) : null}
      {notice ? (
        <TrnBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </TrnBanner>
      ) : null}

      <div className="trn-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "allocations"}
          className="trn-tab"
          onClick={() => setTab("allocations")}
        >
          Student Allocations ({assignments.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "applications"}
          className="trn-tab"
          onClick={() => setTab("applications")}
        >
          Seat Applications
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "charges"}
          className="trn-tab"
          onClick={() => setTab("charges")}
        >
          Charge Schedules
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "nodues"}
          className="trn-tab"
          onClick={() => setTab("nodues")}
        >
          No-Dues Clearance
        </button>
      </div>

      {tab === "allocations" ? (
        <div style={{ display: "grid", gap: "1.25rem" }}>
          <TrnCard title="Assign Student to Route" subtitle="Direct staff route & stop allocation">
            <form onSubmit={handleCreateAssignment} className="trn-form-grid trn-form-grid-2">
              <label className="trn-field">
                <span className="trn-label">Student *</span>
                <select
                  className="trn-select"
                  value={assignStudentId}
                  onChange={(e) => setAssignStudentId(e.target.value)}
                  required
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} {s.class_label ? `(${s.class_label})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trn-field">
                <span className="trn-label">Route *</span>
                <select
                  className="trn-select"
                  value={assignRouteId}
                  onChange={(e) => {
                    setAssignRouteId(e.target.value);
                    setAssignPickupStopId("");
                    setAssignDropStopId("");
                  }}
                  required
                >
                  <option value="">Select route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.route_code} — {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trn-field">
                <span className="trn-label">Pickup Stop *</span>
                <select
                  className="trn-select"
                  value={assignPickupStopId}
                  onChange={(e) => setAssignPickupStopId(e.target.value)}
                  required
                >
                  <option value="">Select pickup stop</option>
                  {(selectedAssignRoute?.stops ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      #{st.stop_order} {st.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trn-field">
                <span className="trn-label">Drop Stop *</span>
                <select
                  className="trn-select"
                  value={assignDropStopId}
                  onChange={(e) => setAssignDropStopId(e.target.value)}
                  required
                >
                  <option value="">Select drop stop</option>
                  {(selectedAssignRoute?.stops ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      #{st.stop_order} {st.name}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingAssign}>
                  {savingAssign ? "Assigning…" : "Assign Student"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard title="Route-Wise Student Directory" subtitle="Filter active, paused, or ended student transport assignments">
            <div className="trn-toolbar">
              <input
                type="search"
                className="trn-input"
                style={{ maxWidth: "18rem" }}
                placeholder="Search student, class, stop…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="trn-select"
                style={{ maxWidth: "14rem" }}
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                aria-label="Filter by route"
              >
                <option value="all">All routes</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.route_code} — {r.name}
                  </option>
                ))}
              </select>
              <select
                className="trn-select"
                style={{ maxWidth: "11rem" }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "paused" | "ended")}
                aria-label="Filter by assignment status"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="ended">Ended</option>
              </select>
            </div>

            {loading ? (
              <TrnEmpty title="Loading student allocations…" />
            ) : filteredAssignments.length === 0 ? (
              <TrnEmpty title="No matching assignments" />
            ) : (
              <div className="trn-table-wrap">
                <table className="trn-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Route</th>
                      <th>Pickup → Drop</th>
                      <th>Effective</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAssignments.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.student_name}</div>
                          <div className="trn-help">{a.class_name ?? "—"}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.route_code}</div>
                          <div className="trn-help">{a.route_name}</div>
                        </td>
                        <td>
                          {a.pickup_stop_name} → {a.drop_stop_name}
                        </td>
                        <td>{a.effective_from}</td>
                        <td>
                          <TrnBadge
                            tone={
                              a.status === "active"
                                ? "success"
                                : a.status === "paused"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {a.status}
                          </TrnBadge>
                        </td>
                        <td>
                          <div className="trn-actions">
                            {a.status !== "active" ? (
                              <button
                                type="button"
                                className="trn-btn trn-btn-secondary trn-btn-sm"
                                onClick={() => handleUpdateAssignmentStatus(a, "active")}
                              >
                                Activate
                              </button>
                            ) : null}
                            {a.status === "active" ? (
                              <button
                                type="button"
                                className="trn-btn trn-btn-secondary trn-btn-sm"
                                onClick={() => handleUpdateAssignmentStatus(a, "paused")}
                              >
                                Pause
                              </button>
                            ) : null}
                            {a.status !== "ended" ? (
                              <button
                                type="button"
                                className="trn-btn trn-btn-danger trn-btn-sm"
                                onClick={() => handleUpdateAssignmentStatus(a, "ended")}
                              >
                                End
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
          </TrnCard>
        </div>
      ) : null}

      {tab === "applications" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Submit Seat Application"
            subtitle="Capacity-checked, compliance-gated seat application with accessibility flag"
          >
            <form onSubmit={handleApplySeat} className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Student *</span>
                <select
                  className="trn-select"
                  value={appStudentId}
                  onChange={(e) => setAppStudentId(e.target.value)}
                  required
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trn-field">
                <span className="trn-label">Academic Session UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={appSessionId}
                  onChange={(e) => setAppSessionId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  required
                />
              </label>
              <label className="trn-field">
                <span className="trn-label">Requested Route *</span>
                <select
                  className="trn-select"
                  value={appRouteId}
                  onChange={(e) => {
                    setAppRouteId(e.target.value);
                    setAppPickupStopId("");
                    setAppDropStopId("");
                  }}
                  required
                >
                  <option value="">Select route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.route_code} — {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Pickup Stop *</span>
                  <select
                    className="trn-select"
                    value={appPickupStopId}
                    onChange={(e) => setAppPickupStopId(e.target.value)}
                    required
                  >
                    <option value="">Select stop</option>
                    {(selectedAppRoute?.stops ?? []).map((st) => (
                      <option key={st.id} value={st.id}>
                        #{st.stop_order} {st.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Drop Stop *</span>
                  <select
                    className="trn-select"
                    value={appDropStopId}
                    onChange={(e) => setAppDropStopId(e.target.value)}
                    required
                  >
                    <option value="">Select stop</option>
                    {(selectedAppRoute?.stops ?? []).map((st) => (
                      <option key={st.id} value={st.id}>
                        #{st.stop_order} {st.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.875rem" }}>
                <input
                  type="checkbox"
                  checked={appAccessibility}
                  onChange={(e) => setAppAccessibility(e.target.checked)}
                />
                Requires wheelchair-accessible vehicle
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingApp}>
                  {savingApp ? "Submitting…" : "Submit Application"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard
            title="Allocate / Waitlist / Cancel Application"
            subtitle="Enforces vehicle seating capacity, compliance expiry, and accessibility checks atomically"
          >
            <div className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Application UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={targetAppId}
                  onChange={(e) => setTargetAppId(e.target.value)}
                  placeholder="Paste application UUID"
                />
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.875rem" }}>
                <input
                  type="checkbox"
                  checked={allowWaitlist}
                  onChange={(e) => setAllowWaitlist(e.target.checked)}
                />
                Place on waitlist automatically if route is full
              </label>
              <label className="trn-field">
                <span className="trn-label">Cancellation Reason (optional)</span>
                <input
                  className="trn-input"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Parent requested withdrawal"
                />
              </label>
              <div className="trn-actions">
                <button
                  type="button"
                  className="trn-btn trn-btn-primary"
                  disabled={busyAppAction}
                  onClick={handleAllocateSeat}
                >
                  Allocate / Waitlist
                </button>
                <button
                  type="button"
                  className="trn-btn trn-btn-danger"
                  disabled={busyAppAction}
                  onClick={handleCancelApplication}
                >
                  Cancel Application
                </button>
              </div>
            </div>
          </TrnCard>
        </div>
      ) : null}

      {tab === "charges" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Create Transport Charge Schedule"
            subtitle="Draft schedules per session and distance zone (consumed by Module 11 Fees once published)"
          >
            <form onSubmit={handleCreateSchedule} className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Academic Session UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={schedSessionId}
                  onChange={(e) => setSchedSessionId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  required
                />
              </label>
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Distance Zone *</span>
                  <select
                    className="trn-select"
                    value={schedZoneId}
                    onChange={(e) => setSchedZoneId(e.target.value)}
                    required
                  >
                    <option value="">Select zone</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.code} — {z.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Billing Cycle</span>
                  <select
                    className="trn-select"
                    value={schedCycle}
                    onChange={(e) =>
                      setSchedCycle(e.target.value as "monthly" | "quarterly" | "term" | "annual")
                    }
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="term">Term</option>
                    <option value="annual">Annual</option>
                  </select>
                </label>
              </div>
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Amount (INR) *</span>
                  <input
                    type="number"
                    min="0"
                    className="trn-input"
                    value={schedAmountRs}
                    onChange={(e) => setSchedAmountRs(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Effective From *</span>
                  <input
                    type="date"
                    className="trn-input"
                    value={schedFrom}
                    onChange={(e) => setSchedFrom(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Effective To</span>
                  <input
                    type="date"
                    className="trn-input"
                    value={schedTo}
                    onChange={(e) => setSchedTo(e.target.value)}
                  />
                </label>
              </div>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingSched}>
                  {savingSched ? "Creating…" : "Create Draft Schedule"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard
            title="Publish Charge Schedule"
            subtitle="Only draft schedules can be published; prevents overlapping dates within a session"
          >
            <div className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Draft Schedule UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={publishScheduleId}
                  onChange={(e) => setPublishScheduleId(e.target.value)}
                  placeholder="Paste schedule UUID"
                />
              </label>
              <div>
                <button type="button" className="trn-btn trn-btn-primary" onClick={handlePublishSchedule}>
                  Publish Schedule
                </button>
              </div>
            </div>
          </TrnCard>
        </div>
      ) : null}

      {tab === "nodues" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Maker Step: Propose No-Dues Clearance"
            subtitle="Proposals require a different authorized staff member (checker) to approve before taking effect."
          >
            <form onSubmit={handleProposeClearance} className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Student *</span>
                <select
                  className="trn-select"
                  value={ndStudentId}
                  onChange={(e) => setNdStudentId(e.target.value)}
                  required
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trn-field">
                <span className="trn-label">Academic Session UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={ndSessionId}
                  onChange={(e) => setNdSessionId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  required
                />
              </label>
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Clearance Status</span>
                  <select
                    className="trn-select"
                    value={ndStatus}
                    onChange={(e) =>
                      setNdStatus(
                        e.target.value as "cleared" | "pending_dues" | "waived" | "not_applicable",
                      )
                    }
                  >
                    <option value="cleared">Cleared</option>
                    <option value="pending_dues">Pending Dues</option>
                    <option value="waived">Waived</option>
                    <option value="not_applicable">Not Applicable</option>
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Outstanding (INR)</span>
                  <input
                    type="number"
                    min="0"
                    className="trn-input"
                    value={ndOutstandingRs}
                    onChange={(e) => setNdOutstandingRs(e.target.value)}
                  />
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Finance Evidence Reference</span>
                <input
                  className="trn-input"
                  value={ndEvidenceRef}
                  onChange={(e) => setNdEvidenceRef(e.target.value)}
                  placeholder="RCPT-2026-00412 (required for cleared)"
                />
              </label>
              <label className="trn-field">
                <span className="trn-label">Reason / Notes</span>
                <input
                  className="trn-input"
                  value={ndReason}
                  onChange={(e) => setNdReason(e.target.value)}
                  placeholder="Verified against transport ledger"
                />
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingProposal}>
                  {savingProposal ? "Submitting…" : "Propose Clearance"}
                </button>
              </div>
            </form>
          </TrnCard>

          <div style={{ display: "grid", gap: "1.25rem" }}>
            <TrnCard
              title="Checker Step: Decide Clearance Proposal"
              subtitle="Must be executed by a different authorized staff member than the proposer"
            >
              <div className="trn-form-grid">
                <label className="trn-field">
                  <span className="trn-label">Proposal UUID *</span>
                  <input
                    className="trn-input trn-mono"
                    value={proposalId}
                    onChange={(e) => setProposalId(e.target.value)}
                    placeholder="Paste proposal UUID"
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Decision Note</span>
                  <input
                    className="trn-input"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Evidence verified in finance records"
                  />
                </label>
                <div className="trn-actions">
                  <button
                    type="button"
                    className="trn-btn trn-btn-primary"
                    disabled={decidingProposal}
                    onClick={() => handleDecideProposal(true)}
                  >
                    Approve Proposal
                  </button>
                  <button
                    type="button"
                    className="trn-btn trn-btn-danger"
                    disabled={decidingProposal}
                    onClick={() => handleDecideProposal(false)}
                  >
                    Reject Proposal
                  </button>
                </div>
              </div>
            </TrnCard>

            <TrnCard title="Check Student No-Dues Status" subtitle="Read current verified transport clearance">
              <form onSubmit={handleCheckNoDues} className="trn-form-grid">
                <label className="trn-field">
                  <span className="trn-label">Student *</span>
                  <select
                    className="trn-select"
                    value={lookupStudentId}
                    onChange={(e) => setLookupStudentId(e.target.value)}
                    required
                  >
                    <option value="">Select student</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Academic Session UUID (optional)</span>
                  <input
                    className="trn-input trn-mono"
                    value={lookupSessionId}
                    onChange={(e) => setLookupSessionId(e.target.value)}
                    placeholder="Optional session filter"
                  />
                </label>
                <div>
                  <button type="submit" className="trn-btn trn-btn-secondary">
                    Check Clearance
                  </button>
                </div>
              </form>
              {noDuesResult ? (
                <pre
                  className="trn-mono"
                  style={{
                    marginTop: "0.75rem",
                    padding: "0.75rem",
                    borderRadius: "0.5rem",
                    background: "var(--trn-surface-alt)",
                    fontSize: "0.75rem",
                    overflowX: "auto",
                  }}
                >
                  {JSON.stringify(noDuesResult, null, 2)}
                </pre>
              ) : null}
            </TrnCard>
          </div>
        </div>
      ) : null}
    </div>
  );
}

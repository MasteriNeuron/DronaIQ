"use client";

import { useEffect, useState } from "react";
import type { TransportOperationsSnapshot } from "@/lib/modules/transport-operations/types";
import {
  generateIdempotencyKey,
  transportApi,
  type ChildTrackingResult,
  type GpsProviderStatus,
} from "../_lib/api";
import { formatDateTime } from "../_lib/directory";
import {
  TrnBadge,
  TrnBanner,
  TrnCard,
  TrnEmpty,
  TrnGpsStatusBadge,
} from "../_components/TransportUI";

export function OperationsConsole() {
  const [tab, setTab] = useState<"trips" | "incidents" | "notices" | "gps">("trips");
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Start trip form
  const [startRouteId, setStartRouteId] = useState("");
  const [startDirection, setStartDirection] = useState<"pickup" | "drop">("pickup");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [startingTrip, setStartingTrip] = useState(false);

  // Active trip control state
  const [selectedTripId, setSelectedTripId] = useState("");
  const [stopReachedId, setStopReachedId] = useState("");
  const [delayMinutes, setDelayMinutes] = useState("");
  const [freshnessNote, setFreshnessNote] = useState("");
  const [boardingStudentId, setBoardingStudentId] = useState("");
  const [boardingStopId, setBoardingStopId] = useState("");
  const [boardingType, setBoardingType] = useState<"boarded" | "alighted" | "absent">("boarded");
  const [busyTripAction, setBusyTripAction] = useState(false);

  // Incident form
  const [incType, setIncType] = useState<
    "emergency" | "missed_pickup" | "breakdown" | "accident" | "delay" | "speeding" | "safety_complaint" | "other"
  >("delay");
  const [incSeverity, setIncSeverity] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [incRouteId, setIncRouteId] = useState("");
  const [incVehicleId, setIncVehicleId] = useState("");
  const [incStudentId, setIncStudentId] = useState("");
  const [incSummary, setIncSummary] = useState("");
  const [savingInc, setSavingInc] = useState(false);

  const [manageIncidentId, setManageIncidentId] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [busyIncAction, setBusyIncAction] = useState(false);

  // Notice form
  const [noticeRouteId, setNoticeRouteId] = useState("");
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeBody, setNoticeBody] = useState("");
  const [noticeSeverity, setNoticeSeverity] = useState<"info" | "delay" | "urgent">("info");
  const [noticeHours, setNoticeHours] = useState("6");
  const [savingNotice, setSavingNotice] = useState(false);

  // Authorized child tracking lookup
  const [trackStudentId, setTrackStudentId] = useState("");
  const [trackingResult, setTrackingResult] = useState<ChildTrackingResult | null>(null);
  const [loadingTrack, setLoadingTrack] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([transportApi.getSnapshot(), transportApi.getGpsStatus()])
      .then(([snap, gps]) => {
        if (!active) return;
        setSnapshot(snap);
        setGpsStatus(gps);
        const firstActive = snap.trips.find((t) => t.status === "in_progress");
        if (firstActive) setSelectedTripId((cur) => cur || firstActive.id);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load live operations.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const routes = snapshot?.routes ?? [];
  const trips = snapshot?.trips ?? [];
  const students = snapshot?.students ?? [];
  const vehicles = snapshot?.vehicles ?? [];
  const notices = snapshot?.notices ?? [];

  const activeTrip = trips.find((t) => t.id === selectedTripId) ?? null;
  const activeTripRoute = activeTrip ? routes.find((r) => r.id === activeTrip.route_id) ?? null : null;
  const activeTripStops = activeTripRoute?.stops ?? [];
  const activeTripStudents = activeTrip
    ? (snapshot?.assignments ?? []).filter((a) => a.route_id === activeTrip.route_id && a.status === "active")
    : [];

  async function handleStartTrip(e: React.FormEvent) {
    e.preventDefault();
    if (!startRouteId) {
      setError("Select a route to start a trip.");
      return;
    }
    setStartingTrip(true);
    setError(null);
    try {
      const created = await transportApi.startTrip({
        route_id: startRouteId,
        direction: startDirection,
        trip_date: startDate || undefined,
      });
      if (created?.id) setSelectedTripId(created.id);
      setNotice("Trip started.");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start trip.");
    } finally {
      setStartingTrip(false);
    }
  }

  async function handleStopReached(sendParentAlerts: boolean) {
    if (!activeTrip || !stopReachedId) {
      setError("Select an active trip and a stop.");
      return;
    }
    setBusyTripAction(true);
    setError(null);
    try {
      const payload = {
        stop_id: stopReachedId,
        delay_minutes: delayMinutes.trim() ? Number(delayMinutes) : null,
        freshness_note: freshnessNote.trim() || null,
      };
      if (sendParentAlerts) {
        await transportApi.recordStopReached(activeTrip.id, payload);
        setNotice("Stop reached recorded and guardian arrival alerts dispatched safely.");
      } else {
        await transportApi.progressTrip(activeTrip.id, payload);
        setNotice("Trip progress updated.");
      }
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update trip progress.");
    } finally {
      setBusyTripAction(false);
    }
  }

  async function handleCompleteTrip(tripId: string) {
    setBusyTripAction(true);
    setError(null);
    try {
      await transportApi.completeTrip(tripId);
      setNotice("Trip marked completed.");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to complete trip.");
    } finally {
      setBusyTripAction(false);
    }
  }

  async function handleRecordBoarding(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrip || !boardingStudentId || !boardingStopId) {
      setError("Select an active trip, student, and stop.");
      return;
    }
    setBusyTripAction(true);
    setError(null);
    try {
      await transportApi.recordBoarding(activeTrip.id, {
        student_id: boardingStudentId,
        stop_id: boardingStopId,
        event_type: boardingType,
      });
      setNotice(`Recorded student ${boardingType} event.`);
      setBoardingStudentId("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record boarding event.");
    } finally {
      setBusyTripAction(false);
    }
  }

  async function handleReportIncident(e: React.FormEvent) {
    e.preventDefault();
    if (incSummary.trim().length < 3) {
      setError("Provide an incident summary (at least 3 characters).");
      return;
    }
    setSavingInc(true);
    setError(null);
    try {
      const res = await transportApi.reportIncident({
        incident_type: incType,
        severity: incSeverity,
        summary: incSummary.trim(),
        route_id: incRouteId || undefined,
        trip_id: activeTrip?.id || undefined,
        vehicle_id: incVehicleId || undefined,
        student_id: incStudentId || undefined,
        idempotency_key: generateIdempotencyKey("incident"),
      });
      const id = typeof res?.id === "string" ? res.id : "";
      if (id) setManageIncidentId(id);
      setNotice(id ? `Incident reported (ID: ${id}).` : "Incident reported.");
      setIncSummary("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to report incident.");
    } finally {
      setSavingInc(false);
    }
  }

  async function handleAcknowledgeIncident() {
    if (!manageIncidentId.trim()) {
      setError("Enter an incident UUID to acknowledge.");
      return;
    }
    setBusyIncAction(true);
    setError(null);
    try {
      await transportApi.acknowledgeIncident(manageIncidentId.trim());
      setNotice(`Incident ${manageIncidentId.trim().slice(0, 8)}… acknowledged.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to acknowledge incident.");
    } finally {
      setBusyIncAction(false);
    }
  }

  async function handleResolveIncident() {
    if (!manageIncidentId.trim() || resolutionNote.trim().length < 3) {
      setError("Provide the incident UUID and a resolution note (min 3 characters).");
      return;
    }
    setBusyIncAction(true);
    setError(null);
    try {
      await transportApi.resolveIncident(manageIncidentId.trim(), resolutionNote.trim());
      setNotice(`Incident ${manageIncidentId.trim().slice(0, 8)}… resolved.`);
      setResolutionNote("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to resolve incident.");
    } finally {
      setBusyIncAction(false);
    }
  }

  async function handleCreateNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) {
      setError("Notice title and message body are required.");
      return;
    }
    setSavingNotice(true);
    setError(null);
    try {
      const hours = Math.max(1, Number(noticeHours) || 6);
      const expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString();
      await transportApi.createNotice({
        route_id: noticeRouteId || null,
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        severity: noticeSeverity,
        expires_at: expiresAt,
      });
      setNotice("Transport notice published.");
      setNoticeTitle("");
      setNoticeBody("");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to publish notice.");
    } finally {
      setSavingNotice(false);
    }
  }

  async function handleCheckChildTracking(e: React.FormEvent) {
    e.preventDefault();
    if (!trackStudentId) {
      setError("Select a student to inspect authorized tracking status.");
      return;
    }
    setLoadingTrack(true);
    setError(null);
    try {
      const res = await transportApi.getChildTracking(trackStudentId);
      setTrackingResult(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load child tracking.");
    } finally {
      setLoadingTrack(false);
    }
  }

  return (
    <div>
      <div className="trn-header">
        <div>
          <h1 className="trn-title">Live Operations, Incidents &amp; GPS Status</h1>
          <p className="trn-subtitle">
            Run pickup/drop trips, mark stop arrivals and student boarding, manage incidents, publish notices, and verify fail-safe GPS status.
          </p>
        </div>
        <div className="trn-actions">
          <TrnGpsStatusBadge status={gpsStatus} />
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
          aria-selected={tab === "trips"}
          className="trn-tab"
          onClick={() => setTab("trips")}
        >
          Trips &amp; Boarding ({trips.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "incidents"}
          className="trn-tab"
          onClick={() => setTab("incidents")}
        >
          Incidents &amp; Emergencies
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "notices"}
          className="trn-tab"
          onClick={() => setTab("notices")}
        >
          Transport Notices ({notices.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "gps"}
          className="trn-tab"
          onClick={() => setTab("gps")}
        >
          GPS &amp; Child Tracking
        </button>
      </div>

      {tab === "trips" ? (
        <div style={{ display: "grid", gap: "1.25rem" }}>
          <div className="trn-grid-2">
            <TrnCard title="Start New Trip" subtitle="Launch a pickup or drop run for an active route">
              <form onSubmit={handleStartTrip} className="trn-form-grid">
                <label className="trn-field">
                  <span className="trn-label">Route *</span>
                  <select
                    className="trn-select"
                    value={startRouteId}
                    onChange={(e) => setStartRouteId(e.target.value)}
                    required
                  >
                    <option value="">Select route</option>
                    {routes
                      .filter((r) => r.status === "active")
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.route_code} — {r.name}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="trn-form-grid trn-form-grid-2">
                  <label className="trn-field">
                    <span className="trn-label">Direction</span>
                    <select
                      className="trn-select"
                      value={startDirection}
                      onChange={(e) => setStartDirection(e.target.value as "pickup" | "drop")}
                    >
                      <option value="pickup">Pickup (Morning)</option>
                      <option value="drop">Drop (Afternoon)</option>
                    </select>
                  </label>
                  <label className="trn-field">
                    <span className="trn-label">Trip Date</span>
                    <input
                      type="date"
                      className="trn-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </label>
                </div>
                <div>
                  <button type="submit" className="trn-btn trn-btn-primary" disabled={startingTrip}>
                    {startingTrip ? "Starting…" : "Start Trip"}
                  </button>
                </div>
              </form>
            </TrnCard>

            <TrnCard
              title="Active Trip Controls"
              subtitle="Mark stop reached (dispatches deduplicated parent alerts) or complete the trip"
            >
              <div className="trn-form-grid">
                <label className="trn-field">
                  <span className="trn-label">Select Trip</span>
                  <select
                    className="trn-select"
                    value={selectedTripId}
                    onChange={(e) => {
                      setSelectedTripId(e.target.value);
                      setStopReachedId("");
                      setBoardingStopId("");
                    }}
                  >
                    <option value="">Select a trip</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.route_code} · {t.direction} · {t.trip_date} ({t.status})
                      </option>
                    ))}
                  </select>
                </label>

                {activeTrip ? (
                  <>
                    <div className="trn-form-grid trn-form-grid-2">
                      <label className="trn-field">
                        <span className="trn-label">Stop Reached</span>
                        <select
                          className="trn-select"
                          value={stopReachedId}
                          onChange={(e) => setStopReachedId(e.target.value)}
                        >
                          <option value="">Select stop</option>
                          {activeTripStops.map((st) => (
                            <option key={st.id} value={st.id}>
                              #{st.stop_order} {st.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="trn-field">
                        <span className="trn-label">Delay (minutes)</span>
                        <input
                          type="number"
                          min="0"
                          className="trn-input"
                          value={delayMinutes}
                          onChange={(e) => setDelayMinutes(e.target.value)}
                          placeholder="0"
                        />
                      </label>
                    </div>
                    <label className="trn-field">
                      <span className="trn-label">Freshness Note (optional)</span>
                      <input
                        className="trn-input"
                        value={freshnessNote}
                        onChange={(e) => setFreshnessNote(e.target.value)}
                        placeholder="Traffic near main crossing"
                      />
                    </label>
                    <div className="trn-actions">
                      <button
                        type="button"
                        className="trn-btn trn-btn-primary trn-btn-sm"
                        disabled={busyTripAction || activeTrip.status !== "in_progress"}
                        onClick={() => handleStopReached(true)}
                      >
                        Stop Reached + Alert Parents
                      </button>
                      <button
                        type="button"
                        className="trn-btn trn-btn-secondary trn-btn-sm"
                        disabled={busyTripAction || activeTrip.status !== "in_progress"}
                        onClick={() => handleStopReached(false)}
                      >
                        Update Progress Only
                      </button>
                      <button
                        type="button"
                        className="trn-btn trn-btn-danger trn-btn-sm"
                        disabled={busyTripAction || activeTrip.status !== "in_progress"}
                        onClick={() => handleCompleteTrip(activeTrip.id)}
                      >
                        Complete Trip
                      </button>
                    </div>
                  </>
                ) : (
                  <TrnEmpty title="Select an active trip to manage stop progress" />
                )}
              </div>
            </TrnCard>
          </div>

          <TrnCard
            title="Student Boarding & Alighting"
            subtitle="Record boarded, alighted, or absent events for students on the selected trip"
          >
            {activeTrip ? (
              <form onSubmit={handleRecordBoarding} className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Student *</span>
                  <select
                    className="trn-select"
                    value={boardingStudentId}
                    onChange={(e) => setBoardingStudentId(e.target.value)}
                    required
                  >
                    <option value="">Select assigned student</option>
                    {activeTripStudents.map((a) => (
                      <option key={a.student_id} value={a.student_id}>
                        {a.student_name} ({a.pickup_stop_name})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Stop *</span>
                  <select
                    className="trn-select"
                    value={boardingStopId}
                    onChange={(e) => setBoardingStopId(e.target.value)}
                    required
                  >
                    <option value="">Select stop</option>
                    {activeTripStops.map((st) => (
                      <option key={st.id} value={st.id}>
                        #{st.stop_order} {st.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Event Type *</span>
                  <select
                    className="trn-select"
                    value={boardingType}
                    onChange={(e) => setBoardingType(e.target.value as "boarded" | "alighted" | "absent")}
                  >
                    <option value="boarded">Boarded</option>
                    <option value="alighted">Alighted (Dropped off)</option>
                    <option value="absent">Absent</option>
                  </select>
                </label>
                <div>
                  <button
                    type="submit"
                    className="trn-btn trn-btn-primary"
                    disabled={busyTripAction || activeTrip.status !== "in_progress"}
                  >
                    Record Boarding Event
                  </button>
                </div>
              </form>
            ) : (
              <TrnEmpty title="Select a trip above to mark student boarding" />
            )}
          </TrnCard>

          <TrnCard title="Trip Log" subtitle="Recent pickup and drop runs">
            {loading ? (
              <TrnEmpty title="Loading trips…" />
            ) : trips.length === 0 ? (
              <TrnEmpty title="No trips recorded" />
            ) : (
              <div className="trn-table-wrap">
                <table className="trn-table">
                  <thead>
                    <tr>
                      <th>Route</th>
                      <th>Date / Direction</th>
                      <th>Status</th>
                      <th>Delay / Note</th>
                      <th>Started</th>
                      <th>Completed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trips.map((t) => (
                      <tr key={t.id}>
                        <td style={{ fontWeight: 600 }}>{t.route_code}</td>
                        <td>
                          {t.trip_date} · <span style={{ textTransform: "capitalize" }}>{t.direction}</span>
                        </td>
                        <td>
                          <TrnBadge
                            tone={
                              t.status === "in_progress"
                                ? "info"
                                : t.status === "completed"
                                  ? "success"
                                  : "neutral"
                            }
                          >
                            {t.status.replace("_", " ")}
                          </TrnBadge>
                        </td>
                        <td>
                          <div>{t.delay_minutes ? `${t.delay_minutes} min` : "On time"}</div>
                          {t.freshness_note ? <div className="trn-help">{t.freshness_note}</div> : null}
                        </td>
                        <td>{formatDateTime(t.started_at)}</td>
                        <td>{formatDateTime(t.completed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TrnCard>
        </div>
      ) : null}

      {tab === "incidents" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Report Transport Incident / Emergency"
            subtitle="Idempotent safety, breakdown, delay, or missed-pickup reporting"
          >
            <form onSubmit={handleReportIncident} className="trn-form-grid">
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Incident Type</span>
                  <select
                    className="trn-select"
                    value={incType}
                    onChange={(e) =>
                      setIncType(
                        e.target.value as
                          | "emergency"
                          | "missed_pickup"
                          | "breakdown"
                          | "accident"
                          | "delay"
                          | "speeding"
                          | "safety_complaint"
                          | "other",
                      )
                    }
                  >
                    <option value="delay">Delay</option>
                    <option value="breakdown">Breakdown</option>
                    <option value="missed_pickup">Missed Pickup</option>
                    <option value="safety_complaint">Safety Complaint</option>
                    <option value="speeding">Speeding</option>
                    <option value="accident">Accident</option>
                    <option value="emergency">Emergency</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Severity</span>
                  <select
                    className="trn-select"
                    value={incSeverity}
                    onChange={(e) => setIncSeverity(e.target.value as "low" | "medium" | "high" | "critical")}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
              </div>
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Route</span>
                  <select className="trn-select" value={incRouteId} onChange={(e) => setIncRouteId(e.target.value)}>
                    <option value="">Optional</option>
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.route_code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Vehicle</span>
                  <select className="trn-select" value={incVehicleId} onChange={(e) => setIncVehicleId(e.target.value)}>
                    <option value="">Optional</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.reg_no}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Student</span>
                  <select className="trn-select" value={incStudentId} onChange={(e) => setIncStudentId(e.target.value)}>
                    <option value="">Optional</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Summary *</span>
                <textarea
                  className="trn-textarea"
                  rows={3}
                  value={incSummary}
                  onChange={(e) => setIncSummary(e.target.value)}
                  placeholder="Describe the incident, location, and immediate action taken"
                  required
                />
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-danger" disabled={savingInc}>
                  {savingInc ? "Reporting…" : "Report Incident"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard
            title="Acknowledge or Resolve Incident"
            subtitle="Record dispatch acknowledgement and final resolution note"
          >
            <div className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Incident UUID *</span>
                <input
                  className="trn-input trn-mono"
                  value={manageIncidentId}
                  onChange={(e) => setManageIncidentId(e.target.value)}
                  placeholder="Paste incident UUID"
                />
              </label>
              <label className="trn-field">
                <span className="trn-label">Resolution Note (required to resolve)</span>
                <textarea
                  className="trn-textarea"
                  rows={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Backup bus dispatched; all students reached school safely at 08:12."
                />
              </label>
              <div className="trn-actions">
                <button
                  type="button"
                  className="trn-btn trn-btn-secondary"
                  disabled={busyIncAction}
                  onClick={handleAcknowledgeIncident}
                >
                  Acknowledge
                </button>
                <button
                  type="button"
                  className="trn-btn trn-btn-primary"
                  disabled={busyIncAction}
                  onClick={handleResolveIncident}
                >
                  Resolve Incident
                </button>
              </div>
            </div>
          </TrnCard>
        </div>
      ) : null}

      {tab === "notices" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Publish Transport Notice"
            subtitle="Broadcast route-specific or school-wide advisories to authorized guardians"
          >
            <form onSubmit={handleCreateNotice} className="trn-form-grid">
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Scope</span>
                  <select
                    className="trn-select"
                    value={noticeRouteId}
                    onChange={(e) => setNoticeRouteId(e.target.value)}
                  >
                    <option value="">All Routes</option>
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.route_code} — {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Severity</span>
                  <select
                    className="trn-select"
                    value={noticeSeverity}
                    onChange={(e) => setNoticeSeverity(e.target.value as "info" | "delay" | "urgent")}
                  >
                    <option value="info">Info</option>
                    <option value="delay">Delay</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Expires In (hours)</span>
                  <input
                    type="number"
                    min="1"
                    max="168"
                    className="trn-input"
                    value={noticeHours}
                    onChange={(e) => setNoticeHours(e.target.value)}
                  />
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Title *</span>
                <input
                  className="trn-input"
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="Route R-01 delayed by 15 minutes"
                  required
                />
              </label>
              <label className="trn-field">
                <span className="trn-label">Message *</span>
                <textarea
                  className="trn-textarea"
                  rows={3}
                  value={noticeBody}
                  onChange={(e) => setNoticeBody(e.target.value)}
                  placeholder="Heavy rain near Ring Road crossing. Bus is proceeding safely."
                  required
                />
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingNotice}>
                  {savingNotice ? "Publishing…" : "Publish Notice"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard title="Active Notices" subtitle="Currently visible transport notices">
            {notices.length === 0 ? (
              <TrnEmpty title="No active notices" />
            ) : (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                {notices.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      border: "1px solid var(--trn-border)",
                      borderRadius: "0.6rem",
                      padding: "0.75rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <strong>{n.title}</strong>
                      <TrnBadge
                        tone={
                          n.severity === "urgent"
                            ? "danger"
                            : n.severity === "delay"
                              ? "warning"
                              : "info"
                        }
                      >
                        {n.severity}
                      </TrnBadge>
                    </div>
                    <p style={{ margin: "0.35rem 0", fontSize: "0.8125rem", color: "var(--trn-ink-muted)" }}>
                      {n.body}
                    </p>
                    <div className="trn-help">Expires {formatDateTime(n.expires_at)}</div>
                  </div>
                ))}
              </div>
            )}
          </TrnCard>
        </div>
      ) : null}

      {tab === "gps" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Module 30 GPS Provider Status (Fail-Safe)"
            subtitle="Live vehicle pings arrive exclusively from signed hardware devices at /api/device/transport-gps"
          >
            {gpsStatus ? (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Mode</span>
                  <TrnGpsStatusBadge status={gpsStatus} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Configured Provider</span>
                  <strong className="trn-mono">{gpsStatus.provider}</strong>
                </div>
                {gpsStatus.reason ? (
                  <TrnBanner tone="warning">{gpsStatus.reason}</TrnBanner>
                ) : null}
                <p className="trn-help" style={{ margin: 0 }}>
                  When no external GPS provider is configured, DronaIQ never fabricates vehicle coordinates or simulated map pins.
                </p>
              </div>
            ) : (
              <TrnEmpty title="Checking GPS provider status…" />
            )}
          </TrnCard>

          <TrnCard
            title="Authorized Child Tracking Lookup"
            subtitle="Fails closed once a student alights, is marked absent, or the trip completes"
          >
            <form onSubmit={handleCheckChildTracking} className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Student *</span>
                <select
                  className="trn-select"
                  value={trackStudentId}
                  onChange={(e) => setTrackStudentId(e.target.value)}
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
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={loadingTrack}>
                  {loadingTrack ? "Checking…" : "Check Live Tracking"}
                </button>
              </div>
            </form>

            {trackingResult ? (
              <div style={{ marginTop: "1rem", display: "grid", gap: "0.5rem" }}>
                {trackingResult.student_status ? (
                  <TrnBanner tone="info">
                    Tracking paused — student status on current trip: <strong>{trackingResult.student_status}</strong>.
                  </TrnBanner>
                ) : !trackingResult.active_trip ? (
                  <TrnEmpty title="No active trip in progress for this student" />
                ) : (
                  <div
                    style={{
                      border: "1px solid var(--trn-border)",
                      borderRadius: "0.6rem",
                      padding: "0.85rem",
                      fontSize: "0.875rem",
                    }}
                  >
                    <div>
                      <strong>Active Trip:</strong> {trackingResult.active_trip.direction} (
                      {trackingResult.active_trip.status})
                    </div>
                    <div className="trn-help">
                      Delay: {trackingResult.active_trip.delay_minutes ?? 0} min · Last ping:{" "}
                      {formatDateTime(trackingResult.active_trip.last_ping_at)}
                    </div>
                    {trackingResult.latest_ping ? (
                      <div className="trn-mono" style={{ marginTop: "0.5rem", fontSize: "0.8125rem" }}>
                        Lat {trackingResult.latest_ping.latitude.toFixed(5)}, Lng{" "}
                        {trackingResult.latest_ping.longitude.toFixed(5)} ·{" "}
                        {trackingResult.latest_ping.speed_kmph ?? 0} km/h
                      </div>
                    ) : (
                      <div className="trn-help" style={{ marginTop: "0.5rem" }}>
                        No unexpired signed device ping available (fail-safe: no coordinates fabricated).
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </TrnCard>
        </div>
      ) : null}
    </div>
  );
}

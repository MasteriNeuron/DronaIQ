"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, CheckCircle2, ClipboardCheck, Download, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import {
  EVENT_POSITIONS,
  downloadCsv,
  eventsApi,
  generateIdempotencyKey,
  isUuid,
  type EventParticipation,
  type EventPosition,
  type SchoolEvent,
} from "../_lib/api";
import {
  EvBadge,
  EvBanner,
  EvEmptyState,
  EvErrorNotice,
  formatEvDate,
  formatEvDateTime,
  statusTone,
} from "../_components/EventsUI";

export default function RegistrationsConsole() {
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [eventId, setEventId] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<SchoolEvent | null>(null);
  const [roster, setRoster] = useState<EventParticipation[]>([]);
  const [totalParticipants, setTotalParticipants] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Register / Award form
  const [studentId, setStudentId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [roleOrCategory, setRoleOrCategory] = useState("");
  const [positionAwarded, setPositionAwarded] = useState<EventPosition>("participant");
  const [remarks, setRemarks] = useState("");

  // Guardian consent form
  const [consentStudentId, setConsentStudentId] = useState("");
  const [consentAction, setConsentAction] = useState<"granted" | "revoked">("granted");

  const loadRoster = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [evDetail, partRes] = await Promise.all([
        eventsApi.events.get(id),
        eventsApi.participations.list(id, { limit: 200 }),
      ]);
      setSelectedEvent(evDetail);
      setRoster(partRes.items ?? []);
      setTotalParticipants(partRes.summary?.total_participants ?? partRes.items?.length ?? 0);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await eventsApi.events.list();
        if (!active) return;
        const list = res.items ?? [];
        setEvents(list);
        const first = list[0];
        if (first) {
          setEventId(first.id);
          const [evDetail, partRes] = await Promise.all([
            eventsApi.events.get(first.id),
            eventsApi.participations.list(first.id, { limit: 200 }),
          ]);
          if (!active) return;
          setSelectedEvent(evDetail);
          setRoster(partRes.items ?? []);
          setTotalParticipants(partRes.summary?.total_participants ?? partRes.items?.length ?? 0);
        }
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

  const handleSelectEvent = (nextId: string) => {
    setEventId(nextId);
    setNotice(null);
    if (nextId) void loadRoster(nextId);
  };

  const handleRegisterOrAward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    if (studentId.trim() && staffId.trim()) {
      setError(new Error("Enter either a Student UUID or a Staff UUID — not both."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("part"),
      };
      if (studentId.trim() && isUuid(studentId)) body.student_id = studentId.trim();
      if (staffId.trim() && isUuid(staffId)) body.staff_id = staffId.trim();
      if (roleOrCategory.trim()) body.role_or_category = roleOrCategory.trim();
      if (positionAwarded !== "participant") body.position_awarded = positionAwarded;
      if (remarks.trim()) body.remarks = remarks.trim();

      await eventsApi.participations.record(eventId, body);
      setNotice(positionAwarded === "participant" ? "Participant registered." : `Award (${positionAwarded.replace(/_/g, " ")}) recorded.`);
      setStudentId("");
      setStaffId("");
      setRoleOrCategory("");
      setRemarks("");
      setPositionAwarded("participant");
      await loadRoster(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckIn = async (p: EventParticipation, present: boolean) => {
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.participations.checkIn(eventId, p.id, present);
      setNotice(present ? "Participant checked in." : "Participant check-in reverted.");
      await loadRoster(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelParticipation = async (participationId: string) => {
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.participations.cancel(eventId, participationId);
      setNotice("Registration cancelled (next waitlisted student automatically promoted if eligible).");
      await loadRoster(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestCertificate = async (participationId: string) => {
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.participations.requestCertificate(eventId, participationId);
      setNotice("Certificate request submitted to M25 Documents.");
      await loadRoster(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !isUuid(consentStudentId)) {
      setError(new Error("Enter a valid Student UUID to record guardian consent."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.participations.consent(eventId, {
        student_id: consentStudentId.trim(),
        action: consentAction,
      });
      setNotice(`Guardian consent recorded as ${consentAction}.`);
      setConsentStudentId("");
      await loadRoster(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportRoster = async () => {
    if (!eventId || !selectedEvent) return;
    setError(null);
    try {
      const rep = await eventsApi.events.report(eventId);
      downloadCsv(
        `event-roster-${selectedEvent.id.slice(0, 8)}.csv`,
        ["Participation ID", "Student ID", "Staff ID", "Status", "Waitlist #", "Consent", "Fee", "Award", "Checked In At"],
        (rep.participants ?? []).map((p) => [
          p.id,
          p.student_id ?? "",
          p.staff_id ?? "",
          p.status,
          p.waitlist_position ?? "",
          p.consent_status ?? "",
          p.fee_status ?? "",
          p.position_awarded ?? "",
          p.checked_in_at ?? "",
        ]),
      );
    } catch (err) {
      setError(err);
    }
  };

  const capacity = selectedEvent?.max_participants ?? null;
  const registeredCount = selectedEvent?.registered ?? roster.filter((p) => ["registered", "checked_in", "pending_payment"].includes(p.status)).length;
  const waitlistedCount = selectedEvent?.waitlisted ?? roster.filter((p) => p.status === "waitlisted").length;
  const fillPct = capacity ? Math.min(100, Math.round((registeredCount / capacity) * 100)) : null;

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <ClipboardCheck size={13} aria-hidden />
              Roster, Waitlist, Consent &amp; Check-In
            </span>
            <h1 className="ev-hero-title ev-display">Registrations &amp; Participants</h1>
            <p className="ev-hero-subtitle">
              Track capacity and waitlists, verify guardian consent, check in attendees on event day, record awards, and
              request M25 participation certificates.
            </p>
          </div>
          <div className="ev-hero-actions">
            <button type="button" className="ev-btn ev-btn-ghost" disabled={!eventId} onClick={() => void handleExportRoster()}>
              <Download size={15} aria-hidden />
              Export Permitted Roster CSV
            </button>
          </div>
        </div>
      </section>

      <div className="ev-card" style={{ padding: "0.95rem 1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem", flex: "1 1 320px" }}>
            <label className="ev-label" htmlFor="reg-ev-sel">
              Active Event:
            </label>
            <select
              id="reg-ev-sel"
              className="ev-select"
              style={{ maxWidth: "420px" }}
              value={eventId}
              onChange={(e) => handleSelectEvent(e.target.value)}
            >
              <option value="">Choose an event…</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({formatEvDate(ev.starts_on)}) — {ev.status.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" disabled={!eventId} onClick={() => void loadRoster(eventId)}>
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>

          {selectedEvent ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              <EvBadge tone="blue">Registered: {registeredCount}{capacity ? ` / ${capacity}` : ""}</EvBadge>
              <EvBadge tone="amber">Waitlisted: {waitlistedCount}</EvBadge>
              {selectedEvent.requires_guardian_consent ? <EvBadge tone="navy">Consent Required</EvBadge> : null}
            </div>
          ) : null}
        </div>
        {fillPct !== null ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "var(--ev-muted)" }}>
              <span>Capacity Utilisation</span>
              <span className="ev-tabular" style={{ fontWeight: 700, color: "var(--ev-navy)" }}>
                {fillPct}%
              </span>
            </div>
            <div className="ev-bar-track">
              <div className="ev-bar-fill" style={{ width: `${fillPct}%` }} />
            </div>
          </div>
        ) : null}
      </div>

      {notice ? <EvBanner tone="success">{notice}</EvBanner> : null}
      <EvErrorNotice error={error} onRetry={() => void loadRoster(eventId)} />

      <div className="ev-grid-2">
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Participant Roster ({totalParticipants})</h2>
              <p className="ev-card-desc">Toggle check-in, cancel registrations, or issue M25 certificates.</p>
            </div>
          </div>
          {loading ? (
            <div className="ev-skeleton" style={{ height: 190 }} />
          ) : roster.length === 0 ? (
            <EvEmptyState icon={<ClipboardCheck size={22} aria-hidden />} title="No participants yet" description="Register students or staff using the form on the right." />
          ) : (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Participant</th>
                    <th>Status</th>
                    <th>Consent / Fee</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: "var(--ev-navy)", fontSize: "0.81rem" }}>
                          {p.student_id ? `Student ${p.student_id.slice(0, 8)}…` : p.staff_id ? `Staff ${p.staff_id.slice(0, 8)}…` : p.id.slice(0, 8)}
                        </div>
                        <div style={{ fontSize: "0.74rem", color: "var(--ev-muted)" }}>
                          {p.role_or_category || "Participant"}
                          {p.position_awarded && p.position_awarded !== "participant" ? ` · Award: ${p.position_awarded.replace(/_/g, " ")}` : ""}
                        </div>
                      </td>
                      <td>
                        <EvBadge tone={statusTone(p.status)}>
                          {p.status.replace(/_/g, " ")}
                          {p.waitlist_position ? ` #${p.waitlist_position}` : ""}
                        </EvBadge>
                        {p.checked_in_at ? (
                          <div style={{ fontSize: "0.71rem", color: "var(--ev-muted)", marginTop: 2 }}>
                            {formatEvDateTime(p.checked_in_at)}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                          {p.consent_status ? <EvBadge tone={statusTone(p.consent_status)}>consent: {p.consent_status}</EvBadge> : null}
                          {p.fee_status ? <EvBadge tone={statusTone(p.fee_status)}>fee: {p.fee_status}</EvBadge> : null}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                          {p.status === "registered" ? (
                            <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleCheckIn(p, true)}>
                              <CheckCircle2 size={13} aria-hidden />
                              Check In
                            </button>
                          ) : null}
                          {p.status === "checked_in" ? (
                            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" disabled={submitting} onClick={() => void handleCheckIn(p, false)}>
                              Undo Check-In
                            </button>
                          ) : null}
                          {p.status === "checked_in" || p.status === "registered" ? (
                            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" disabled={submitting} onClick={() => void handleRequestCertificate(p.id)} title="Request M25 certificate">
                              <Award size={13} aria-hidden />
                            </button>
                          ) : null}
                          {p.status !== "cancelled" ? (
                            <button type="button" className="ev-btn ev-btn-danger ev-btn-sm" disabled={submitting} onClick={() => void handleCancelParticipation(p.id)} aria-label="Cancel registration">
                              <Trash2 size={13} aria-hidden />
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

        <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">
                  <Plus size={16} aria-hidden />
                  Register Participant or Record Award
                </h2>
                <p className="ev-card-desc">Uses an idempotency key; campus &amp; eligibility rules are enforced server-side.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleRegisterOrAward(e)} className="ev-form-grid">
              <div className="ev-field">
                <label className="ev-label" htmlFor="p-student">
                  Student UUID
                </label>
                <input id="p-student" className="ev-input" placeholder="Student UUID" value={studentId} onChange={(e) => setStudentId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="p-staff">
                  Or Staff UUID
                </label>
                <input id="p-staff" className="ev-input" placeholder="Staff UUID" value={staffId} onChange={(e) => setStaffId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="p-role">
                  Role / Category
                </label>
                <input id="p-role" className="ev-input" placeholder="Debate Speaker / 100m Relay" value={roleOrCategory} onChange={(e) => setRoleOrCategory(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="p-award">
                  Position / Award
                </label>
                <select id="p-award" className="ev-select" value={positionAwarded} onChange={(e) => setPositionAwarded(e.target.value as EventPosition)}>
                  {EVENT_POSITIONS.map((pos) => (
                    <option key={pos} value={pos}>
                      {pos.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="p-rem">
                  Remarks
                </label>
                <input id="p-rem" className="ev-input" placeholder="Optional note" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting || !eventId}>
                  {positionAwarded === "participant" ? "Register Participant" : "Record Award"}
                </button>
              </div>
            </form>
          </section>

          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">
                  <ShieldCheck size={16} aria-hidden />
                  Guardian Consent
                </h2>
                <p className="ev-card-desc">Append-only guardian consent record required before registration when enabled.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleConsent(e)} className="ev-form-grid">
              <div className="ev-field">
                <label className="ev-label" htmlFor="con-stu">
                  Student UUID *
                </label>
                <input id="con-stu" className="ev-input" required placeholder="Student UUID" value={consentStudentId} onChange={(e) => setConsentStudentId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="con-act">
                  Consent Action
                </label>
                <select id="con-act" className="ev-select" value={consentAction} onChange={(e) => setConsentAction(e.target.value as "granted" | "revoked")}>
                  <option value="granted">Granted</option>
                  <option value="revoked">Revoked</option>
                </select>
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-secondary" disabled={submitting || !eventId}>
                  Record Consent
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}

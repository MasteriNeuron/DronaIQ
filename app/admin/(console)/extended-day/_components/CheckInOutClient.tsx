"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import {
  classifyCheckoutOutcome,
  extApi,
  formatLabel,
  formatTime,
  makeIdempotencyKey,
  type ExtAttendanceRow,
  type ExtPickupAuth,
  type ExtPickupEvent,
  type ExtSession,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "./ExtDayUI";

export default function CheckInOutClient() {
  const [sessions, setSessions] = useState<ExtSession[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [attendance, setAttendance] = useState<ExtAttendanceRow[]>([]);
  const [pickupEvents, setPickupEvents] = useState<ExtPickupEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Check-in state
  const [ciStudentId, setCiStudentId] = useState("");
  const [ciStatus, setCiStatus] = useState<"present" | "late">("present");
  const [ciNotes, setCiNotes] = useState("");

  // Safety-first Check-out state (server-verified authorised pickup list ONLY)
  const [coRow, setCoRow] = useState<ExtAttendanceRow | null>(null);
  const [studentPickups, setStudentPickups] = useState<ExtPickupAuth[]>([]);
  const [selectedAuthId, setSelectedAuthId] = useState("");
  const [verificationMethod, setVerificationMethod] = useState<
    "guardian_id_check" | "authorisation_code" | "reception_handover" | "pickup_card"
  >("guardian_id_check");
  const [idLast4, setIdLast4] = useState("");
  const [earlyDeparture, setEarlyDeparture] = useState(false);
  const [coNotes, setCoNotes] = useState("");
  const [processing, setProcessing] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const s = await extApi.listSessions();
      setSessions(s);
      if (s.length > 0 && !sessionId) {
        setSessionId(s[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  const loadSessionData = useCallback(async () => {
    if (!sessionId) return;
    setError(null);
    try {
      const [att, evs] = await Promise.all([
        extApi.listAttendance({ session_id: sessionId }),
        extApi.listPickupEvents(),
      ]);
      setAttendance(att);
      setPickupEvents(evs.filter((e) => e.session_id === sessionId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session console data");
    }
  }, [sessionId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSessions();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadSessions]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSessionData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadSessionData]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !ciStudentId.trim()) return;
    setProcessing(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.checkIn({
        session_id: sessionId,
        student_id: ciStudentId.trim(),
        status: ciStatus,
        notes: ciNotes.trim() || null,
        idempotency_key: makeIdempotencyKey("checkin"),
      });
      setNotice("Student checked in safely for extended-day session.");
      setCiStudentId("");
      setCiNotes("");
      void loadSessionData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check-in failed");
    } finally {
      setProcessing(false);
    }
  }

  async function openCheckout(row: ExtAttendanceRow) {
    setCoRow(row);
    setSelectedAuthId("");
    setIdLast4("");
    setEarlyDeparture(false);
    setCoNotes("");
    setError(null);
    try {
      const auths = await extApi.listPickups({ student_id: row.student_id });
      setStudentPickups(auths);
    } catch (err) {
      setStudentPickups([]);
      setError(err instanceof Error ? err.message : "Unable to load authorised pickup records");
    }
  }

  async function handleCheckOut(e: React.FormEvent) {
    e.preventDefault();
    if (!coRow || !selectedAuthId || processing) return;
    setProcessing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await extApi.checkOut({
        session_id: coRow.session_id,
        student_id: coRow.student_id,
        authorisation_id: selectedAuthId,
        verification_method: verificationMethod,
        id_last4: idLast4.trim() || null,
        early_departure: earlyDeparture,
        notes: coNotes.trim() || null,
        idempotency_key: makeIdempotencyKey("checkout"),
      });
      const outcome = classifyCheckoutOutcome(res);
      if (outcome.kind === "fresh_handover") {
        setNotice(
          `Pickup verified & student checked out to ${outcome.pickupEvent.picked_up_by_name} (handover ${outcome.pickupEvent.id.slice(0, 8)}). Immutable handover record saved; guardian notice queued (not yet delivered).`
        );
      } else if (outcome.kind === "already_checked_out") {
        const prevTime = new Date(outcome.attendance.checked_out_at ?? "").toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
        setError(
          `No new handover recorded: this student was already checked out earlier (${prevTime}). Do not treat this attempt as a fresh collection — inspect the immutable Pickup Events log below for the original verified handover.`
        );
      } else {
        setError(
          `Checkout response could not be confirmed as a fresh handover (${outcome.reason}). Refresh the roll call and inspect the Pickup Events log before releasing the child.`
        );
      }
      setCoRow(null);
      setStudentPickups([]);
      void loadSessionData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pickup checkout blocked by safety policy");
    } finally {
      setProcessing(false);
    }
  }

  const restrictedPickups = studentPickups.filter((p) => p.restricted && p.status === "active");
  const eligiblePickups = studentPickups.filter((p) => !p.restricted && p.status === "active");

  return (
    <div>
      <PageHero
        eyebrow="Child Safety Operations · Module 35"
        title="Check-In & Verified Pickup Console"
        subtitle="High-clarity check-in and release desk. Arbitrary client-entered pickup names are strictly prohibited—every release requires an active, server-verified authorised pickup record."
      />

      {error ? <Banner kind="safety" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title="1. Select Active Session & Check In Student"
        actions={
          <select
            className="ext-select ext-w-300"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
          >
            <option value="">Select session…</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.session_date} · {formatTime(s.starts_at)} · {s.title}
              </option>
            ))}
          </select>
        }
      >
        <form onSubmit={handleCheckIn} className="ext-form-grid ext-form-end">
          <div className="ext-field">
            <label htmlFor="ci-stu">Enrolled Student UUID</label>
            <PersonSelect kind="student" id="ci-stu" className="ext-input" required value={ciStudentId} onChange={setCiStudentId} />
          </div>
          <div className="ext-field">
            <label htmlFor="ci-st">Arrival Status</label>
            <select id="ci-st" className="ext-select" value={ciStatus} onChange={(e) => setCiStatus(e.target.value as "present" | "late")}>
              <option value="present">Present (On Time)</option>
              <option value="late">Late Arrival</option>
            </select>
          </div>
          <div className="ext-field">
            <label htmlFor="ci-note">Check-In Note</label>
            <input id="ci-note" className="ext-input" value={ciNotes} onChange={(e) => setCiNotes(e.target.value)} placeholder="Optional arrival note" />
          </div>
          <div>
            <button type="submit" className="ext-btn ext-btn-primary" disabled={processing || !sessionId}>
              {processing ? "Checking In…" : "Record Check-In"}
            </button>
          </div>
        </form>
      </GlassCard>

      {coRow ? (
        <GlassCard
          title={`2. Verified Pickup Handover — ${coRow.student_name}`}
          actions={
            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => setCoRow(null)}>
              Cancel Handover
            </button>
          }
        >
          {restrictedPickups.length > 0 ? (
            <Banner
              kind="safety"
              message={`RESTRICTED PICKUP ALERT — DO NOT RELEASE TO: ${restrictedPickups
                .map((r) => `${r.person_name} (${r.relationship}${r.restriction_note ? ` — ${r.restriction_note}` : ""})`)
                .join("; ")}`}
            />
          ) : null}

          {eligiblePickups.length === 0 ? (
            <Banner
              kind="error"
              message="No active authorised pickup persons on file for this student. Add a verified authorisation on the Authorised Pickups screen before releasing the child."
            />
          ) : (
            <form onSubmit={handleCheckOut} className="ext-stack-md">
              <div className="ext-form-grid">
                <div className="ext-field">
                  <label htmlFor="co-auth">Verified Authorised Pickup Person (Server List Only)</label>
                  <select
                    id="co-auth"
                    className="ext-select"
                    value={selectedAuthId}
                    onChange={(e) => setSelectedAuthId(e.target.value)}
                    required
                  >
                    <option value="">Select verified person…</option>
                    {eligiblePickups.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.person_name} — {formatLabel(p.relationship)} {p.phone ? `(${p.phone})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ext-field">
                  <label htmlFor="co-method">Verification Method</label>
                  <select
                    id="co-method"
                    className="ext-select"
                    value={verificationMethod}
                    onChange={(e) => setVerificationMethod(e.target.value as typeof verificationMethod)}
                  >
                    <option value="guardian_id_check">Photo ID Verified</option>
                    <option value="pickup_card">School Pickup Card</option>
                    <option value="authorisation_code">Guardian Auth Code</option>
                    <option value="reception_handover">M21 Reception Handover</option>
                  </select>
                </div>
                <div className="ext-field">
                  <label htmlFor="co-id4">ID Last 4 Digits (optional)</label>
                  <input id="co-id4" className="ext-input" maxLength={10} value={idLast4} onChange={(e) => setIdLast4(e.target.value)} placeholder="e.g. 4821" />
                </div>
                <div className="ext-field">
                  <label htmlFor="co-notes">Handover Notes</label>
                  <input id="co-notes" className="ext-input" value={coNotes} onChange={(e) => setCoNotes(e.target.value)} placeholder="Gate / handover details" />
                </div>
              </div>
              <label className="ext-check-label-strong">
                <input type="checkbox" checked={earlyDeparture} onChange={(e) => setEarlyDeparture(e.target.checked)} />
                Mark as Early Departure
              </label>
              <div className="ext-actions">
                <button type="submit" className="ext-btn ext-btn-gold" disabled={processing || !selectedAuthId}>
                  {processing ? "Verifying…" : "Verify & Confirm Release"}
                </button>
              </div>
            </form>
          )}
        </GlassCard>
      ) : null}

      <div className="ext-grid-2">
        <GlassCard title={`Session Roster (${attendance.length})`}>
          {attendance.length === 0 ? (
            <EmptyState message={loading ? "Loading session roster…" : "No students checked into this session yet."} />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Status</th>
                    <th>Safety</th>
                    <th>Release</th>
                  </tr>
                </thead>
                <tbody>
                  {attendance.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.student_name}</strong>
                        <div className="ext-tabular ext-subtext">
                          In: {r.checked_in_at ? new Date(r.checked_in_at).toLocaleTimeString() : "—"}
                        </div>
                      </td>
                      <td><StatusPill status={r.status} /></td>
                      <td>
                        {r.has_restricted_pickup ? (
                          <span className="ext-pill ext-pill-danger">Restricted Alert</span>
                        ) : (
                          <span className="ext-pill ext-pill-success">Clear</span>
                        )}
                      </td>
                      <td>
                        {!r.checked_out_at && (r.status === "present" || r.status === "late") ? (
                          <button type="button" className="ext-btn ext-btn-primary ext-btn-sm" onClick={() => void openCheckout(r)}>
                            Verify Pickup
                          </button>
                        ) : (
                          <span className="ext-subtext-sm">
                            {r.checked_out_at ? new Date(r.checked_out_at).toLocaleTimeString() : "—"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title={`Immutable Pickup Handover Log (${pickupEvents.length})`}>
          {pickupEvents.length === 0 ? (
            <EmptyState message="No verified pickup handovers recorded for this session yet." />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Picked Up By</th>
                    <th>Verification</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {pickupEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td><strong>{ev.student_name}</strong></td>
                      <td>
                        {ev.picked_up_by_name}
                        {ev.early_departure ? <span className="ext-pill ext-pill-gold ext-ml-xs">Early</span> : null}
                      </td>
                      <td className="ext-tabular">
                        {formatLabel(ev.verification_method)}
                        {ev.id_last4 ? ` (••${ev.id_last4})` : ""}
                      </td>
                      <td className="ext-tabular">{new Date(ev.occurred_at).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}

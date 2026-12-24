"use client";

import { useCallback, useEffect, useState } from "react";
import "../../admin/(console)/extended-day/extended-day.css";
import {
  extApi,
  formatInr,
  formatLabel,
  formatTime,
  makeIdempotencyKey,
  type ExtFamilyOverview,
  type ExtPickupAuth,
} from "../../admin/(console)/extended-day/_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../../admin/(console)/extended-day/_components/ExtDayUI";

export default function ExtendedDayPortalPage() {
  const [overview, setOverview] = useState<ExtFamilyOverview | null>(null);
  const [pickups, setPickups] = useState<ExtPickupAuth[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Registration form
  const [programmeId, setProgrammeId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [notes, setNotes] = useState("");

  // Pickup authorisation form
  const [pickupStudentId, setPickupStudentId] = useState("");
  const [pickupCampusId, setPickupCampusId] = useState("");
  const [personName, setPersonName] = useState("");
  const [relationship, setRelationship] = useState("Parent / Guardian");
  const [phone, setPhone] = useState("");
  const [idDocRef, setIdDocRef] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, pk] = await Promise.all([extApi.portalOverview(), extApi.listPickups()]);
      setOverview(ov);
      setPickups(pk);
      const firstProg = ov.published_programmes[0];
      if (!programmeId && firstProg) {
        setProgrammeId(firstProg.id);
        setPickupCampusId(firstProg.campus_id);
      }
      const firstEnrol = ov.enrolments[0];
      if (!studentId && firstEnrol) {
        setStudentId(firstEnrol.student_id);
        setPickupStudentId(firstEnrol.student_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Extended Day portal.");
    } finally {
      setLoading(false);
    }
  }, [programmeId, studentId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!programmeId || !studentId.trim()) {
      setError("Select a programme and enter your linked student UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await extApi.enrol({
        programme_id: programmeId,
        student_id: studentId.trim(),
        idempotency_key: makeIdempotencyKey("portal-enrol"),
        notes: notes.trim() || null,
      });
      setNotice(
        res.status === "waitlisted"
          ? `Added to the waitlist at position #${res.waitlist_position ?? "—"}.`
          : `Registration submitted (${formatLabel(res.status)}).`,
      );
      setNotes("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPickup(e: React.FormEvent) {
    e.preventDefault();
    if (!pickupStudentId.trim() || !pickupCampusId.trim() || personName.trim().length < 2) {
      setError("Student ID, campus ID, and authorised person name are required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.savePickup({
        student_id: pickupStudentId.trim(),
        campus_id: pickupCampusId.trim(),
        person_name: personName.trim(),
        relationship: relationship.trim(),
        phone: phone.trim() || null,
        id_document_ref: idDocRef.trim() || null,
        restricted: false,
      });
      setNotice("Authorised pickup person saved for staff checkout verification.");
      setPersonName("");
      setPhone("");
      setIdDocRef("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save pickup authorisation.");
    } finally {
      setBusy(false);
    }
  }

  const published = overview?.published_programmes ?? [];
  const enrolments = overview?.enrolments ?? [];
  const upcoming = overview?.upcoming_sessions ?? [];

  return (
    <div className="ext-shell" style={{ maxWidth: 1180, margin: "0 auto" }}>
      <div className="ext-stack">
        <PageHero
          eyebrow="DronaIQ Family Portal · Extended Day & Clubs"
          title="Extended Day, Clubs & Safe Pickup"
          subtitle="Browse published before-school, after-school, and club programmes, track your child's upcoming sessions, and manage verified pickup authorisations."
        />

        {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
        {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

        <div className="ext-kpi-grid">
          <KpiCard label="Published Programmes" value={published.length} note="Open for family discovery" />
          <KpiCard
            label="My Enrolments"
            value={enrolments.filter((e) => e.status === "active").length}
            note={`${enrolments.filter((e) => e.status === "waitlisted").length} waitlisted`}
            accent="gold"
          />
          <KpiCard label="Upcoming Sessions" value={upcoming.length} note="Scheduled for active enrolments" />
          <KpiCard
            label="Pickup Authorisations"
            value={pickups.filter((p) => p.status === "active" && !p.restricted).length}
            note="Verified for checkout"
          />
        </div>

        <GlassCard title="Available Programmes">
          {loading ? (
            <EmptyState message="Loading published programmes..." />
          ) : published.length === 0 ? (
            <EmptyState message="No published extended-day programmes are open right now." />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Programme</th>
                    <th>Category</th>
                    <th>Schedule</th>
                    <th>Seats</th>
                    <th>Fee</th>
                  </tr>
                </thead>
                <tbody>
                  {published.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.title}</div>
                        <div className="ext-muted" style={{ fontSize: "0.78rem" }}>
                          {p.code} {p.venue_label ? `· ${p.venue_label}` : ""}
                        </div>
                      </td>
                      <td>{formatLabel(p.category)}</td>
                      <td>
                        <div>{p.schedule_summary ?? `${p.starts_on} → ${p.ends_on}`}</div>
                      </td>
                      <td className="ext-tabular">
                        {p.active_enrolments} / {p.capacity}
                        {p.waitlist_enabled ? ` (WL: ${p.waitlisted_count})` : ""}
                      </td>
                      <td className="ext-tabular">
                        {formatInr(p.fee_amount_paise)} / {formatLabel(p.billing_cycle)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="Register for a Programme">
          <form onSubmit={handleRegister} className="ext-form-grid">
            <div className="ext-field">
              <label className="ext-label" htmlFor="portal-prog">Programme</label>
              <select
                id="portal-prog"
                className="ext-select"
                value={programmeId}
                onChange={(e) => {
                  setProgrammeId(e.target.value);
                  const found = published.find((p) => p.id === e.target.value);
                  if (found) setPickupCampusId(found.campus_id);
                }}
                required
              >
                <option value="">Select programme...</option>
                {published.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.active_enrolments}/{p.capacity})
                  </option>
                ))}
              </select>
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="portal-student">Linked Student UUID</label>
              <input
                id="portal-student"
                type="text"
                className="ext-input"
                placeholder="Your linked child's student ID"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                required
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="portal-notes">Notes (Optional)</label>
              <input
                id="portal-notes"
                type="text"
                className="ext-input"
                placeholder="Optional operational preference"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="ext-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="ext-btn ext-btn-primary" disabled={busy || published.length === 0}>
                {busy ? "Submitting..." : "Submit Registration"}
              </button>
            </div>
          </form>
        </GlassCard>

        <GlassCard title="Upcoming Sessions">
          {upcoming.length === 0 ? (
            <EmptyState message="No upcoming extended-day sessions scheduled yet." />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Programme</th>
                    <th>Session</th>
                    <th>Venue</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {upcoming.map((s) => (
                    <tr key={s.id}>
                      <td className="ext-tabular">{s.session_date}</td>
                      <td className="ext-tabular">
                        {formatTime(s.starts_at)} – {formatTime(s.ends_at)}
                      </td>
                      <td>{s.programme_title}</td>
                      <td style={{ fontWeight: 600 }}>{s.title}</td>
                      <td>{s.venue_label ?? "—"}</td>
                      <td>
                        <StatusPill status={s.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="Authorised Pickup Persons">
          <Banner
            kind="safety"
            message="For student safety, staff can only release students to verified guardians or pre-authorised pickup persons listed here. Custody restrictions can only be modified by school administrators."
          />

          <form onSubmit={handleAddPickup} className="ext-form-grid" style={{ marginTop: "1rem", marginBottom: "1rem" }}>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-student">Student UUID</label>
              <input
                id="pk-student"
                type="text"
                className="ext-input"
                value={pickupStudentId}
                onChange={(e) => setPickupStudentId(e.target.value)}
                required
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-campus">Campus UUID</label>
              <input
                id="pk-campus"
                type="text"
                className="ext-input"
                value={pickupCampusId}
                onChange={(e) => setPickupCampusId(e.target.value)}
                required
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-name">Full Name</label>
              <input
                id="pk-name"
                type="text"
                className="ext-input"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                required
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-rel">Relationship</label>
              <input
                id="pk-rel"
                type="text"
                className="ext-input"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                required
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-phone">Phone (Optional)</label>
              <input
                id="pk-phone"
                type="text"
                className="ext-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div className="ext-field">
              <label className="ext-label" htmlFor="pk-idref">ID Reference (Optional)</label>
              <input
                id="pk-idref"
                type="text"
                className="ext-input"
                placeholder="e.g., DL-XXXX"
                value={idDocRef}
                onChange={(e) => setIdDocRef(e.target.value)}
              />
            </div>
            <div className="ext-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="ext-btn ext-btn-gold" disabled={busy}>
                Add Authorised Person
              </button>
            </div>
          </form>

          {pickups.length === 0 ? (
            <EmptyState message="No pickup authorisations on file yet." />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Relationship</th>
                    <th>Phone</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pickups.map((p) => (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600 }}>{p.person_name}</td>
                      <td>{p.relationship}</td>
                      <td className="ext-tabular">{p.phone ?? "—"}</td>
                      <td>
                        <StatusPill status={p.restricted ? "restricted" : p.status} />
                      </td>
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

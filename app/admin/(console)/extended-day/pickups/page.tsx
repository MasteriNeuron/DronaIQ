"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, type ExtPickupAuth, type ExtPickupEvent } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function AuthorisedPickupsPage() {
  const [auths, setAuths] = useState<ExtPickupAuth[]>([]);
  const [events, setEvents] = useState<ExtPickupEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [studentId, setStudentId] = useState("");
  const [campusId, setCampusId] = useState("");
  const [personName, setPersonName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [phone, setPhone] = useState("");
  const [restricted, setRestricted] = useState(false);
  const [restrictionNote, setRestrictionNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [a, e] = await Promise.all([extApi.listPickups(), extApi.listPickupEvents()]);
      setAuths(a);
      setEvents(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pickup authorisations");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!studentId.trim() || !campusId.trim() || !personName.trim() || !relationship.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.savePickup({
        student_id: studentId.trim(),
        campus_id: campusId.trim(),
        person_name: personName.trim(),
        relationship: relationship.trim(),
        phone: phone.trim() || null,
        restricted,
        restriction_note: restricted ? restrictionNote.trim() || "Restricted custody/pickup alert" : null,
      });
      setNotice(
        restricted
          ? "RESTRICTED pickup alert saved. Checkout to this person is now hard-blocked in the database."
          : "Authorised pickup person saved."
      );
      setPersonName("");
      setRelationship("");
      setPhone("");
      setRestricted(false);
      setRestrictionNote("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save pickup record");
    } finally {
      setSaving(false);
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    try {
      await extApi.revokePickup(id);
      setNotice("Pickup authorisation revoked.");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revoke failed");
    }
  }

  return (
    <div>
      <PageHero
        eyebrow="Child Safety Registry · Module 35"
        title="Authorised Pickups & Custody Restrictions"
        subtitle="Maintain verified authorised pickup lists and restricted-person alerts per student. Restricted alerts are enforced at the database layer during checkout."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Add Authorised Pickup Person or Restricted Alert">
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="ext-form-grid">
            <div className="ext-field">
              <label htmlFor="pk-stu">Student UUID</label>
              <input id="pk-stu" className="ext-input" value={studentId} onChange={(e) => setStudentId(e.target.value)} required placeholder="Student UUID" />
            </div>
            <div className="ext-field">
              <label htmlFor="pk-camp">Campus UUID</label>
              <input id="pk-camp" className="ext-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} required placeholder="Campus UUID" />
            </div>
            <div className="ext-field">
              <label htmlFor="pk-name">Full Name</label>
              <input id="pk-name" className="ext-input" value={personName} onChange={(e) => setPersonName(e.target.value)} required placeholder="e.g. Meera Verma" />
            </div>
            <div className="ext-field">
              <label htmlFor="pk-rel">Relationship</label>
              <input id="pk-rel" className="ext-input" value={relationship} onChange={(e) => setRelationship(e.target.value)} required placeholder="e.g. Grandmother" />
            </div>
            <div className="ext-field">
              <label htmlFor="pk-phone">Phone (optional)</label>
              <input id="pk-phone" className="ext-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919800000000" />
            </div>
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 700, color: "var(--ext-danger)" }}>
            <input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} />
            Flag as RESTRICTED Person (Hard-blocks checkout release)
          </label>
          {restricted ? (
            <div className="ext-field">
              <label htmlFor="pk-rnote">Restriction Note (Visible to Check-Out Staff)</label>
              <input id="pk-rnote" className="ext-input" value={restrictionNote} onChange={(e) => setRestrictionNote(e.target.value)} placeholder="e.g. Custody restriction on file — escalate to coordinator" />
            </div>
          ) : null}
          <div className="ext-actions">
            <button type="submit" className={restricted ? "ext-btn ext-btn-danger" : "ext-btn ext-btn-primary"} disabled={saving}>
              {saving ? "Saving…" : restricted ? "Save Restricted Alert" : "Add Authorised Pickup"}
            </button>
          </div>
        </form>
      </GlassCard>

      <GlassCard title={`Pickup Authorisations & Restrictions (${auths.length})`}>
        {auths.length === 0 ? (
          <EmptyState message={loading ? "Loading authorisations…" : "No pickup authorisations recorded yet."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Relationship</th>
                  <th>Classification</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {auths.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.person_name}</strong>
                      {a.phone ? <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>{a.phone}</div> : null}
                    </td>
                    <td>{formatLabel(a.relationship)}</td>
                    <td>
                      {a.restricted ? (
                        <div>
                          <span className="ext-pill ext-pill-danger">RESTRICTED</span>
                          {a.restriction_note ? <div style={{ fontSize: 11.5, color: "var(--ext-danger)", marginTop: 4 }}>{a.restriction_note}</div> : null}
                        </div>
                      ) : (
                        <span className="ext-pill ext-pill-success">Authorised</span>
                      )}
                    </td>
                    <td><StatusPill status={a.status} /></td>
                    <td>
                      {a.status === "active" ? (
                        <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void handleRevoke(a.id)}>
                          Revoke
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard title={`Recent Verified Pickup Handovers (${events.length})`}>
        {events.length === 0 ? (
          <EmptyState message="No pickup handover events logged yet." />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Student</th>
                  <th>Released To</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="ext-tabular">{new Date(ev.occurred_at).toLocaleString()}</td>
                    <td><strong>{ev.student_name}</strong></td>
                    <td>{ev.picked_up_by_name}</td>
                    <td>{formatLabel(ev.verification_method)}{ev.id_last4 ? ` (••${ev.id_last4})` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}

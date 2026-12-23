"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  KeyRound,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  Siren,
} from "lucide-react";
import {
  generateIdempotencyKey,
  isUuid,
  isWindowActive,
  medicalApi,
  remainingMinutesUntil,
  type EmergencyAccessLogEntry,
  type EmergencyAccessResponse,
  type EmergencyAlertCard,
  type MedicalIncident,
} from "../_lib/api";
import {
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "../_components/MedicalUI";

export function EmergencyConsole() {
  const [incidents, setIncidents] = useState<MedicalIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<MedicalIncident | null>(null);
  const [accessHistory, setAccessHistory] = useState<EmergencyAccessLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alert card & break-glass emergency access
  const [cardStudentId, setCardStudentId] = useState("");
  const [alertCard, setAlertCard] = useState<EmergencyAlertCard | null>(null);
  const [breakGlassReason, setBreakGlassReason] = useState("");
  const [activeEmergency, setActiveEmergency] = useState<EmergencyAccessResponse | null>(null);

  // Incident report form
  const [incStudentId, setIncStudentId] = useState("");
  const [incKind, setIncKind] = useState<"injury" | "illness" | "accident" | "allergic_reaction" | "other">("injury");
  const [incSeverity, setIncSeverity] = useState<"minor" | "moderate" | "serious" | "critical">("moderate");
  const [incLocation, setIncLocation] = useState("");
  const [incDesc, setIncDesc] = useState("");
  const [incFirstAid, setIncFirstAid] = useState("");
  const [incHospital, setIncHospital] = useState(false);
  const [incNotify, setIncNotify] = useState(true);

  // Incident event append form
  const [evtKind, setEvtKind] = useState<"first_aid" | "guardian_called" | "ambulance_called" | "hospital_transfer" | "cpr_aed" | "observation" | "reviewed" | "closed">("first_aid");
  const [evtNote, setEvtNote] = useState("");

  const loadData = useCallback(async () => {
    setError(null);
    const [incRes, emRes] = await Promise.allSettled([
      medicalApi.incidents.list({ limit: 50 }),
      medicalApi.emergency.list({ limit: 50 }),
    ]);
    if (incRes.status === "fulfilled") setIncidents(incRes.value.items ?? []);
    else setError(incRes.reason);
    if (emRes.status === "fulfilled") setAccessHistory(emRes.value.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [incRes, emRes] = await Promise.allSettled([
        medicalApi.incidents.list({ limit: 50 }),
        medicalApi.emergency.list({ limit: 50 }),
      ]);
      if (!active) return;
      if (incRes.status === "fulfilled") setIncidents(incRes.value.items ?? []);
      else setError(incRes.reason);
      if (emRes.status === "fulfilled") setAccessHistory(emRes.value.items ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const inspectIncident = async (id: string) => {
    setError(null);
    try {
      const full = await medicalApi.incidents.get(id);
      setSelectedIncident(full);
    } catch (err) {
      setError(err);
    }
  };

  const handleLoadCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(cardStudentId)) {
      setError(new Error("Enter a valid Student UUID."));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const card = await medicalApi.student.alertCard(cardStudentId.trim());
      setAlertCard(card);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleBreakGlass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(cardStudentId)) {
      setError(new Error("Enter a valid Student UUID for emergency access."));
      return;
    }
    if (breakGlassReason.trim().length < 10) {
      setError(new Error("Provide a written emergency reason of at least 10 characters."));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await medicalApi.student.emergencyAccess(cardStudentId.trim(), {
        idempotency_key: generateIdempotencyKey("emerg"),
        reason: breakGlassReason.trim(),
      });
      setActiveEmergency(res);
      setAlertCard(res.card);
      setNotice(
        `Emergency access granted (30-minute audited window, expires ${formatMedicalDateTime(res.expires_at)}). ${res.guardians_notified} guardian notice(s) sent.`,
      );
      setBreakGlassReason("");
      await loadData();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <Siren size={13} aria-hidden />
              Campus Emergency Response &amp; Break-Glass Access
            </span>
            <h1 className="med-hero-title med-display">Emergency Health Cards &amp; Incident Management</h1>
            <p className="med-hero-subtitle">
              Rapid access to critical allergy and emergency contact cards, append-only medical response timelines,
              and audited 30-minute break-glass access with mandatory written justification.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="30-Min Window · 5/hr Limit · Audited" />
            <button
              type="button"
              className="med-btn med-btn-ghost"
              onClick={() => {
                setLoading(true);
                void loadData();
              }}
            >
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
      {error ? <MedErrorNotice error={error} onRetry={() => void loadData()} /> : null}

      <div className="med-grid-2">
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <ShieldAlert size={18} style={{ color: "var(--med-coral)" }} aria-hidden />
                Student Emergency Health Card &amp; Break-Glass Access
              </h2>
              <p className="med-card-desc">
                Pull the student&apos;s emergency card or invoke audited 30-minute emergency access (notifies guardians and principal).
              </p>
            </div>
          </div>

          <form onSubmit={handleLoadCard} className="med-form-grid" style={{ alignItems: "end" }}>
            <div className="med-field" style={{ gridColumn: "span 2" }}>
              <label className="med-label">Student UUID</label>
              <input className="med-input med-tabular" value={cardStudentId} onChange={(e) => setCardStudentId(e.target.value)} required placeholder="Student UUID" />
            </div>
            <div>
              <button type="submit" className="med-btn med-btn-secondary" disabled={busy} style={{ width: "100%" }}>
                View Alert Card
              </button>
            </div>
          </form>

          <form onSubmit={handleBreakGlass} className="med-form-grid">
            <div className="med-field med-field-full">
              <label className="med-label">Mandatory Reason for 30-Min Emergency Access (min 10 chars)</label>
              <input
                className="med-input"
                value={breakGlassReason}
                onChange={(e) => setBreakGlassReason(e.target.value)}
                placeholder="e.g. Student collapsed during assembly; need allergy & emergency contact details"
              />
            </div>
            <div className="med-field-full">
              <button type="submit" className="med-btn med-btn-danger" disabled={busy || !isUuid(cardStudentId) || breakGlassReason.trim().length < 10}>
                <KeyRound size={15} aria-hidden />
                Invoke Audited Emergency Access (30m)
              </button>
            </div>
          </form>

          {alertCard ? (
            <div className="med-alert-card">
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.5rem", alignItems: "center" }}>
                <div>
                  <div className="med-display" style={{ fontSize: "1.08rem", fontWeight: 700, color: "var(--med-navy)" }}>
                    {alertCard.student_name}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "var(--med-muted)" }}>
                    Blood Group: <strong>{alertCard.blood_group ?? "unknown"}</strong>
                  </div>
                </div>
                {activeEmergency ? (
                  <MedBadge tone={isWindowActive(activeEmergency.expires_at) ? "coral" : "neutral"}>
                    <Clock size={12} aria-hidden />
                    {isWindowActive(activeEmergency.expires_at)
                      ? `${remainingMinutesUntil(activeEmergency.expires_at)}m remaining`
                      : "Window expired"}
                  </MedBadge>
                ) : null}
              </div>

              {alertCard.emergency_treatment_note ? (
                <MedBanner tone="danger" title="Emergency Treatment Instruction">
                  {alertCard.emergency_treatment_note}
                </MedBanner>
              ) : null}

              <div>
                <div className="med-label" style={{ marginBottom: 6 }}>Critical Allergies &amp; Conditions</div>
                {(alertCard.conditions ?? alertCard.alerts ?? []).length === 0 ? (
                  <div style={{ fontSize: "0.82rem", color: "var(--med-muted)" }}>No critical allergy/condition flags on file.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {(alertCard.conditions ?? alertCard.alerts ?? []).map((item, idx) => (
                      <div key={idx} style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center", fontSize: "0.84rem" }}>
                        <MedBadge tone={severityTone(item.severity)}>{item.severity.replace("_", " ")}</MedBadge>
                        <strong>{item.name}</strong>
                        {item.action_plan ? <span style={{ color: "var(--med-muted)" }}>— {item.action_plan}</span> : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {alertCard.contacts && alertCard.contacts.length > 0 ? (
                <div>
                  <div className="med-label" style={{ marginBottom: 6 }}>Emergency Contacts</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                    {alertCard.contacts.map((c) => (
                      <div key={c.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem" }}>
                        <span>
                          <strong>#{c.priority} {c.name}</strong> ({c.relationship ?? "Guardian"})
                        </span>
                        <span className="med-tabular" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600 }}>
                          <PhoneCall size={13} aria-hidden /> {c.phone}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <AlertTriangle size={18} style={{ color: "var(--med-amber)" }} aria-hidden />
                Report Injury or Illness Incident
              </h2>
              <p className="med-card-desc">
                Serious and critical incidents automatically alert medical staff and notify guardians.
              </p>
            </div>
          </div>

          <form
            className="med-form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!isUuid(incStudentId)) {
                setError(new Error("Enter a valid Student UUID."));
                return;
              }
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                const res = await medicalApi.incidents.report({
                  student_id: incStudentId.trim(),
                  kind: incKind,
                  severity: incSeverity,
                  location: incLocation.trim() || undefined,
                  description: incDesc.trim(),
                  first_aid: incFirstAid.trim() || undefined,
                  hospital_referral: incHospital,
                  notify_guardians: incNotify,
                  idempotency_key: generateIdempotencyKey("inc"),
                });
                setSelectedIncident(res);
                setNotice(`Incident ${res.incident_no} reported (${res.guardians_notified ?? 0} guardian notice(s) sent).`);
                setIncDesc("");
                setIncFirstAid("");
                setIncLocation("");
                await loadData();
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="med-field med-field-full">
              <label className="med-label">Student UUID</label>
              <input className="med-input med-tabular" value={incStudentId} onChange={(e) => setIncStudentId(e.target.value)} required />
            </div>
            <div className="med-field">
              <label className="med-label">Kind</label>
              <select className="med-select" value={incKind} onChange={(e) => setIncKind(e.target.value as typeof incKind)}>
                <option value="injury">Injury</option>
                <option value="illness">Illness</option>
                <option value="accident">Accident</option>
                <option value="allergic_reaction">Allergic Reaction</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="med-field">
              <label className="med-label">Severity</label>
              <select className="med-select" value={incSeverity} onChange={(e) => setIncSeverity(e.target.value as typeof incSeverity)}>
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="serious">Serious</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div className="med-field med-field-full">
              <label className="med-label">Campus Location</label>
              <input className="med-input" value={incLocation} onChange={(e) => setIncLocation(e.target.value)} placeholder="e.g. Main Playground / Chemistry Lab" />
            </div>
            <div className="med-field med-field-full">
              <label className="med-label">Incident Description</label>
              <textarea className="med-textarea" value={incDesc} onChange={(e) => setIncDesc(e.target.value)} required />
            </div>
            <div className="med-field med-field-full">
              <label className="med-label">First-Aid Provided</label>
              <input className="med-input" value={incFirstAid} onChange={(e) => setIncFirstAid(e.target.value)} />
            </div>
            <div className="med-field">
              <label className="med-checkbox-row">
                <input type="checkbox" checked={incHospital} onChange={(e) => setIncHospital(e.target.checked)} />
                Hospital referral required
              </label>
            </div>
            <div className="med-field">
              <label className="med-checkbox-row">
                <input type="checkbox" checked={incNotify} onChange={(e) => setIncNotify(e.target.checked)} />
                Notify guardians
              </label>
            </div>
            <div className="med-field-full">
              <button type="submit" className="med-btn med-btn-primary" disabled={busy || !incDesc.trim()}>
                Report Incident
              </button>
            </div>
          </form>
        </section>
      </div>

      <div className="med-grid-2">
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">Campus Incidents &amp; Medical Response Trail</h2>
              <p className="med-card-desc">Inspect any incident to append first-aid, ambulance, hospital transfer, or closure events.</p>
            </div>
          </div>

          {loading ? (
            <div className="med-skeleton" style={{ height: 160 }} />
          ) : incidents.length === 0 ? (
            <MedEmptyState
              icon={<Siren size={26} />}
              title="No incidents recorded"
              description="Reported injuries, illnesses, and allergic reactions in your campus scope appear here."
            />
          ) : (
            <div className="med-table-wrap">
              <table className="med-table">
                <thead>
                  <tr>
                    <th>Incident</th>
                    <th>Student</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {incidents.map((inc) => (
                    <tr key={inc.id}>
                      <td className="med-tabular" style={{ fontWeight: 600 }}>
                        {inc.incident_no}
                        <div style={{ fontSize: "0.73rem", color: "var(--med-muted)" }}>{inc.kind.replace("_", " ")}</div>
                      </td>
                      <td>{inc.student_name ?? inc.student_id.slice(0, 8)}</td>
                      <td>
                        <MedBadge tone={severityTone(inc.severity)}>{inc.severity}</MedBadge>
                      </td>
                      <td>
                        <MedBadge tone={inc.status === "closed" ? "teal" : "amber"}>{inc.status}</MedBadge>
                      </td>
                      <td>
                        <button type="button" className="med-btn med-btn-secondary med-btn-sm" onClick={() => void inspectIncident(inc.id)}>
                          Timeline
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedIncident ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", paddingTop: "0.75rem", borderTop: "1px solid var(--med-border)" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                <strong className="med-display">{selectedIncident.incident_no}</strong>
                <MedBadge tone={severityTone(selectedIncident.severity)}>{selectedIncident.severity}</MedBadge>
                <MedBadge tone="navy">{selectedIncident.status}</MedBadge>
              </div>
              {selectedIncident.description ? <p style={{ margin: 0, fontSize: "0.85rem" }}>{selectedIncident.description}</p> : null}

              {selectedIncident.events && selectedIncident.events.length > 0 ? (
                <div className="med-table-wrap">
                  <table className="med-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Event</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedIncident.events.map((ev) => (
                        <tr key={ev.id}>
                          <td className="med-tabular">{formatMedicalDateTime(ev.at)}</td>
                          <td>
                            <MedBadge tone="blue">{ev.kind.replace(/_/g, " ")}</MedBadge>
                          </td>
                          <td>{ev.note || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <form
                className="med-form-grid"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError(null);
                  try {
                    await medicalApi.incidents.addEvent(selectedIncident.id, {
                      kind: evtKind,
                      note: evtNote.trim() || undefined,
                      expected_version: selectedIncident.version,
                    });
                    setEvtNote("");
                    setNotice("Response event appended to incident timeline.");
                    await inspectIncident(selectedIncident.id);
                    await loadData();
                  } catch (err) {
                    setError(err);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div className="med-field">
                  <label className="med-label">Append Response Event</label>
                  <select className="med-select" value={evtKind} onChange={(e) => setEvtKind(e.target.value as typeof evtKind)}>
                    <option value="first_aid">First Aid</option>
                    <option value="guardian_called">Guardian Called</option>
                    <option value="ambulance_called">Ambulance Called</option>
                    <option value="hospital_transfer">Hospital Transfer</option>
                    <option value="cpr_aed">CPR / AED</option>
                    <option value="observation">Observation</option>
                    <option value="reviewed">Reviewed</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div className="med-field">
                  <label className="med-label">Response Note</label>
                  <input className="med-input" value={evtNote} onChange={(e) => setEvtNote(e.target.value)} placeholder="Details of intervention or handoff" />
                </div>
                <div className="med-field-full">
                  <button type="submit" className="med-btn med-btn-primary med-btn-sm" disabled={busy}>
                    Append Event
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </section>

        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <Clock size={18} aria-hidden />
                Emergency Access History &amp; Expiry
              </h2>
              <p className="med-card-desc">
                Every break-glass emergency lookup is permanently recorded with actor, written reason, and 30-minute expiry.
              </p>
            </div>
          </div>

          {accessHistory.length === 0 ? (
            <MedEmptyState
              icon={<KeyRound size={26} />}
              title="No emergency accesses recorded"
              description="Audited 30-minute emergency accesses in your campus scope will appear here."
            />
          ) : (
            <div className="med-table-wrap">
              <table className="med-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Actor &amp; Reason</th>
                    <th>Window</th>
                  </tr>
                </thead>
                <tbody>
                  {accessHistory.map((e) => {
                    const active = isWindowActive(e.expires_at);
                    return (
                      <tr key={e.id}>
                        <td style={{ fontWeight: 600 }}>{e.student_name}</td>
                        <td>
                          <div style={{ fontSize: "0.78rem", color: "var(--med-muted)" }}>
                            Role: <strong>{e.actor_role}</strong> · {formatMedicalDateTime(e.created_at)}
                          </div>
                          <div style={{ fontSize: "0.83rem", marginTop: 2 }}>{e.reason}</div>
                        </td>
                        <td>
                          <MedBadge tone={active ? "coral" : "neutral"}>
                            {active ? `${remainingMinutesUntil(e.expires_at)}m left` : "Expired"}
                          </MedBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

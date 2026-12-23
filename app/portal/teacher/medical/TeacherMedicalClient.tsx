"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  HeartHandshake,
  KeyRound,
  PhoneCall,
  ShieldAlert,
  Siren,
} from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { TEACHER_NAV } from "@/components/portal-nav/teacherNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import {
  generateIdempotencyKey,
  isUuid,
  isWindowActive,
  medicalApi,
  remainingMinutesUntil,
  type EmergencyAccessResponse,
  type EmergencyAlertCard,
  type MedicalIncident,
  type WelfareReferral,
} from "@/app/admin/(console)/medical/_lib/api";
import {
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "@/app/admin/(console)/medical/_components/MedicalUI";
import "@/app/admin/(console)/medical/_styles/medical.css";

/**
 * Teacher Portal — Emergency-Only Medical & Welfare Reporting View.
 * Strictly scoped: never exposes full medical history, clinical documents,
 * or counselling/safeguarding case notes.
 */
export function TeacherMedicalClient({
  schoolName,
  userEmail,
}: {
  schoolName: string | null;
  userEmail: string | null;
}) {
  const [studentId, setStudentId] = useState("");
  const [card, setCard] = useState<EmergencyAlertCard | null>(null);
  const [emergencyReason, setEmergencyReason] = useState("");
  const [emergencyGrant, setEmergencyGrant] = useState<EmergencyAccessResponse | null>(null);

  const [myIncidents, setMyIncidents] = useState<MedicalIncident[]>([]);
  const [myReferrals, setMyReferrals] = useState<WelfareReferral[]>([]);

  // Report incident
  const [incStudentId, setIncStudentId] = useState("");
  const [incKind, setIncKind] = useState<"injury" | "illness" | "accident" | "allergic_reaction" | "other">("injury");
  const [incSeverity, setIncSeverity] = useState<"minor" | "moderate" | "serious" | "critical">("minor");
  const [incLocation, setIncLocation] = useState("");
  const [incDesc, setIncDesc] = useState("");

  // Submit referral
  const [refStudentId, setRefStudentId] = useState("");
  const [refRoute, setRefRoute] = useState<"counselling" | "safeguarding">("counselling");
  const [refReason, setRefReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    setError(null);
    const [incRes, refRes] = await Promise.allSettled([
      medicalApi.incidents.mine(),
      medicalApi.welfare.myReferrals(),
    ]);
    if (incRes.status === "fulfilled") setMyIncidents(incRes.value.items ?? []);
    if (refRes.status === "fulfilled") setMyReferrals(refRes.value.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [incRes, refRes] = await Promise.allSettled([
        medicalApi.incidents.mine(),
        medicalApi.welfare.myReferrals(),
      ]);
      if (!active) return;
      if (incRes.status === "fulfilled") setMyIncidents(incRes.value.items ?? []);
      if (refRes.status === "fulfilled") setMyReferrals(refRes.value.items ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <PortalShell
      roleLabel="Teacher Portal"
      workspaceTitle="Emergency Health & Referrals"
      schoolName={schoolName}
      userLabel={userEmail}
      navGroups={TEACHER_NAV}
      homeHref="/portal/teacher"
      headerSlot={<WorkspaceSwitcher activeWorkspace="teacher" role="teacher" schoolName={schoolName} />}
      onRefresh={() => {
        setLoading(true);
        void loadMine();
      }}
      isRefreshing={loading}
    >
      <div className="med-shell">
        <section className="med-hero">
          <div className="med-hero-top">
            <div>
              <span className="med-eyebrow">
                <Siren size={13} aria-hidden />
                Teacher Emergency-Only Access
              </span>
              <h1 className="med-hero-title med-display">Emergency Alert Cards, Incident &amp; Welfare Reporting</h1>
              <p className="med-hero-subtitle">
                Access critical allergy and emergency cards for your assigned students, report classroom or playground
                incidents, and submit confidential counselling or safeguarding referrals. Full medical histories and
                counselling notes remain strictly private.
              </p>
            </div>
            <div className="med-hero-actions">
              <MedPrivacyPill label="Emergency-Only Scope · Audited" />
            </div>
          </div>
        </section>

        {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
        {error ? <MedErrorNotice error={error} /> : null}

        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <ShieldAlert size={18} style={{ color: "var(--med-coral)" }} aria-hidden />
                Student Emergency Alert Card
              </h2>
              <p className="med-card-desc">
                View authorized emergency allergy/action-plan flags or request audited 30-minute break-glass access in a medical emergency.
              </p>
            </div>
          </div>

          <form
            className="med-form-grid"
            style={{ alignItems: "end" }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!isUuid(studentId)) {
                setError(new Error("Enter a valid Student UUID."));
                return;
              }
              setBusy(true);
              setError(null);
              try {
                const res = await medicalApi.student.alertCard(studentId.trim());
                setCard(res);
              } catch (err) {
                setCard(null);
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="med-field" style={{ gridColumn: "span 2" }}>
              <label className="med-label">Student UUID</label>
              <input className="med-input med-tabular" value={studentId} onChange={(e) => setStudentId(e.target.value)} required placeholder="Student UUID" />
            </div>
            <div>
              <button type="submit" className="med-btn med-btn-primary" disabled={busy} style={{ width: "100%" }}>
                Load Alert Card
              </button>
            </div>
          </form>

          <form
            className="med-form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!isUuid(studentId)) {
                setError(new Error("Enter a valid Student UUID."));
                return;
              }
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                const res = await medicalApi.student.emergencyAccess(studentId.trim(), {
                  idempotency_key: generateIdempotencyKey("t-emerg"),
                  reason: emergencyReason.trim(),
                });
                setEmergencyGrant(res);
                setCard(res.card);
                setEmergencyReason("");
                setNotice(`Emergency access granted for 30 minutes (guardians and medical staff notified).`);
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="med-field med-field-full">
              <label className="med-label">Emergency Access Reason (min 10 chars — audited &amp; notifies guardians)</label>
              <input
                className="med-input"
                value={emergencyReason}
                onChange={(e) => setEmergencyReason(e.target.value)}
                placeholder="e.g. Student experiencing severe breathing difficulty in classroom"
              />
            </div>
            <div className="med-field-full">
              <button type="submit" className="med-btn med-btn-danger" disabled={busy || !isUuid(studentId) || emergencyReason.trim().length < 10}>
                <KeyRound size={15} aria-hidden />
                Request 30-Min Emergency Access
              </button>
            </div>
          </form>

          {card ? (
            <div className="med-alert-card">
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <div>
                  <strong className="med-display" style={{ fontSize: "1.05rem" }}>{card.student_name}</strong>
                  <div style={{ fontSize: "0.8rem", color: "var(--med-muted)" }}>Blood Group: {card.blood_group ?? "unknown"}</div>
                </div>
                {emergencyGrant ? (
                  <MedBadge tone={isWindowActive(emergencyGrant.expires_at) ? "coral" : "neutral"}>
                    <Clock size={12} aria-hidden />
                    {isWindowActive(emergencyGrant.expires_at)
                      ? `${remainingMinutesUntil(emergencyGrant.expires_at)}m remaining`
                      : "Expired"}
                  </MedBadge>
                ) : null}
              </div>
              {card.emergency_treatment_note ? (
                <MedBanner tone="danger" title="Emergency Instruction">{card.emergency_treatment_note}</MedBanner>
              ) : null}
              {(card.conditions ?? card.alerts ?? []).length === 0 ? (
                <div style={{ fontSize: "0.84rem", color: "var(--med-muted)" }}>No critical allergy alerts on file.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  {(card.conditions ?? card.alerts ?? []).map((a, idx) => (
                    <div key={idx} style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center", fontSize: "0.85rem" }}>
                      <MedBadge tone={severityTone(a.severity)}>{a.severity.replace("_", " ")}</MedBadge>
                      <strong>{a.name}</strong>
                      {a.action_plan ? <span style={{ color: "var(--med-muted)" }}>— {a.action_plan}</span> : null}
                    </div>
                  ))}
                </div>
              )}
              {card.contacts && card.contacts.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                  <div className="med-label">Emergency Contacts</div>
                  {card.contacts.map((ct) => (
                    <div key={ct.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem" }}>
                      <span>#{ct.priority} {ct.name} ({ct.relationship ?? "Guardian"})</span>
                      <span className="med-tabular" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600 }}>
                        <PhoneCall size={13} aria-hidden /> {ct.phone}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <div className="med-grid-2">
          <section className="med-card">
            <h2 className="med-card-title med-display">
              <AlertTriangle size={17} style={{ color: "var(--med-amber)" }} aria-hidden />
              Report Injury or Illness Incident
            </h2>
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
                    idempotency_key: generateIdempotencyKey("t-inc"),
                  });
                  setNotice(`Incident ${res.incident_no} submitted to medical staff.`);
                  setIncDesc("");
                  setIncLocation("");
                  await loadMine();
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
                <label className="med-label">Location</label>
                <input className="med-input" value={incLocation} onChange={(e) => setIncLocation(e.target.value)} placeholder="Classroom / Sports Field" />
              </div>
              <div className="med-field med-field-full">
                <label className="med-label">Description</label>
                <textarea className="med-textarea" value={incDesc} onChange={(e) => setIncDesc(e.target.value)} required />
              </div>
              <div className="med-field-full">
                <button type="submit" className="med-btn med-btn-primary" disabled={busy || !incDesc.trim()}>
                  Submit Incident
                </button>
              </div>
            </form>

            <h3 className="med-label" style={{ marginTop: "0.75rem" }}>My Reported Incidents ({myIncidents.length})</h3>
            {myIncidents.length === 0 ? (
              <MedEmptyState title="No incidents reported by you" description="Status of incidents you report appears here." />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Incident #</th>
                      <th>Severity</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myIncidents.map((inc) => (
                      <tr key={inc.id}>
                        <td className="med-tabular">{inc.incident_no}</td>
                        <td><MedBadge tone={severityTone(inc.severity)}>{inc.severity}</MedBadge></td>
                        <td><MedBadge tone={inc.status === "closed" ? "teal" : "amber"}>{inc.status}</MedBadge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="med-card">
            <h2 className="med-card-title med-display">
              <HeartHandshake size={17} style={{ color: "var(--med-navy)" }} aria-hidden />
              Submit Confidential Welfare Referral
            </h2>
            <p className="med-card-desc">
              Referrals go directly to counsellors or safeguarding officers. You will see receipt status only—never confidential case notes.
            </p>
            <form
              className="med-form-grid"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!isUuid(refStudentId)) {
                  setError(new Error("Enter a valid Student UUID."));
                  return;
                }
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const res = await medicalApi.welfare.refer({
                    student_id: refStudentId.trim(),
                    route: refRoute,
                    reason: refReason.trim(),
                  });
                  setNotice(`Referral ${res.referral_no} submitted securely.`);
                  setRefReason("");
                  await loadMine();
                } catch (err) {
                  setError(err);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="med-field med-field-full">
                <label className="med-label">Student UUID</label>
                <input className="med-input med-tabular" value={refStudentId} onChange={(e) => setRefStudentId(e.target.value)} required />
              </div>
              <div className="med-field med-field-full">
                <label className="med-label">Route</label>
                <select className="med-select" value={refRoute} onChange={(e) => setRefRoute(e.target.value as typeof refRoute)}>
                  <option value="counselling">Counselling</option>
                  <option value="safeguarding">Safeguarding (Urgent)</option>
                </select>
              </div>
              <div className="med-field med-field-full">
                <label className="med-label">Reason (min 10 chars)</label>
                <textarea className="med-textarea" value={refReason} onChange={(e) => setRefReason(e.target.value)} required minLength={10} />
              </div>
              <div className="med-field-full">
                <button type="submit" className="med-btn med-btn-secondary" disabled={busy || refReason.trim().length < 10}>
                  Submit Referral
                </button>
              </div>
            </form>

            <h3 className="med-label" style={{ marginTop: "0.75rem" }}>My Submitted Referrals ({myReferrals.length})</h3>
            {myReferrals.length === 0 ? (
              <MedEmptyState title="No referrals submitted" description="Receipt status for referrals you submit appears here." />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Referral #</th>
                      <th>Route</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myReferrals.map((r) => (
                      <tr key={r.id}>
                        <td className="med-tabular">{r.referral_no}</td>
                        <td><MedBadge tone={r.route === "safeguarding" ? "coral" : "blue"}>{r.route}</MedBadge></td>
                        <td><MedBadge tone={severityTone(r.status)}>{r.status}</MedBadge></td>
                        <td className="med-tabular">{formatMedicalDateTime(r.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </PortalShell>
  );
}

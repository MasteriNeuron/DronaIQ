"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  FileHeart,
  Pill,
  ShieldCheck,
  Syringe,
} from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { fetchParentDashboard } from "../api";
import type { ParentChildOverview } from "../types";
import {
  medicalApi,
  type ParentNotice,
  type ParentStudentMedicalView,
} from "@/app/admin/(console)/medical/_lib/api";
import {
  formatMedicalDate,
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "@/app/admin/(console)/medical/_components/MedicalUI";
import "@/app/admin/(console)/medical/_styles/medical.css";

const CONSENT_KINDS = [
  "medication_administration",
  "emergency_treatment",
  "data_sharing",
  "screening",
  "counselling",
] as const;

export function ParentMedicalClient({
  schoolName,
  userEmail,
}: {
  schoolName: string | null;
  userEmail: string | null;
}) {
  const [children, setChildren] = useState<ParentChildOverview[]>([]);
  const [selectedChildId, setSelectedChildId] = useState("");
  const [medicalView, setMedicalView] = useState<ParentStudentMedicalView | null>(null);
  const [notices, setNotices] = useState<ParentNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [consentKind, setConsentKind] = useState<(typeof CONSENT_KINDS)[number]>("medication_administration");
  const [consentAction, setConsentAction] = useState<"grant" | "revoke">("grant");
  const [consentScope, setConsentScope] = useState("");
  const [consentValidTo, setConsentValidTo] = useState("");

  const loadChildMedical = useCallback(async (childId: string) => {
    if (!childId) return;
    setError(null);
    try {
      const view = await medicalApi.parent.studentView(childId);
      setMedicalView(view);
    } catch (err) {
      setMedicalView(null);
      setError(err);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setError(null);
    const [dashRes, noticesRes] = await Promise.allSettled([
      fetchParentDashboard(),
      medicalApi.parent.notices(),
    ]);
    if (noticesRes.status === "fulfilled") {
      setNotices(noticesRes.value.items ?? []);
    }
    if (dashRes.status === "fulfilled") {
      const list = dashRes.value.children ?? [];
      setChildren(list);
      const nextId = selectedChildId || list[0]?.student_id || "";
      setSelectedChildId(nextId);
      if (nextId) {
        await loadChildMedical(nextId);
      }
    } else if (noticesRes.status === "rejected") {
      setError(noticesRes.reason);
    }
    setLoading(false);
  }, [selectedChildId, loadChildMedical]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [dashRes, noticesRes] = await Promise.allSettled([
        fetchParentDashboard(),
        medicalApi.parent.notices(),
      ]);
      if (!active) return;
      if (noticesRes.status === "fulfilled") {
        setNotices(noticesRes.value.items ?? []);
      }
      if (dashRes.status === "fulfilled") {
        const list = dashRes.value.children ?? [];
        setChildren(list);
        const firstId = list[0]?.student_id ?? "";
        setSelectedChildId(firstId);
        if (firstId) {
          try {
            const view = await medicalApi.parent.studentView(firstId);
            if (active) setMedicalView(view);
          } catch (err) {
            if (active) setError(err);
          }
        }
      } else if (noticesRes.status === "rejected") {
        setError(noticesRes.reason);
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleAck = async (noticeId: string) => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await medicalApi.parent.ackNotice(noticeId);
      setStatusMsg("Medical notice acknowledged.");
      const res = await medicalApi.parent.notices();
      setNotices(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleConsentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChildId) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await medicalApi.parent.consent(selectedChildId, {
        kind: consentKind,
        action: consentAction,
        scope: consentScope.trim() || undefined,
        valid_to: consentValidTo || undefined,
      });
      setStatusMsg(
        consentAction === "grant"
          ? `Consent granted for ${consentKind.replace(/_/g, " ")}.`
          : `Consent withdrawn for ${consentKind.replace(/_/g, " ")}.`,
      );
      setConsentScope("");
      await loadChildMedical(selectedChildId);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PortalShell
      roleLabel="Parent Portal"
      workspaceTitle="Student Health & Medical"
      schoolName={schoolName}
      userLabel={userEmail}
      navGroups={PARENT_NAV}
      homeHref="/portal/parent"
      headerSlot={<WorkspaceSwitcher activeWorkspace="parent" role="parent" schoolName={schoolName} />}
      onRefresh={() => {
        setLoading(true);
        void loadAll();
      }}
      isRefreshing={loading}
    >
      <div className="med-shell">
        <section className="med-hero">
          <div className="med-hero-top">
            <div>
              <span className="med-eyebrow">
                <FileHeart size={13} aria-hidden />
                Family Health Summary
              </span>
              <h1 className="med-hero-title med-display">Child Medical Profile, Notices &amp; Consents</h1>
              <p className="med-hero-subtitle">
                Review your child&apos;s allergies, active school medications, immunizations, and recent clinic visits,
                acknowledge school health notices, and manage your guardian consents.
              </p>
            </div>
            <div className="med-hero-actions">
              <MedPrivacyPill label="Verified Guardian Access" />
            </div>
          </div>
        </section>

        {children.length > 1 ? (
          <div className="med-card" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <span className="med-label">Select Child</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
              {children.map((ch) => (
                <button
                  key={ch.student_id}
                  type="button"
                  className={selectedChildId === ch.student_id ? "med-btn med-btn-primary med-btn-sm" : "med-btn med-btn-secondary med-btn-sm"}
                  onClick={() => {
                    setSelectedChildId(ch.student_id);
                    void loadChildMedical(ch.student_id);
                  }}
                >
                  {ch.full_name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {statusMsg ? <MedBanner tone="success">{statusMsg}</MedBanner> : null}
        {error ? <MedErrorNotice error={error} onRetry={() => void loadAll()} /> : null}

        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <BellRing size={18} style={{ color: "var(--med-amber)" }} aria-hidden />
                School Medical Notices ({notices.length})
              </h2>
              <p className="med-card-desc">Clinic visit summaries, incident alerts, screening follow-ups, and emergency access notifications.</p>
            </div>
          </div>
          {notices.length === 0 ? (
            <MedEmptyState
              icon={<BellRing size={24} />}
              title="No medical notices"
              description="Whenever the school clinic or staff sends a health notice for your child, it will appear here for acknowledgement."
            />
          ) : (
            <div className="med-table-wrap">
              <table className="med-table">
                <thead>
                  <tr>
                    <th>Notice</th>
                    <th>Urgency</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {notices.map((n) => (
                    <tr key={n.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{n.title ?? n.kind ?? "Medical Notice"}</div>
                        {n.body ? <div style={{ fontSize: "0.82rem", color: "var(--med-muted)" }}>{n.body}</div> : null}
                        <div style={{ fontSize: "0.73rem", color: "var(--med-muted)", marginTop: 2 }}>
                          {formatMedicalDateTime(n.created_at ?? n.delivered_at)}
                        </div>
                      </td>
                      <td>
                        <MedBadge tone={severityTone(n.urgency)}>{n.urgency ?? "info"}</MedBadge>
                      </td>
                      <td>
                        <MedBadge tone={n.status === "acknowledged" ? "teal" : "amber"}>{n.status}</MedBadge>
                      </td>
                      <td>
                        {n.status !== "acknowledged" ? (
                          <button type="button" className="med-btn med-btn-primary med-btn-sm" disabled={busy} onClick={() => void handleAck(n.id)}>
                            <CheckCircle2 size={14} aria-hidden />
                            Acknowledge
                          </button>
                        ) : (
                          <span style={{ fontSize: "0.78rem", color: "var(--med-muted)" }}>Acknowledged</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {medicalView ? (
          <div className="med-grid-2">
            <section className="med-card">
              <div className="med-card-header">
                <div>
                  <h2 className="med-card-title med-display">
                    <AlertTriangle size={18} style={{ color: "var(--med-coral)" }} aria-hidden />
                    Health Summary &amp; Allergies
                  </h2>
                  <p className="med-card-desc">
                    Blood Group: <strong>{medicalView.blood_group ?? "unknown"}</strong>
                    {medicalView.height_cm ? ` · Height: ${medicalView.height_cm} cm` : ""}
                    {medicalView.weight_kg ? ` · Weight: ${medicalView.weight_kg} kg` : ""}
                  </p>
                </div>
              </div>

              {medicalView.conditions.length === 0 ? (
                <MedBanner tone="info">No active allergies or medical conditions listed.</MedBanner>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                  {medicalView.conditions.map((c) => (
                    <div key={c.id} style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", alignItems: "center", fontSize: "0.85rem" }}>
                      <MedBadge tone={severityTone(c.severity)}>{c.severity.replace("_", " ")}</MedBadge>
                      <strong>{c.name}</strong>
                      <span style={{ color: "var(--med-muted)" }}>({c.kind})</span>
                    </div>
                  ))}
                </div>
              )}

              <h3 className="med-card-title med-display" style={{ marginTop: "0.5rem" }}>
                <Pill size={16} aria-hidden />
                Active School Medications
              </h3>
              {medicalView.medications.length === 0 ? (
                <div style={{ fontSize: "0.84rem", color: "var(--med-muted)" }}>No active school medication orders.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.85rem" }}>
                  {medicalView.medications.map((m) => (
                    <li key={m.id}>
                      <strong>{m.name}</strong> — {m.dose} ({m.route}, {m.frequency})
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="med-card-title med-display" style={{ marginTop: "0.5rem" }}>
                <Syringe size={16} aria-hidden />
                Immunizations &amp; Recent Clinic Visits
              </h3>
              {medicalView.immunizations.length > 0 ? (
                <div className="med-table-wrap">
                  <table className="med-table">
                    <thead>
                      <tr>
                        <th>Vaccine</th>
                        <th>Dose</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {medicalView.immunizations.map((i, idx) => (
                        <tr key={`${i.vaccine}-${idx}`}>
                          <td>{i.vaccine}</td>
                          <td className="med-tabular">#{i.dose_no}</td>
                          <td>
                            <MedBadge tone={severityTone(i.status)}>{i.status}</MedBadge>
                          </td>
                          <td className="med-tabular">{formatMedicalDate(i.given_on ?? i.due_on)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ fontSize: "0.84rem", color: "var(--med-muted)" }}>No immunization records listed yet.</div>
              )}

              {medicalView.recent_visits.length > 0 ? (
                <div className="med-table-wrap">
                  <table className="med-table">
                    <thead>
                      <tr>
                        <th>Visit #</th>
                        <th>Date</th>
                        <th>Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {medicalView.recent_visits.map((v) => (
                        <tr key={v.visit_no}>
                          <td className="med-tabular" style={{ fontWeight: 600 }}>{v.visit_no}</td>
                          <td className="med-tabular">{formatMedicalDateTime(v.visited_at)}</td>
                          <td>{v.outcome ? v.outcome.replace(/_/g, " ") : "In progress"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>

            <section className="med-card">
              <div className="med-card-header">
                <div>
                  <h2 className="med-card-title med-display">
                    <ShieldCheck size={18} style={{ color: "var(--med-teal)" }} aria-hidden />
                    Guardian Consents
                  </h2>
                  <p className="med-card-desc">Give or withdraw your consent for school medication, emergency treatment, screening, or counselling.</p>
                </div>
              </div>

              {medicalView.consents.length === 0 ? (
                <MedBanner tone="info">No guardian consents recorded under your account yet.</MedBanner>
              ) : (
                <div className="med-table-wrap">
                  <table className="med-table">
                    <thead>
                      <tr>
                        <th>Consent</th>
                        <th>Status</th>
                        <th>Valid To</th>
                      </tr>
                    </thead>
                    <tbody>
                      {medicalView.consents.map((k) => (
                        <tr key={k.id}>
                          <td style={{ fontWeight: 600 }}>{k.kind.replace(/_/g, " ")}</td>
                          <td>
                            <MedBadge tone={k.status === "active" ? "teal" : "neutral"}>{k.status}</MedBadge>
                          </td>
                          <td className="med-tabular">{formatMedicalDate(k.valid_to)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <form className="med-form-grid" onSubmit={handleConsentSubmit}>
                <div className="med-field">
                  <label className="med-label">Consent Kind</label>
                  <select className="med-select" value={consentKind} onChange={(e) => setConsentKind(e.target.value as typeof consentKind)}>
                    {CONSENT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="med-field">
                  <label className="med-label">Action</label>
                  <select className="med-select" value={consentAction} onChange={(e) => setConsentAction(e.target.value as "grant" | "revoke")}>
                    <option value="grant">Grant Consent</option>
                    <option value="revoke">Withdraw Consent</option>
                  </select>
                </div>
                <div className="med-field">
                  <label className="med-label">Scope (optional)</label>
                  <input className="med-input" value={consentScope} onChange={(e) => setConsentScope(e.target.value)} placeholder="e.g. School clinic / field trip" />
                </div>
                <div className="med-field">
                  <label className="med-label">Valid Until (optional)</label>
                  <input className="med-input" type="date" value={consentValidTo} onChange={(e) => setConsentValidTo(e.target.value)} />
                </div>
                <div className="med-field-full">
                  <button type="submit" className="med-btn med-btn-primary" disabled={busy}>
                    Save Consent Preference
                  </button>
                </div>
              </form>
            </section>
          </div>
        ) : null}
      </div>
    </PortalShell>
  );
}

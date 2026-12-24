"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import "../../admin/(console)/student-support/support.css";
import {
  CONSENT_PURPOSES,
  formatDateTime,
  formatLabel,
  m34SupportApi,
  M34ApiError,
  type ConsentPurpose,
  type GuardianViewPayload,
} from "../../admin/(console)/student-support/_lib/api";

const PURPOSE_DESCRIPTIONS: Record<ConsentPurpose, string> = {
  plan_participation: "Participation in designing and reviewing your child's Individual Support Plan.",
  share_with_teachers: "Sharing classroom teaching strategies and approved accommodations with assigned teachers.",
  assessment_documents: "Linking and reviewing permitted support assessment documents.",
  progress_updates: "Viewing staff-shared learning goals and progress updates in this Guardian Portal.",
};

export default function GuardianStudentSupportPortalPage() {
  const searchParams = useSearchParams();
  const [studentId, setStudentId] = useState(searchParams?.get("studentId") || "");
  const [activeStudentId, setActiveStudentId] = useState(searchParams?.get("studentId") || "");
  const [view, setView] = useState<GuardianViewPayload | null>(null);
  const [noteByPurpose, setNoteByPurpose] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyPurpose, setBusyPurpose] = useState<ConsentPurpose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadView = useCallback(async (sid: string) => {
    if (!sid.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const data = await m34SupportApi.guardianView(sid.trim());
      setView(data);
      setActiveStudentId(sid.trim());
    } catch (e) {
      setView(null);
      setError(
        e instanceof M34ApiError && e.status === 404
          ? "No active support profile found for this student within your verified M4 guardian link."
          : e instanceof M34ApiError
            ? e.message
            : "Unable to load guardian support view.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = searchParams?.get("studentId");
    if (!initial) return;
    const timer = setTimeout(() => {
      void loadView(initial);
    }, 0);
    return () => clearTimeout(timer);
  }, [searchParams, loadView]);

  async function toggleConsent(purpose: ConsentPurpose, granted: boolean) {
    if (!activeStudentId) return;
    setBusyPurpose(purpose);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.guardianConsent(activeStudentId, {
        purpose,
        granted,
        note: (noteByPurpose[purpose] || "").trim() || undefined,
      });
      setNotice(
        granted
          ? `Consent granted for ${formatLabel(purpose)}.`
          : `Consent withdrawn for ${formatLabel(purpose)}. Every grant and withdrawal is recorded in the append-only consent ledger.`,
      );
      await loadView(activeStudentId);
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Unable to record consent decision.");
    } finally {
      setBusyPurpose(null);
    }
  }

  const consentState = new Map((view?.consents ?? []).map((c) => [c.purpose, c.granted]));

  return (
    <div className="sup-shell" style={{ maxWidth: "1020px", margin: "0 auto", padding: "1.5rem 1rem" }}>
      <div className="sup-stack">
        <header className="sup-hero">
          <div>
            <div className="sup-hero-eyebrow">Module 34 · Guardian Participation Portal</div>
            <h1 className="sup-hero-title">Student Support &amp; Guardian Consent</h1>
            <p className="sup-hero-sub">
              Manage purpose-specific support consents, view invited support meetings, and follow staff-shared progress updates while your <code className="sup-mono">progress_updates</code> consent remains active.
            </p>
          </div>
          <div className="sup-hero-actions">
            <Link href="/portal/safeguarding/report" className="sup-btn sup-btn-gold">
              Raise Confidential Concern
            </Link>
          </div>
        </header>

        <div className="sup-banner sup-banner-info">
          <strong>Privacy &amp; Consent Guarantee:</strong> A guardian relationship is never treated as automatic consent. Support progress and goals are displayed only while your <code className="sup-mono">progress_updates</code> consent is active, and only for items marked guardian-visible. Student accounts have no M34 support write path. No safeguarding records ever appear in this portal.
        </div>

        {error ? (
          <div role="alert" className="sup-banner sup-banner-error">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div role="status" className="sup-banner sup-banner-success">
            {notice}
          </div>
        ) : null}

        <section className="sup-card">
          <div className="sup-card-header">
            <div>
              <h2 className="sup-card-title">Select Your Linked Child</h2>
              <p className="sup-card-sub">Verified against M4 guardian relationships and M19 family access.</p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadView(studentId);
            }}
            className="sup-row-actions"
          >
            <input
              required
              className="sup-input"
              style={{ maxWidth: "360px" }}
              placeholder="Student UUID (from your family profile)"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
            />
            <button type="submit" className="sup-btn sup-btn-primary" disabled={loading}>
              {loading ? "Loading…" : "Load Support View"}
            </button>
          </form>
        </section>

        {view ? (
          <>
            <section className="sup-card">
              <div className="sup-card-header">
                <div>
                  <h2 className="sup-card-title">Purpose-Specific Consents (Append-Only)</h2>
                  <p className="sup-card-sub">
                    Grant or withdraw consent per purpose at any time. Withdrawing <code className="sup-mono">progress_updates</code> immediately hides shared goals and progress.
                  </p>
                </div>
              </div>
              <div className="sup-grid-2">
                {CONSENT_PURPOSES.map((purpose) => {
                  const granted = consentState.get(purpose) ?? false;
                  return (
                    <div key={purpose} className="sup-kpi" style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                        <strong style={{ fontSize: "0.9rem", color: "#10243D" }}>{formatLabel(purpose)}</strong>
                        <span className={`sup-badge ${granted ? "sup-badge-green" : "sup-badge-slate"}`}>
                          {granted ? "Active Consent" : "Not Granted"}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: "0.78rem", color: "#52627a" }}>
                        {PURPOSE_DESCRIPTIONS[purpose]}
                      </p>
                      <input
                        className="sup-input"
                        placeholder="Optional response note…"
                        maxLength={300}
                        value={noteByPurpose[purpose] || ""}
                        onChange={(e) =>
                          setNoteByPurpose((prev) => ({ ...prev, [purpose]: e.target.value }))
                        }
                      />
                      <div className="sup-row-actions">
                        <button
                          type="button"
                          className="sup-btn sup-btn-primary sup-btn-sm"
                          disabled={busyPurpose === purpose || granted}
                          onClick={() => void toggleConsent(purpose, true)}
                        >
                          Grant Consent
                        </button>
                        <button
                          type="button"
                          className="sup-btn sup-btn-outline sup-btn-sm"
                          disabled={busyPurpose === purpose || !granted}
                          onClick={() => void toggleConsent(purpose, false)}
                        >
                          Withdraw Consent
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="sup-card">
              <div className="sup-card-header">
                <div>
                  <h2 className="sup-card-title">Guardian-Visible Support Goals &amp; Progress</h2>
                  <p className="sup-card-sub">
                    {view.progress_updates_consent
                      ? `Approved plan: ${view.has_plan ? "Yes" : "No"} · Next review: ${view.review_date || "Not scheduled"}`
                      : "Consent required to view support goals and progress updates."}
                  </p>
                </div>
              </div>

              {!view.progress_updates_consent ? (
                <div className="sup-banner sup-banner-gold">
                  <strong>Consent Required:</strong> Your <code className="sup-mono">progress_updates</code> consent is currently inactive. Grant consent above to view guardian-visible goals and progress updates for your child&apos;s approved support plan.
                </div>
              ) : (
                <div className="sup-stack">
                  <div>
                    <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.92rem" }}>Shared Plan Goals ({view.goals.length})</h3>
                    {view.goals.length === 0 ? (
                      <div className="sup-empty">No guardian-visible plan goals are published on the current approved plan.</div>
                    ) : (
                      <table className="sup-table">
                        <thead>
                          <tr>
                            <th>Kind</th>
                            <th>Goal / Statement</th>
                            <th>Measure</th>
                          </tr>
                        </thead>
                        <tbody>
                          {view.goals.map((g) => (
                            <tr key={g.id}>
                              <td>
                                <span className="sup-badge sup-badge-navy">{formatLabel(g.kind)}</span>
                              </td>
                              <td>{g.body}</td>
                              <td>{g.measure || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div>
                    <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.92rem" }}>Shared Progress Updates ({view.progress.length})</h3>
                    {view.progress.length === 0 ? (
                      <div className="sup-empty">No guardian-visible progress updates have been recorded yet.</div>
                    ) : (
                      <table className="sup-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Rating</th>
                            <th>Update</th>
                          </tr>
                        </thead>
                        <tbody>
                          {view.progress.map((p, i) => (
                            <tr key={i}>
                              <td className="sup-tabular">{p.recorded_on}</td>
                              <td>{p.rating ? formatLabel(p.rating) : "—"}</td>
                              <td>{p.note}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="sup-card">
              <div className="sup-card-header">
                <div>
                  <h2 className="sup-card-title">Invited Support Meetings ({view.meetings.length})</h2>
                  <p className="sup-card-sub">Upcoming scheduled support meetings to which guardians are invited.</p>
                </div>
              </div>
              {view.meetings.length === 0 ? (
                <div className="sup-empty">No upcoming guardian-invited support meetings are scheduled.</div>
              ) : (
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Scheduled Date &amp; Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.meetings.map((m) => (
                      <tr key={m.id}>
                        <td className="sup-tabular">{formatDateTime(m.scheduled_at)}</td>
                        <td>
                          <span className="sup-badge sup-badge-green">{formatLabel(m.status)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

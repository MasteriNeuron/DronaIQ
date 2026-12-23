"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  FileHeart,
  HeartHandshake,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  Siren,
  Stethoscope,
  Syringe,
  Wrench,
} from "lucide-react";
import { medicalApi, type HealthAlertStudent, type MedicalDashboardData } from "./_lib/api";
import {
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedKpiCard,
  MedPrivacyPill,
  severityTone,
} from "./_components/MedicalUI";

export function MedicalOverviewConsole() {
  const [dashboard, setDashboard] = useState<MedicalDashboardData | null>(null);
  const [alerts, setAlerts] = useState<HealthAlertStudent[]>([]);
  const [alertsRestricted, setAlertsRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [maintBusy, setMaintBusy] = useState(false);
  const [maintMsg, setMaintMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setError(null);
    setAlertsRestricted(false);
    try {
      const [dashRes, alertsRes] = await Promise.allSettled([
        medicalApi.dashboard(),
        medicalApi.alerts({ limit: 25 }),
      ]);
      if (dashRes.status === "fulfilled") {
        setDashboard(dashRes.value);
      } else {
        setError(dashRes.reason);
      }
      if (alertsRes.status === "fulfilled") {
        setAlerts(alertsRes.value.items ?? []);
      } else {
        setAlertsRestricted(true);
        setAlerts([]);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [dashRes, alertsRes] = await Promise.allSettled([
          medicalApi.dashboard(),
          medicalApi.alerts({ limit: 25 }),
        ]);
        if (!active) return;
        if (dashRes.status === "fulfilled") {
          setDashboard(dashRes.value);
          setError(null);
        } else {
          setError(dashRes.reason);
        }
        if (alertsRes.status === "fulfilled") {
          setAlerts(alertsRes.value.items ?? []);
          setAlertsRestricted(false);
        } else {
          setAlertsRestricted(true);
        }
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleMaintenance = async () => {
    setMaintBusy(true);
    setMaintMsg(null);
    setError(null);
    try {
      const res = await medicalApi.maintenance();
      if (!res.ran) {
        setMaintMsg(`Daily maintenance already ran today (${res.reason ?? "idempotent check"}).`);
      } else {
        setMaintMsg(
          `Daily maintenance completed: ${res.expired_batches ?? 0} expired batch(es) removed, ${res.immunizations_marked_overdue ?? 0} immunization(s) marked overdue, ${res.followup_reminders ?? 0} welfare follow-up reminder(s) sent.`,
        );
        await loadOverview();
      }
    } catch (err) {
      setError(err);
    } finally {
      setMaintBusy(false);
    }
  };

  const med = dashboard?.medical;
  const wel = dashboard?.welfare;

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <Activity size={13} aria-hidden />
              M22 Clinical &amp; Student Welfare Command
            </span>
            <h1 className="med-hero-title med-display">Medical Care, Emergency Readiness &amp; Welfare</h1>
            <p className="med-hero-subtitle">
              Role-scoped clinical workspace for student health profiles, infirmary visits, medication safety,
              emergency alert cards, confidential counselling, and safeguarding governance.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="Zero-Trust Role Scope · Audited" />
            <button
              type="button"
              className="med-btn med-btn-ghost"
              onClick={() => {
                setLoading(true);
                void loadOverview();
              }}
              disabled={loading}
            >
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
            <button
              type="button"
              className="med-btn med-btn-gold"
              onClick={() => void handleMaintenance()}
              disabled={maintBusy}
              title="Principals can trigger daily expiry scan, overdue immunization updates, and welfare follow-up reminders"
            >
              <Wrench size={15} aria-hidden />
              {maintBusy ? "Running…" : "Daily Maintenance"}
            </button>
          </div>
        </div>
      </section>

      {maintMsg ? <MedBanner tone="success">{maintMsg}</MedBanner> : null}
      {error ? <MedErrorNotice error={error} onRetry={() => void loadOverview()} /> : null}

      {loading ? (
        <div className="med-kpi-grid" aria-busy="true">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="med-skeleton" style={{ height: 108 }} />
          ))}
        </div>
      ) : null}

      {!loading && med ? (
        <section aria-label="Clinical operations KPIs">
          <div className="med-kpi-grid">
            <MedKpiCard
              label="Clinic Visits Today"
              value={med.visits_today}
              hint={`${med.open_visits} currently open in infirmary`}
              icon={<Stethoscope size={17} />}
              tone="teal"
            />
            <MedKpiCard
              label="Open Incidents"
              value={med.open_incidents}
              hint={`${med.serious_incidents_30d} serious/critical in 30d`}
              icon={<Siren size={17} />}
              tone={med.open_incidents > 0 ? "coral" : "navy"}
            />
            <MedKpiCard
              label="Active Health Alerts"
              value={med.students_with_alerts}
              hint="Students with critical allergy/condition flags"
              icon={<AlertTriangle size={17} />}
              tone={med.students_with_alerts > 0 ? "amber" : "teal"}
            />
            <MedKpiCard
              label="Immunizations Overdue"
              value={med.immunizations_overdue}
              hint={`${med.screening_followups_due} screening follow-ups due`}
              icon={<Syringe size={17} />}
              tone={med.immunizations_overdue > 0 ? "amber" : "teal"}
            />
            <MedKpiCard
              label="Batches Expiring (30d)"
              value={med.batches_expiring_30d}
              hint="Review infirmary stock & expiry scan"
              icon={<PackageOpen size={17} />}
              tone={med.batches_expiring_30d > 0 ? "amber" : "navy"}
            />
            <MedKpiCard
              label="Emergency Accesses (7d)"
              value={med.emergency_accesses_7d}
              hint="Every 30-min access is audited"
              icon={<ShieldCheck size={17} />}
              tone={med.emergency_accesses_7d > 0 ? "blue" : "navy"}
            />
          </div>
        </section>
      ) : null}

      {!loading && wel ? (
        <section aria-label="Welfare and safeguarding KPIs" className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <HeartHandshake size={18} aria-hidden />
                Student Welfare &amp; Safeguarding Snapshot
              </h2>
              <p className="med-card-desc">
                Counts reflect only the counselling or safeguarding queues authorized for your designation.
              </p>
            </div>
            <Link href="/admin/medical/welfare" className="med-btn med-btn-secondary med-btn-sm">
              Open Welfare Workspace
              <ArrowRight size={14} aria-hidden />
            </Link>
          </div>
          <div className="med-kpi-grid">
            <MedKpiCard label="Open Welfare Cases" value={wel.open_cases} tone="navy" icon={<HeartHandshake size={17} />} />
            <MedKpiCard label="Referrals Waiting" value={wel.referrals_waiting} tone={wel.referrals_waiting > 0 ? "amber" : "teal"} icon={<AlertTriangle size={17} />} />
            <MedKpiCard label="Follow-ups Due" value={wel.followups_due} tone={wel.followups_due > 0 ? "coral" : "teal"} icon={<CalendarClock size={17} />} />
          </div>
        </section>
      ) : null}

      <div className="med-grid-2">
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                <AlertTriangle size={18} style={{ color: "var(--med-coral)" }} aria-hidden />
                Active Severe Allergies &amp; Health Alerts
              </h2>
              <p className="med-card-desc">
                Students flagged with active clinical alerts and emergency action plans in your campus scope.
              </p>
            </div>
            <Link href="/admin/medical/students" className="med-btn med-btn-secondary med-btn-sm">
              Inspect Student Profile
            </Link>
          </div>

          {alertsRestricted ? (
            <MedBanner tone="info">
              Clinical health alerts are visible only to designated medical staff and school leadership.
            </MedBanner>
          ) : alerts.length === 0 ? (
            <MedEmptyState
              icon={<FileHeart size={28} />}
              title="No active clinical alerts"
              description="Students marked with high-priority allergies or chronic conditions will appear here automatically."
            />
          ) : (
            <div className="med-table-wrap">
              <table className="med-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Condition / Allergy</th>
                    <th>Action Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.map((row) => (
                    <tr key={row.student_id}>
                      <td>
                        <div style={{ fontWeight: 600, color: "var(--med-navy)" }}>{row.student_name}</div>
                        <Link
                          href={`/admin/medical/students?student_id=${encodeURIComponent(row.student_id)}`}
                          style={{ fontSize: "0.75rem", color: "var(--med-blue)", textDecoration: "none" }}
                        >
                          Open profile →
                        </Link>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                          {row.alerts.map((a, idx) => (
                            <div key={`${row.student_id}-${idx}`} style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
                              <MedBadge tone={severityTone(a.severity)}>{a.severity.replace("_", " ")}</MedBadge>
                              <span style={{ fontWeight: 600 }}>{a.name}</span>
                              <span style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>({a.kind})</span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td style={{ fontSize: "0.82rem", color: "var(--med-muted)" }}>
                        {row.alerts
                          .map((a) => a.action_plan)
                          .filter(Boolean)
                          .join(" · ") || "See emergency card"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">Clinical &amp; Welfare Workspaces</h2>
              <p className="med-card-desc">
                Jump directly into specialized workflows. Backend role and campus rules govern every screen.
              </p>
            </div>
          </div>
          <div style={{ display: "grid", gap: "0.75rem" }}>
            {[
              {
                href: "/admin/medical/students",
                title: "Student Medical Profiles & Medications",
                desc: "Versioned health profiles, allergies, consents, medication orders, dose history, immunizations, screenings, M25 documents, and disclosures.",
                icon: FileHeart,
              },
              {
                href: "/admin/medical/clinic",
                title: "Infirmary Visits & Medical Inventory",
                desc: "Log clinic visits with vitals and parent notifications, manage supplies/batches, receive or dispense stock, and run expiry scans.",
                icon: Stethoscope,
              },
              {
                href: "/admin/medical/emergency",
                title: "Emergency Cards, Incidents & Break-Glass Access",
                desc: "Immediate alert cards, injury/illness reporting with append-only response timelines, and audited 30-minute emergency access.",
                icon: Siren,
              },
              {
                href: "/admin/medical/welfare",
                title: "Counselling & Safeguarding Cases",
                desc: "Referral queue, confidential case notes, follow-ups, counselling-to-safeguarding escalation, and strict note isolation.",
                icon: HeartHandshake,
              },
              {
                href: "/admin/medical/governance",
                title: "Principal Designations, Reports & Access Audit",
                desc: "Grant/revoke medical, counsellor, and safeguarding designations, inspect privacy-suppressed analytics (<5), and audit access logs.",
                icon: ShieldCheck,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.85rem",
                    padding: "0.9rem 1rem",
                    borderRadius: "0.85rem",
                    border: "1px solid rgba(16, 36, 61, 0.09)",
                    background: "var(--med-surface-warm)",
                    textDecoration: "none",
                    color: "inherit",
                  }}
                >
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: "0.7rem",
                      background: "rgba(16, 36, 61, 0.07)",
                      color: "var(--med-navy)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={18} aria-hidden />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: "var(--med-navy)", fontSize: "0.9rem" }}>{item.title}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--med-muted)", marginTop: 2, lineHeight: 1.45 }}>
                      {item.desc}
                    </div>
                  </div>
                  <ArrowRight size={16} style={{ color: "var(--med-gold)", marginTop: 4, flexShrink: 0 }} aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}

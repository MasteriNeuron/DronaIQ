"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  deriveM34Capabilities,
  formatDateTime,
  formatLabel,
  m34SupportApi,
  M34ApiError,
  shortId,
  toFormulaSafeCsv,
  type MyDuty,
  type SupportAuditRow,
  type SupportReport,
} from "../_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  KpiTile,
  NoticeBanner,
  SupportHero,
} from "../_components/SupportUI";

export default function SupportReportsAndAuditPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [campusId, setCampusId] = useState("");
  const [report, setReport] = useState<SupportReport | null>(null);
  const [auditRows, setAuditRows] = useState<SupportAuditRow[]>([]);
  const [studentFilter, setStudentFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await m34SupportApi.myDuties();
      setDuties(me);
      const caps = deriveM34Capabilities(me);
      const [repRes, audRes] = await Promise.allSettled([
        caps.canViewSupportReports ? m34SupportApi.report(campusId.trim() || undefined) : Promise.resolve(null),
        caps.canViewSupportAudit
          ? m34SupportApi.audit({ student_id: studentFilter.trim() || undefined, limit: 150 })
          : Promise.resolve([]),
      ]);
      setReport(repRes.status === "fulfilled" ? repRes.value : null);
      setAuditRows(audRes.status === "fulfilled" ? audRes.value : []);
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load support reports and audit.");
    } finally {
      setLoading(false);
    }
  }, [campusId, studentFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const caps = deriveM34Capabilities(duties);

  function exportAggregateCsv() {
    if (!report) return;
    const rows: Array<Array<string | number | null>> = [
      ["active_profiles", report.active_profiles],
      ["active_plans", report.active_plans],
      ["reviews_due", report.reviews_due],
      ["overdue_tasks", report.overdue_tasks],
      ["median_hours_to_referral_decision", report.median_hours_to_referral_decision ?? "<5"],
      ...Object.entries(report.accommodations_by_kind).map(([k, v]) => [`accommodation:${k}`, v]),
      ...Object.entries(report.referrals_by_status).map(([k, v]) => [`referral:${k}`, v]),
    ];
    const csv = toFormulaSafeCsv(["metric", "value"], rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dronaiq-m34-student-support-aggregates.csv";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Aggregate-only formula-safe CSV exported (preserves <5 suppression; contains zero narratives or student names).");
  }

  return (
    <div className="sup-stack">
      <SupportHero
        title="Student Support Reports & Audit"
        subtitle="Aggregated support-plan counts, referral metrics, and review deadlines. Any group under 5 is suppressed as '<5'. Viewing reports and audit logs is itself recorded."
        actions={
          report ? (
            <button type="button" className="sup-btn sup-btn-gold" onClick={exportAggregateCsv}>
              Export Aggregate CSV
            </button>
          ) : null
        }
      />

      <DutyChipBar duties={duties} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <GlassCard
        title="Aggregate Support Metrics"
        subtitle="Counts only — zero student names, zero narratives, zero safeguarding data."
        actions={
          <div className="sup-row-actions">
            <input
              className="sup-input"
              style={{ width: "220px" }}
              placeholder="Campus UUID (optional)"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
            />
            <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" onClick={() => void load()}>
              Refresh
            </button>
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading support aggregates…" />
        ) : !report ? (
          <EmptyState message="Support aggregate reports require the support_coordinator or support_auditor duty." />
        ) : (
          <div className="sup-stack">
            <div className="sup-kpi-grid">
              <KpiTile label="Active Profiles" value={report.active_profiles} />
              <KpiTile label="Active Approved Plans" value={report.active_plans} />
              <KpiTile label="Reviews Due" value={report.reviews_due} />
              <KpiTile label="Overdue Tasks" value={report.overdue_tasks} />
              <KpiTile
                label="Median Referral Decision (hrs)"
                value={report.median_hours_to_referral_decision ?? "<5 cases"}
              />
            </div>

            <div className="sup-grid-2">
              <div>
                <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>Approved Accommodations by Kind</h3>
                {Object.keys(report.accommodations_by_kind).length === 0 ? (
                  <EmptyState message="No approved accommodations in scope." />
                ) : (
                  <table className="sup-table">
                    <thead>
                      <tr>
                        <th>Kind</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(report.accommodations_by_kind).map(([k, v]) => (
                        <tr key={k}>
                          <td>{formatLabel(k)}</td>
                          <td className="sup-tabular">{String(v)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>Referrals by Status</h3>
                {Object.keys(report.referrals_by_status).length === 0 ? (
                  <EmptyState message="No referrals in scope." />
                ) : (
                  <table className="sup-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(report.referrals_by_status).map(([k, v]) => (
                        <tr key={k}>
                          <td>{formatLabel(k)}</td>
                          <td className="sup-tabular">{String(v)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </GlassCard>

      <GlassCard
        title="Immutable Support Access Audit Trail"
        subtitle="Restricted to the support_auditor duty. Shows who accessed what and when without exposing profile or plan content."
        actions={
          caps.canViewSupportAudit ? (
            <input
              className="sup-input"
              style={{ width: "220px" }}
              placeholder="Filter by Student UUID"
              value={studentFilter}
              onChange={(e) => setStudentFilter(e.target.value)}
            />
          ) : null
        }
      >
        {!caps.canViewSupportAudit ? (
          <EmptyState message="Support audit history is restricted to staff holding the support_auditor duty." />
        ) : auditRows.length === 0 ? (
          <EmptyState message="No support audit records match the current filter." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Occurred At</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Ref Type</th>
                  <th>Student</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((a) => (
                  <tr key={a.id}>
                    <td className="sup-tabular">{formatDateTime(a.occurred_at)}</td>
                    <td className="sup-mono">{a.action}</td>
                    <td className="sup-mono">{shortId(a.actor_user_id)}</td>
                    <td>{a.ref_type || "—"}</td>
                    <td className="sup-mono">{shortId(a.student_id)}</td>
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

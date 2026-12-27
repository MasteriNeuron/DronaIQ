"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatLabel,
  formatShortId,
  type CmpAdoption,
  type CmpCalendarEntry,
  type CmpDashboard,
  type CmpFramework,
  type CmpReportEnvelope,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  KpiCard,
  PageHero,
  StatusPill,
} from "./ComplianceUI";
import { istToday } from "@/lib/admin/format";

function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return istToday(d.getTime());
}

export function ComplianceDashboardClient() {
  const [dash, setDash] = useState<CmpDashboard | null>(null);
  const [frameworks, setFrameworks] = useState<CmpFramework[]>([]);
  const [adoptions, setAdoptions] = useState<CmpAdoption[]>([]);
  const [calendar, setCalendar] = useState<CmpCalendarEntry[]>([]);
  const [campusReport, setCampusReport] = useState<CmpReportEnvelope | null>(null);
  const [readinessReport, setReadinessReport] = useState<CmpReportEnvelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await cmpApi.dashboard();
      setDash(d);
      const caps = deriveCmpCapabilities(d.duties);
      const [fw, ad, cal, camp, read] = await Promise.all([
        caps.hasAnyDuty ? cmpApi.frameworks().catch(() => [] as CmpFramework[]) : Promise.resolve([] as CmpFramework[]),
        caps.hasAnyDuty ? cmpApi.adoptions().catch(() => [] as CmpAdoption[]) : Promise.resolve([] as CmpAdoption[]),
        cmpApi.calendar({ from: todayIso(-14), to: todayIso(45) }).catch(() => [] as CmpCalendarEntry[]),
        caps.canViewReports ? cmpApi.report({ kind: "campus_status" }).catch(() => null) : Promise.resolve(null),
        caps.canViewReports ? cmpApi.report({ kind: "readiness" }).catch(() => null) : Promise.resolve(null),
      ]);
      setFrameworks(fw);
      setAdoptions(ad);
      setCalendar(cal);
      setCampusReport(camp);
      setReadinessReport(read);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load accreditation dashboard.");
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

  const caps = deriveCmpCapabilities(dash?.duties);
  const totalOpenFindings = Object.values(dash?.open_findings ?? {}).reduce((a, b) => a + b, 0);
  const totalObligations = Object.values(dash?.obligations ?? {}).reduce((a, b) => a + b, 0);
  const activeFrameworks = frameworks.filter((f) => f.status === "active").length;
  const readinessRows = Array.isArray(readinessReport?.data)
    ? (readinessReport.data as Array<{
        adoption_id: string;
        framework: string;
        version: number;
        campus_id?: string | null;
        adoption_status: string;
        coverage?: { items?: number; covered?: number; coverage_pct?: number | null; mandatory_gaps?: number };
      }>)
    : [];
  const campusRows = Array.isArray(campusReport?.data)
    ? (campusReport.data as Array<{ campus_id?: string | null; level: string; status: string; count: number }>)
    : [];

  return (
    <div className="cmp-stack">
      <PageHero
        title="Accreditation & Compliance Dashboard"
        subtitle="Internal self-assessment readiness, evidence coverage, open findings, overdue corrective actions, and upcoming compliance deadlines across your permitted scope."
        actions={
          <div className="cmp-actions">
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void load()} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <Link href="/admin/compliance/frameworks" className="cmp-btn cmp-btn-primary">
              Frameworks
            </Link>
            <Link href="/admin/compliance/assessments" className="cmp-btn cmp-btn-gold">
              Assessments
            </Link>
          </div>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      {dash && !caps.hasAnyDuty ? (
        <Banner
          kind="info"
          message="You do not currently hold an M37 compliance duty. Only items directly assigned to you (assessment items, corrective actions, and owned evidence) are shown below. Principals, administrators, and teachers do not have implicit compliance access."
        />
      ) : null}

      {dash ? (
        <>
          <div className="cmp-kpi-grid">
            <KpiCard
              label="Active Frameworks"
              value={activeFrameworks}
              note={`${adoptions.length} campus/school adoption(s)`}
            />
            <KpiCard
              label="Obligations Tracked"
              value={totalObligations}
              note={`Internal assessment · ${dash.obligations.overdue ?? 0} overdue`}
              accent={(dash.obligations.overdue ?? 0) > 0 ? "danger" : "default"}
            />
            <KpiCard
              label="Pending Evidence Reviews"
              value={dash.evidence_pending_review}
              note="Uploads require independent review"
              accent={dash.evidence_pending_review > 0 ? "gold" : "success"}
            />
            <KpiCard
              label="Expiring Evidence (30d)"
              value={dash.evidence_expiring_30d}
              note="Approved evidence nearing validity end"
              accent={dash.evidence_expiring_30d > 0 ? "gold" : "default"}
            />
            <KpiCard
              label="Open Findings"
              value={totalOpenFindings}
              note={`Critical: ${dash.open_findings.critical ?? 0} · High: ${dash.open_findings.high ?? 0}`}
              accent={totalOpenFindings > 0 ? "danger" : "success"}
            />
            <KpiCard
              label="Overdue Actions"
              value={dash.overdue_actions}
              note="Corrective & preventive actions past target"
              accent={dash.overdue_actions > 0 ? "danger" : "success"}
            />
            <KpiCard
              label="Open Assessments"
              value={dash.open_assessments}
              note="Internal self-assessment campaigns"
            />
            <KpiCard
              label="High / Critical Risks"
              value={dash.high_risks}
              note="Open/mitigating risks rated ≥ 15"
              accent={dash.high_risks > 0 ? "danger" : "default"}
            />
          </div>

          <div className="cmp-split">
            <GlassCard title="My Assigned Work">
              <div className="cmp-kpi-grid">
                <KpiCard label="My Assessment Items" value={dash.my.assessment_items} note="Pending or returned" />
                <KpiCard label="My Open Actions" value={dash.my.actions} note="Planned or in progress" />
                <KpiCard label="My Evidence Drafts" value={dash.my.evidence} note="Draft, rejected, or expired" />
              </div>
              {dash.duties.length > 0 ? (
                <div className="mt-3.5">
                  <p className="cmp-muted mb-2">
                    Active M37 Duties:
                  </p>
                  <div className="cmp-actions">
                    {dash.duties.map((d) => (
                      <StatusPill key={d.id} status={d.role} />
                    ))}
                  </div>
                </div>
              ) : null}
            </GlassCard>

            <GlassCard
              title="Internal Framework Readiness (Self-Assessed)"
              actions={
                <Link href="/admin/compliance/reports" className="cmp-btn cmp-btn-secondary cmp-btn-sm">
                  Full Reports
                </Link>
              }
            >
              {readinessRows.length === 0 ? (
                <EmptyState message="No active framework adoptions in your reporting scope yet." />
              ) : (
                <div className="cmp-table-wrap">
                  <table className="cmp-table">
                    <thead>
                      <tr>
                        <th>Framework</th>
                        <th>Campus</th>
                        <th>Evidence Coverage</th>
                        <th>Mandatory Gaps</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {readinessRows.map((row) => (
                        <tr key={row.adoption_id}>
                          <td>
                            <strong>{row.framework}</strong> <span className="cmp-muted">v{row.version}</span>
                          </td>
                          <td className="cmp-mono">{row.campus_id ? formatShortId(row.campus_id) : "School-wide"}</td>
                          <td className="cmp-tabular">
                            {row.coverage?.coverage_pct !== null && row.coverage?.coverage_pct !== undefined
                              ? `${row.coverage.coverage_pct}% (${row.coverage.covered ?? 0}/${row.coverage.items ?? 0})`
                              : "—"}
                          </td>
                          <td className="cmp-tabular">{row.coverage?.mandatory_gaps ?? 0}</td>
                          <td>
                            <StatusPill status={row.adoption_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </div>

          <div className="cmp-split">
            <GlassCard title="Compliance Status by Campus (Internal)">
              {campusRows.length === 0 ? (
                <EmptyState message="No campus obligation breakdown available in your scope." />
              ) : (
                <div className="cmp-table-wrap">
                  <table className="cmp-table">
                    <thead>
                      <tr>
                        <th>Campus</th>
                        <th>Level</th>
                        <th>Effective Status</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campusRows.map((r, idx) => (
                        <tr key={`${r.campus_id ?? "school"}-${r.status}-${idx}`}>
                          <td className="cmp-mono">{r.campus_id ? formatShortId(r.campus_id) : "School / Trust"}</td>
                          <td>{formatLabel(r.level)}</td>
                          <td>
                            <StatusPill status={r.status} />
                          </td>
                          <td className="cmp-tabular">
                            <strong>{r.count}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>

            <GlassCard
              title="Upcoming & Overdue Deadlines (45-Day Window)"
              actions={
                <Link href="/admin/compliance/calendar" className="cmp-btn cmp-btn-secondary cmp-btn-sm">
                  Open Calendar
                </Link>
              }
            >
              {calendar.length === 0 ? (
                <EmptyState message="No compliance deadlines scheduled in the next 45 days." />
              ) : (
                <div className="cmp-table-wrap">
                  <table className="cmp-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Item</th>
                        <th>State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calendar.slice(0, 10).map((c, idx) => (
                        <tr key={`${c.ref_id}-${c.kind}-${idx}`}>
                          <td className="cmp-tabular">{c.date}</td>
                          <td>{formatLabel(c.kind)}</td>
                          <td>{c.title}</td>
                          <td>
                            <StatusPill status={c.overdue ? "overdue" : "applicable"} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </div>
        </>
      ) : loading ? (
        <EmptyState message="Loading internal compliance overview…" />
      ) : null}

      <IntegrationBoundaryNote message="Boundary notice: M37 is an internal self-assessment and evidence-readiness system (regulator_certified: false). M25 owns documents, M29 is event-based only, M26 is not integrated, and M34 safeguarding/special-education records are excluded by design." />
    </div>
  );
}

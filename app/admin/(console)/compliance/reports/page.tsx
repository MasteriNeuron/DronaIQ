"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CMP_REPORT_KINDS,
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  toFormulaSafeCsv,
  type CmpAuditEntry,
  type CmpDuty,
  type CmpReportEnvelope,
  type CmpReportKind,
  type CmpSourceDescriptor,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

const SAFE_AGGREGATE_MODULES = ["M3", "M13", "M17", "M23", "M36"] as const;

export default function ComplianceReportsAndAuditPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [kind, setKind] = useState<CmpReportKind>("readiness");
  const [campusId, setCampusId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [frameworkId, setFrameworkId] = useState("");
  const [days, setDays] = useState("30");
  const [report, setReport] = useState<CmpReportEnvelope | null>(null);

  // Source module aggregates (M34 strictly excluded)
  const [sources, setSources] = useState<CmpSourceDescriptor[]>([]);
  const [sourceSummary, setSourceSummary] = useState<Record<string, unknown> | null>(null);

  // Immutable audit trail
  const [trail, setTrail] = useState<CmpAuditEntry[]>([]);
  const [trailLoaded, setTrailLoaded] = useState(false);
  const [trailLimit, setTrailLimit] = useState("50");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(duties);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const myDuties = await cmpApi.myDuties().catch(() => [] as CmpDuty[]);
      setDuties(myDuties);
      const c = deriveCmpCapabilities(myDuties);
      if (c.canViewSources) {
        const srcs = await cmpApi.sources().catch(() => [] as CmpSourceDescriptor[]);
        setSources(srcs);
      }
      if (c.canViewReports) {
        const rep = await cmpApi.report({ kind: "readiness" }).catch(() => null);
        setReport(rep);
      }
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load compliance reports.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadInitial();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadInitial]);

  async function handleRunReport(e?: React.FormEvent, asExport = false) {
    if (e) e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await cmpApi.report({
        kind,
        campus_id: campusId.trim() || undefined,
        version_id: versionId.trim() || undefined,
        framework_id: frameworkId.trim() || undefined,
        days: days ? Number(days) : undefined,
        export: asExport ? "true" : undefined,
      });
      setReport(res);
      if (asExport) {
        const payload = res.data ?? res.rows ?? [];
        const rows = Array.isArray(payload)
          ? payload.map((item, idx) => [idx + 1, res.kind, res.basis, "false", JSON.stringify(item)])
          : [[1, res.kind, res.basis, "false", JSON.stringify(payload)]];
        const csv = toFormulaSafeCsv(
          ["row", "report_kind", "basis", "externally_verified", "data_json"],
          rows,
        );
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `dronaiq-m37-${res.kind}-internal-self-assessment.csv`;
        a.click();
        URL.revokeObjectURL(url);
        setNotice("Formula-safe CSV exported (export audited on server; labelled internal_self_assessed).");
      }
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not generate report.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFetchSourceSummary(mod: (typeof SAFE_AGGREGATE_MODULES)[number]) {
    setBusy(true);
    setError(null);
    try {
      const res = await cmpApi.sourceSummary(mod, campusId.trim() || undefined);
      setSourceSummary(res);
      setNotice(`Loaded read-only aggregate counts from ${mod} (logged; no personal or M34 records included).`);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : `Could not fetch ${mod} aggregate.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadAuditTrail() {
    setBusy(true);
    setError(null);
    try {
      const rows = await cmpApi.auditTrail({ limit: Number(trailLimit) || 50 });
      setTrail(rows);
      setTrailLoaded(true);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not load audit trail.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmp-stack">
      <PageHero
        title="Reports, Readiness, Sources & Audit Trail"
        subtitle="Generate campus-scoped internal readiness reports, formula-safe audited CSV exports, read-only cross-module aggregates (M34 excluded), and immutable audit logs."
        actions={
          <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => window.print()}>
            Print View
          </button>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <IntegrationBoundaryNote message="All reports are labelled basis: internal_self_assessed and externally_verified: false. M26 analytics is not integrated into M37; M34 safeguarding and special-education records are excluded by design and refused by the backend." />

      <GlassCard title="Internal Compliance Report Generator">
        {!caps.canViewReports && !caps.isExternalAssessorOnly ? (
          <EmptyState message="Generating M37 reports requires a reporting-permitted compliance duty." />
        ) : (
          <div className="cmp-stack">
            <form className="cmp-form-grid" onSubmit={(e) => void handleRunReport(e, false)}>
              <label className="cmp-field">
                <span>Report Kind</span>
                <select className="cmp-select" value={kind} onChange={(e) => setKind(e.target.value as CmpReportKind)}>
                  {CMP_REPORT_KINDS.map((k) => (
                    <option key={k} value={k}>{formatLabel(k)}</option>
                  ))}
                </select>
              </label>
              <label className="cmp-field">
                <span>Campus UUID (optional)</span>
                <input className="cmp-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} />
              </label>
              {(kind === "framework_completion" || kind === "criterion_coverage") ? (
                <label className="cmp-field">
                  <span>Framework Version UUID *</span>
                  <input className="cmp-input" value={versionId} onChange={(e) => setVersionId(e.target.value)} required />
                </label>
              ) : null}
              {(kind === "trend" || kind === "external_summary") ? (
                <label className="cmp-field">
                  <span>Framework UUID {kind === "external_summary" ? "*" : "(optional)"}</span>
                  <input className="cmp-input" value={frameworkId} onChange={(e) => setFrameworkId(e.target.value)} required={kind === "external_summary"} />
                </label>
              ) : null}
              <label className="cmp-field">
                <span>Lookahead Window (days, 1–365)</span>
                <input className="cmp-input" type="number" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} />
              </label>
              <div className="cmp-actions" style={{ alignItems: "flex-end" }}>
                <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>
                  Run Report
                </button>
                {caps.canExportReports ? (
                  <button
                    type="button"
                    className="cmp-btn cmp-btn-gold"
                    disabled={busy}
                    onClick={() => void handleRunReport(undefined, true)}
                  >
                    Export Formula-Safe CSV
                  </button>
                ) : null}
              </div>
            </form>

            {loading ? (
              <EmptyState message="Loading report…" />
            ) : report ? (
              <div className="cmp-subpanel">
                <div className="cmp-meta-row">
                  <span>Report: <strong>{formatLabel(report.kind)}</strong></span>
                  <span>Basis: <StatusPill status="under_review" /> (Internal Self-Assessed)</span>
                  <span>Externally Verified: <strong>No</strong></span>
                  {report.generated_at ? <span>Generated: {formatDateTime(report.generated_at)}</span> : null}
                </div>
                {report.note_to_reader ? <p className="cmp-muted">{report.note_to_reader}</p> : null}
                <pre className="cmp-mono" style={{ whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto" }}>
                  {JSON.stringify(report.data ?? report.rows ?? {}, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        )}
      </GlassCard>

      <GlassCard title="Cross-Module Evidence Sources (Read-Only Aggregates · M34 Excluded)">
        {!caps.canViewSources ? (
          <EmptyState message="Source module aggregates require an M37 compliance duty." />
        ) : (
          <div className="cmp-stack">
            <div className="cmp-actions">
              {SAFE_AGGREGATE_MODULES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="cmp-btn cmp-btn-secondary cmp-btn-sm"
                  disabled={busy}
                  onClick={() => void handleFetchSourceSummary(m)}
                >
                  Load {m} Aggregate
                </button>
              ))}
            </div>
            {sourceSummary ? (
              <pre className="cmp-mono" style={{ whiteSpace: "pre-wrap" }}>
                {JSON.stringify(sourceSummary, null, 2)}
              </pre>
            ) : null}
            {sources.length > 0 ? (
              <div className="cmp-table-wrap">
                <table className="cmp-table">
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th>Contract Kind</th>
                      <th>Status</th>
                      <th>Boundary Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((s) => (
                      <tr key={s.module}>
                        <td className="cmp-mono"><strong>{s.module}</strong></td>
                        <td>{formatLabel(s.kind)}</td>
                        <td><StatusPill status={s.status} /></td>
                        <td>{s.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        )}
      </GlassCard>

      <GlassCard
        title="Immutable Compliance Audit Trail"
        actions={
          caps.canViewAuditTrail ? (
            <div className="cmp-actions">
              <select className="cmp-select" aria-label="Audit trail row limit" value={trailLimit} onChange={(e) => setTrailLimit(e.target.value)}>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="250">250</option>
              </select>
              <button type="button" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy} onClick={() => void handleLoadAuditTrail()}>
                {trailLoaded ? "Reload Audit Trail" : "Load Audit Trail"}
              </button>
            </div>
          ) : null
        }
      >
        {!caps.canViewAuditTrail ? (
          <EmptyState message="Audit trail access is restricted strictly to Compliance Admin and Internal Auditor duties." />
        ) : !trailLoaded ? (
          <EmptyState message="Click 'Load Audit Trail' to inspect immutable M37 governance events." />
        ) : trail.length === 0 ? (
          <EmptyState message="No audit entries found." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Occurred At</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Campus</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {trail.map((row, idx) => (
                  <tr key={row.id ?? `${row.occurred_at}-${idx}`}>
                    <td className="cmp-tabular">{formatDateTime(row.occurred_at)}</td>
                    <td><strong>{row.action}</strong></td>
                    <td className="cmp-mono">{formatShortId(row.actor_user_id)}</td>
                    <td className="cmp-mono">{row.campus_id ? formatShortId(row.campus_id) : "School-wide"}</td>
                    <td className="cmp-mono">{row.ref_type ? `${row.ref_type}:${formatShortId(row.ref_id)}` : "—"}</td>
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

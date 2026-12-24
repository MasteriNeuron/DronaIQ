"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, type ExtAuditRow } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero } from "../_components/ExtDayUI";

type ReportKind = "participation" | "attendance" | "billing";

export default function ExtendedDayReportsPage() {
  const [kind, setKind] = useState<ReportKind>("participation");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [audit, setAudit] = useState<ExtAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selectedKind: ReportKind) => {
    setLoading(true);
    setError(null);
    try {
      const [reportData, auditData] = await Promise.all([
        extApi.report(selectedKind),
        extApi.listAudit(60),
      ]);
      setRows(reportData);
      setAudit(auditData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports and audit log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load(kind);
    }, 0);
    return () => window.clearTimeout(t);
  }, [kind, load]);

  const firstRow = rows[0];
  const columns = firstRow ? Object.keys(firstRow) : [];
  const csvHref = `/api/v1/extended-day/reports?kind=${encodeURIComponent(kind)}&format=csv`;

  return (
    <div className="ext-stack">
      <PageHero
        title="Reports, CSV Export & Audit Log"
        subtitle="Operational participation, M35-isolated attendance, and billing summaries with formula-injection-safe CSV downloads and an immutable audit trail."
        actions={
          <a href={csvHref} download={`extended-day-${kind}.csv`} className="ext-btn ext-btn-gold">
            Export {formatLabel(kind)} CSV
          </a>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      <GlassCard
        title="Operational Report View"
        actions={
          <div className="ext-actions">
            {(["participation", "attendance", "billing"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={`ext-btn ext-btn-sm ${kind === k ? "ext-btn-primary" : "ext-btn-secondary"}`}
                onClick={() => setKind(k)}
              >
                {formatLabel(k)}
              </button>
            ))}
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Generating report..." />
        ) : rows.length === 0 ? (
          <EmptyState message={`No ${kind} data available for the current campus scope.`} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c}>{formatLabel(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((c) => {
                      const v = row[c];
                      const display = v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);
                      return (
                        <td key={c} className={typeof v === "number" ? "ext-tabular" : undefined}>
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard title="Immutable M35 Audit Log">
        {loading ? (
          <EmptyState message="Loading audit history..." />
        ) : audit.length === 0 ? (
          <EmptyState message="No audit entries recorded yet." />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Occurred At</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Reference</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id}>
                    <td className="ext-tabular" style={{ whiteSpace: "nowrap" }}>
                      {new Date(a.occurred_at).toLocaleString("en-IN")}
                    </td>
                    <td style={{ fontWeight: 600 }}>{formatLabel(a.action)}</td>
                    <td className="ext-tabular" style={{ fontSize: "0.8rem" }}>
                      {a.actor_user_id.slice(0, 8)}…
                    </td>
                    <td style={{ fontSize: "0.82rem" }}>
                      {a.ref_type ? `${formatLabel(a.ref_type)}` : "—"}
                    </td>
                    <td style={{ fontSize: "0.78rem", color: "var(--ext-muted)" }}>
                      {Object.keys(a.meta ?? {}).length > 0 ? JSON.stringify(a.meta) : "—"}
                    </td>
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

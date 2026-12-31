"use client";

import { useCallback, useEffect, useState } from "react";
import {
  analyticsApi,
  AnalyticsApiError,
  extractArray,
  type AuditRow,
  type ReportResult,
  type RunRow,
} from "../_lib/api";
import { ReportResultTable } from "./ReportResultTable";

export function RunsAuditClient() {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedResult, setSelectedResult] = useState<ReportResult | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [runsRes, auditRes] = await Promise.all([
        analyticsApi.listRuns(50),
        analyticsApi.listAudit({ limit: 100 }),
      ]);
      setRuns(extractArray<RunRow>(runsRes, ["runs", "items"]));
      setAudit(extractArray<AuditRow>(auditRes, ["audit", "entries", "items"]));
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to load run history and audit log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function handleInspectRun(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await analyticsApi.getRun(id);
      setSelectedRunId(id);
      setSelectedResult(res);
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to load snapshot.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(id: string, format: "csv" | "xlsx") {
    setBusyId(id);
    setError(null);
    try {
      const filename = await analyticsApi.downloadRun(id, format);
      setNotice(`Downloaded ${filename}.`);
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Download failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="an-stack">
      {error && <div className="an-banner an-banner-error">{error}</div>}
      {notice && <div className="an-banner an-banner-ok">{notice}</div>}

      <section className="an-card" aria-labelledby="an-runs-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-runs-title" className="an-card-title">
              Recent Report Runs
            </h2>
            <p className="an-card-sub">
              Inspect stored run snapshots or download verified CSV/XLSX outputs.
            </p>
          </div>
          <button type="button" className="an-btn an-btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="an-empty">Loading run history...</div>
        ) : runs.length === 0 ? (
          <div className="an-empty">No report runs recorded yet.</div>
        ) : (
          <div className="an-table-wrap">
            <table className="an-table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Status</th>
                  <th>Rows</th>
                  <th>Withheld</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="an-mono">{r.label || r.report_key}</td>
                    <td>{r.status || "completed"}</td>
                    <td>{r.row_count ?? "—"}</td>
                    <td>{r.suppressed_rows ?? 0}</td>
                    <td className="an-mono">{r.created_at ?? "—"}</td>
                    <td>
                      <div className="an-actions">
                        <button
                          type="button"
                          className="an-btn"
                          disabled={busyId === r.id}
                          onClick={() => void handleInspectRun(r.id)}
                        >
                          View
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === r.id}
                          onClick={() => void handleDownload(r.id, "csv")}
                        >
                          CSV
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === r.id}
                          onClick={() => void handleDownload(r.id, "xlsx")}
                        >
                          XLSX
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedResult && selectedRunId && (
        <ReportResultTable
          result={selectedResult}
          exporting={busyId === selectedRunId}
          onExportCsv={() => void handleDownload(selectedRunId, "csv")}
          onExportXlsx={() => void handleDownload(selectedRunId, "xlsx")}
        />
      )}

      <section className="an-card" aria-labelledby="an-audit-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-audit-title" className="an-card-title">
              Reporting Audit Trail
            </h2>
            <p className="an-card-sub">
              Immutable log of report executions, exports, and schedule changes.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="an-empty">Loading audit entries...</div>
        ) : audit.length === 0 ? (
          <div className="an-empty">No reporting audit entries returned for your scope.</div>
        ) : (
          <div className="an-table-wrap">
            <table className="an-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Report Key</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a, idx) => (
                  <tr key={a.id ?? idx}>
                    <td className="an-mono">{a.created_at ?? "—"}</td>
                    <td>{a.action}</td>
                    <td className="an-mono">{a.report_key ?? "—"}</td>
                    <td className="an-mono">{a.actor_id ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  rowsToSafeCsv,
  type AuditEntry,
  type ExportKind,
  type ReportKind,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

const REPORT_OPTIONS: Array<{ kind: ReportKind; label: string }> = [
  { kind: "alumni_by_year", label: "Alumni by Passing Year" },
  { kind: "alumni_by_campus", label: "Alumni by Campus" },
  { kind: "alumni_by_programme", label: "Alumni by Programme" },
  { kind: "verification", label: "Verification Pipeline" },
  { kind: "groups", label: "Groups & Communities" },
  { kind: "events", label: "Reunions & Events" },
  { kind: "volunteering", label: "Volunteering & Hours" },
  { kind: "mentoring", label: "Mentorship Activity" },
  { kind: "campaigns", label: "Fundraising Campaigns" },
  { kind: "campaign_performance", label: "Campaign Performance" },
  { kind: "donor_participation", label: "Donor Participation" },
  { kind: "achievements", label: "Achievements & Stories" },
];

const EXPORT_OPTIONS: Array<{ kind: ExportKind; label: string; description: string }> = [
  { kind: "alumni", label: "Alumni Export", description: "Audited alumni roster with privacy-safe columns." },
  { kind: "contributions", label: "Contributions Export", description: "Audited contributions ledger separating verified vs reported." },
  { kind: "pledges", label: "Pledges Export", description: "Audited pledges register (non-payment commitments)." },
];

export default function ReportsAuditConsole() {
  const [selectedReport, setSelectedReport] = useState<ReportKind>("alumni_by_year");
  const [reportRows, setReportRows] = useState<Record<string, unknown>[]>([]);
  const [reportLoading, setReportLoading] = useState(true);

  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditLoading, setAuditLoading] = useState(true);

  const [exportStatus, setExportStatus] = useState<{
    kind: ExportKind;
    truncated: boolean;
    rowCount: number;
  } | null>(null);
  const [exportingKind, setExportingKind] = useState<ExportKind | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setReportLoading(true);
    setError(null);
    try {
      const res = await alumniApi.getReport(selectedReport);
      setReportRows(extractList<Record<string, unknown>>(res, ["rows", "items", "report", "data"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setReportLoading(false);
    }
  }, [selectedReport]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setError(null);
    try {
      const res = await alumniApi.getAudit({
        action: auditActionFilter || undefined,
        limit: 50,
      });
      setAuditEntries(extractList<AuditEntry>(res, ["audit", "entries", "logs", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setAuditLoading(false);
    }
  }, [auditActionFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReport();
      void loadAudit();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadReport, loadAudit]);

  async function handleAuditedExport(kind: ExportKind) {
    setExportingKind(kind);
    setError(null);
    setSuccess(null);
    try {
      const res = await alumniApi.getExport(kind);
      const rows = Array.isArray(res?.rows) ? res.rows : [];
      const csvText = typeof res?.csv === "string" && res.csv.length > 0 ? res.csv : rowsToSafeCsv(rows);
      const truncated = Boolean(res?.truncated);

      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dronaiq-m33-${kind}-export.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportStatus({ kind, truncated, rowCount: rows.length });
      setSuccess(
        truncated
          ? `Audited ${kind} export downloaded (${rows.length} rows — truncated at server export cap).`
          : `Audited ${kind} export downloaded with formula-safe CSV protection.`,
      );
      await loadAudit();
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setExportingKind(null);
    }
  }

  // A column of record ids means nothing to a reader: keep it out when the row has readable columns beside it.
  const isRecordId = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  const allColumns = reportRows[0] ? Object.keys(reportRows[0]) : [];
  const readable = allColumns.filter((col) => !reportRows.every((row) => row[col] == null || isRecordId(row[col])));
  const columns = readable.length > 0 ? readable : allColumns;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Governance, Reporting & Immutable Audit"
        title="Reports, Exports & Audit Trail"
        subtitle="Run all 12 advancement reports, download formula-safe audited CSV exports, print views, and inspect the immutable M33 audit log."
        actions={
          <button type="button" className="alu-btn alu-btn-gold alu-no-print" onClick={() => window.print()}>
            Print Report View
          </button>
        }
      />

      <BoundaryDisclosure
        title="Audited Exports & Formula-Injection Protection"
        text="Every export call is logged in the immutable audit trail. CSV exports neutralize leading formula characters (=, +, -, @) to prevent spreadsheet injection, and flag when results are truncated at the export row cap."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <Panel
        title="12 Standard Advancement Reports"
        subtitle="Select a report to view aggregated metrics."
        actions={
          <div className="flex flex-wrap gap-2 alu-no-print">
            <select
              aria-label="Select report kind"
              className="alu-select w-64"
              value={selectedReport}
              onChange={(e) => setSelectedReport(e.target.value as ReportKind)}
            >
              {REPORT_OPTIONS.map((r) => (
                <option key={r.kind} value={r.kind}>
                  {r.label}
                </option>
              ))}
            </select>
            <button type="button" className="alu-btn alu-btn-primary alu-btn-sm" onClick={() => void loadReport()}>
              Run Report
            </button>
          </div>
        }
      >
        {reportLoading ? (
          <LoadingBlock label={`Running ${selectedReport.replace(/_/g, " ")} report...`} />
        ) : reportRows.length === 0 ? (
          <EmptyState
            title="No report rows returned"
            description="No aggregated data is available yet for the selected report."
          />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col}>{col.replace(/_/g, " ")}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reportRows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((col) => (
                      <td key={col} className="alu-num">
                        {row[col] === null || row[col] === undefined ? "—" : String(row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Audited CSV Exports (3)"
        subtitle="Formula-safe CSV downloads with server truncation check."
        className="alu-no-print"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {EXPORT_OPTIONS.map((exp) => (
            <div key={exp.kind} className="alu-kpi-card flex flex-col justify-between gap-3">
              <div>
                <div className="font-bold text-[#10243D]">{exp.label}</div>
                <p className="text-xs text-[#52647C] mt-1 mb-0">{exp.description}</p>
              </div>
              <button
                type="button"
                className="alu-btn alu-btn-secondary alu-btn-sm w-full"
                disabled={exportingKind === exp.kind}
                onClick={() => void handleAuditedExport(exp.kind)}
              >
                {exportingKind === exp.kind ? "Exporting..." : `Download ${exp.label} (CSV)`}
              </button>
            </div>
          ))}
        </div>
        {exportStatus?.truncated ? (
          <div className="alu-alert alu-alert-warning mt-4">
            <strong>Truncation notice:</strong> The {exportStatus.kind} export returned {exportStatus.rowCount} rows and was truncated by the server cap. Apply narrower filters if needed.
          </div>
        ) : null}
      </Panel>

      <Panel
        title="Immutable Audit Trail"
        subtitle="Profile views, verifications, merges, fundraising approvals, confirmations, reversals, and exports."
        actions={
          <div className="flex flex-wrap gap-2 alu-no-print">
            <input
              aria-label="Filter audit by action"
              className="alu-input w-40"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              placeholder="Action (e.g. export)"
            />
            <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={() => void loadAudit()}>
              Filter
            </button>
          </div>
        }
      >
        {auditLoading ? (
          <LoadingBlock label="Loading immutable audit trail..." />
        ) : auditEntries.length === 0 ? (
          <EmptyState title="No audit events found" description="Audited M33 operations will appear here chronologically." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody>
                {auditEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="text-xs text-[#52647C] alu-num">
                      {entry.created_at ? new Date(entry.created_at).toLocaleString("en-IN") : "—"}
                    </td>
                    <td>
                      <StatusBadge status={entry.action} />
                    </td>
                    <td className="text-xs text-[#10243D]">
                      {(entry.entity_type ?? "—").replace(/_/g, " ")} {entry.entity_id ? `· ref ${entry.entity_id.slice(0, 8)}` : ""}
                    </td>
                    <td className="text-xs text-[#52647C]">{entry.actor_name ?? (entry.actor_user_id ? "Staff member" : "System")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

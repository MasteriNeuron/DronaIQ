"use client";

import { useCallback, useEffect, useState } from "react";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/HelpdeskUI";
import { CampusSelect } from "@/components/admin/CampusSelect";
import {
  HDK_REPORT_KINDS,
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  toFormulaSafeCsv,
  type HdkAuditEntry,
  type HdkMyDuties,
  type HdkReportKind,
  type HdkReportResponse,
} from "../_lib/api";

export default function HelpdeskReportsAndAuditPage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [kind, setKind] = useState<HdkReportKind>("volume");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [campusId, setCampusId] = useState("");
  const [report, setReport] = useState<HdkReportResponse | null>(null);

  // Audit trail
  const [auditAction, setAuditAction] = useState("");
  const [auditRows, setAuditRows] = useState<HdkAuditEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const myRes = await hdkApi.myDuties();
      setMe(myRes);
      const caps = deriveHdkCapabilities(myRes);

      const tasks: Promise<void>[] = [];
      if (caps.canViewReports) {
        tasks.push(
          hdkApi
            .report({
              kind,
              from: fromDate || undefined,
              to: toDate || undefined,
              campus_id: campusId.trim() || undefined,
            })
            .then((r) => setReport(r))
            .catch((e) => setError(e instanceof HdkApiError ? e.message : "Failed to load report.")),
        );
      } else {
        setReport(null);
      }

      if (caps.canViewAuditTrail) {
        tasks.push(
          hdkApi
            .auditTrail({
              action: auditAction.trim() || undefined,
              limit: 100,
            })
            .then((rows) => setAuditRows(rows))
            .catch(() => setAuditRows([])),
        );
      } else {
        setAuditRows([]);
      }
      await Promise.all(tasks);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load reports and audit.");
    } finally {
      setLoading(false);
    }
  }, [kind, fromDate, toDate, campusId, auditAction]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);

  async function handleExportCsv() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const exported = await hdkApi.report({
        kind,
        from: fromDate || undefined,
        to: toDate || undefined,
        campus_id: campusId.trim() || undefined,
        export: "true",
      });
      const rows = exported.rows ?? [];
      const headers = rows.length > 0 ? Object.keys(rows[0] ?? {}) : ["status"];
      const matrix = rows.length > 0 ? rows.map((r) => headers.map((h) => r[h])) : [["No rows"]];
      const csv = toFormulaSafeCsv(headers, matrix);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dronaiq-m38-helpdesk-${kind}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Formula-safe CSV exported (${rows.length} rows) and logged in the audit trail. Contains no ticket text, internal notes, M22 medical, or M34 safeguarding data.`);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  const reportCols = report && report.rows.length > 0 ? Object.keys(report.rows[0] ?? {}) : [];

  return (
    <div className="hdk-stack">
      <PageHero
        title="Reports, Analytics & Immutable Audit Trail"
        subtitle="Run all 14 M38 aggregate reports (counts and rates only — zero ticket text, zero internal notes, zero M22 medical or M34 safeguarding data) and inspect the append-only governance audit trail."
        actions={
          caps.canExportReports ? (
            <button type="button" className="hdk-btn hdk-btn-gold" disabled={busy} onClick={() => void handleExportCsv()}>
              {busy ? "Exporting…" : "Export Logged CSV"}
            </button>
          ) : null
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title="Aggregate Report Controls"
        actions={report ? <StatusPill status={`contains_ticket_text: ${String(report.contains_ticket_text)}`} /> : null}
      >
        <div className="hdk-form-grid">
          <label className="hdk-field">
            Report Kind (14 Backend Reports)
            <select className="hdk-select" value={kind} onChange={(e) => setKind(e.target.value as HdkReportKind)}>
              {HDK_REPORT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {formatLabel(k)}
                </option>
              ))}
            </select>
          </label>
          <label className="hdk-field">
            From Date
            <input className="hdk-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </label>
          <label className="hdk-field">
            To Date
            <input className="hdk-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </label>
          <label className="hdk-field">
            Campus
            <CampusSelect className="hdk-input" emptyLabel="All authorised campuses" value={campusId} onChange={setCampusId} />
          </label>
        </div>
      </GlassCard>

      <GlassCard title={`Report Output — ${formatLabel(kind)} (${report?.rows.length ?? 0} rows)`}>
        {report && report.rows.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  {reportCols.map((c) => (
                    <th key={c}>{formatLabel(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, idx) => (
                  <tr key={idx}>
                    {reportCols.map((c) => (
                      <td key={c} className="hdk-tabular">
                        {row[c] === null || row[c] === undefined ? "—" : String(row[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            message={
              !caps.canViewReports
                ? "Reports require helpdesk_admin, service_manager, campus_manager, queue_manager, or auditor duty."
                : loading
                  ? "Loading report…"
                  : "No aggregate rows returned for this selection."
            }
          />
        )}
      </GlassCard>

      <GlassCard
        title={`Immutable Audit Trail (${auditRows.length})`}
        actions={
          caps.canViewAuditTrail ? (
            <input
              className="hdk-input w-[240px]"
              placeholder="Filter by action (e.g. ticket.escalated)"
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value)}
            />
          ) : null
        }
      >
        {caps.canViewAuditTrail ? (
          auditRows.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Campus</th>
                    <th>Ref Type</th>
                    <th>Ref ID</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((a, i) => (
                    <tr key={a.id ?? i}>
                      <td className="hdk-tabular">{formatDateTime(a.occurred_at ?? a.created_at)}</td>
                      <td className="hdk-mono">{a.action}</td>
                      <td className="hdk-mono">{formatShortId(a.actor_user_id)}</td>
                      <td className="hdk-mono">{formatShortId(a.campus_id)}</td>
                      <td>{a.ref_type ?? "—"}</td>
                      <td className="hdk-mono">{formatShortId(a.ref_id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="No audit entries match the current filter." />
          )
        ) : (
          <EmptyState message="The append-only audit trail is restricted to helpdesk_admin and auditor duties." />
        )}
      </GlassCard>
    </div>
  );
}

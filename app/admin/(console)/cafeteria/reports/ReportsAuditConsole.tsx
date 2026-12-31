"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  REPORT_KINDS,
  cafeteriaApi,
  daysAgoIstDate,
  downloadCsv,
  formatDateTimeIst,
  mapCafeteriaError,
  toFormulaSafeCsv,
  todayIstDate,
  type CafeteriaAuditEntry,
  type CafeteriaFacility,
  type ReportKind,
  type SalesGroupBy,
} from "../_lib/api";
import {
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  PageHeader,
  Panel,
} from "../_components/CafeteriaUI";

const REPORT_LABELS: Record<ReportKind, string> = {
  sales: "Sales Summary",
  popular_items: "Popular Items",
  entitlement_utilisation: "Entitlement Utilisation",
  hostel_mess: "Hostel Mess Attendance",
  customer_mix: "Customer Mix",
  production: "Kitchen Production",
  waste: "Food Waste Analysis",
  ingredient_consumption: "Ingredient Consumption",
  food_cost_margin: "Food Cost & Margin",
  shifts: "Cashier Shifts & Variance",
  refunds_voids: "Refunds & Voids",
  campus_performance: "Campus Performance",
};

function extractRows(payload: Record<string, unknown> | null): Array<Record<string, unknown>> {
  if (!payload) return [];
  for (const key of ["rows", "items", "entries", "data", "summary"]) {
    const val = payload[key];
    if (Array.isArray(val)) return val as Array<Record<string, unknown>>;
  }
  return [];
}

export function ReportsAuditConsole() {
  const [tab, setTab] = useState<"reports" | "audit">("reports");
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [reportKind, setReportKind] = useState<ReportKind>("sales");
  const [salesGroup, setSalesGroup] = useState<SalesGroupBy>("day");
  const [fromDate, setFromDate] = useState(daysAgoIstDate(14));
  const [toDate, setToDate] = useState(todayIstDate());
  const [actionPrefix, setActionPrefix] = useState("");
  const [reportData, setReportData] = useState<Record<string, unknown> | null>(null);
  const [auditEntries, setAuditEntries] = useState<CafeteriaAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      setFacilities(facRes.facilities ?? []);

      if (tab === "reports") {
        const res = await cafeteriaApi.getReport(reportKind, {
          facility_id: selectedId || undefined,
          from: fromDate,
          to: toDate,
          group: reportKind === "sales" ? salesGroup : undefined,
        });
        setReportData(res);
      } else {
        const res = await cafeteriaApi.getAudit({
          facility_id: selectedId || undefined,
          from: fromDate,
          to: toDate,
          action_prefix: actionPrefix.trim() || undefined,
          limit: 200,
        });
        setAuditEntries(res.entries ?? res.rows ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [tab, selectedId, reportKind, salesGroup, fromDate, toDate, actionPrefix]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const rows = extractRows(reportData);
  const columns = rows.length > 0 ? Object.keys(rows[0] ?? {}) : [];

  const handleExportReportCsv = () => {
    if (rows.length === 0 || columns.length === 0) return;
    const csv = toFormulaSafeCsv(
      columns,
      rows.map((r) => columns.map((c) => r[c])),
    );
    downloadCsv(`cafeteria-${reportKind}-${fromDate}-to-${toDate}.csv`, csv);
  };

  const handleExportAuditCsv = () => {
    if (auditEntries.length === 0) return;
    const headers = ["created_at", "action", "actor_id", "facility_id", "entity_type", "entity_id", "detail"];
    const csv = toFormulaSafeCsv(
      headers,
      auditEntries.map((a) => [
        a.created_at,
        a.action,
        a.actor_id ?? "",
        a.facility_id ?? "",
        a.entity_type ?? "",
        a.entity_id ?? "",
        a.detail ? JSON.stringify(a.detail) : "",
      ]),
    );
    downloadCsv(`cafeteria-audit-${fromDate}-to-${toDate}.csv`, csv);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Analytics & Immutable Audit Log"
        title="Cafeteria Reports & Governance Audit"
        subtitle="Run all 12 operational & financial reports, print clean views, export formula-safe CSV files, and inspect the immutable cafeteria audit trail."
        actions={
          <>
            <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} includeAll />
            <button type="button" className="caf-btn caf-btn-secondary" onClick={() => window.print()}>
              Print View
            </button>
          </>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      <div className="caf-tabbar caf-no-print">
        <button
          type="button"
          className="caf-tab"
          data-active={tab === "reports" ? "true" : "false"}
          onClick={() => setTab("reports")}
        >
          Operational Reports (12)
        </button>
        <button
          type="button"
          className="caf-tab"
          data-active={tab === "audit" ? "true" : "false"}
          onClick={() => setTab("audit")}
        >
          Immutable Audit Log
        </button>
      </div>

      <Panel title="Filters" className="caf-no-print">
        <div className="caf-form-grid">
          {tab === "reports" ? (
            <>
              <div className="caf-field">
                <label className="caf-label">Report Type</label>
                <select className="caf-select" value={reportKind} onChange={(e) => setReportKind(e.target.value as ReportKind)}>
                  {REPORT_KINDS.map((k) => (
                    <option key={k} value={k}>{REPORT_LABELS[k]}</option>
                  ))}
                </select>
              </div>
              {reportKind === "sales" ? (
                <div className="caf-field">
                  <label className="caf-label">Group By</label>
                  <select className="caf-select" value={salesGroup} onChange={(e) => setSalesGroup(e.target.value as SalesGroupBy)}>
                    <option value="day">Day</option>
                    <option value="month">Month</option>
                    <option value="campus">Campus</option>
                    <option value="facility">Facility</option>
                    <option value="counter">Counter</option>
                    <option value="window">Service Window</option>
                    <option value="method">Payment Method</option>
                  </select>
                </div>
              ) : null}
            </>
          ) : (
            <div className="caf-field">
              <label className="caf-label">Action Prefix (optional)</label>
              <input className="caf-input font-mono" placeholder="e.g. order. or refund." value={actionPrefix} onChange={(e) => setActionPrefix(e.target.value)} />
            </div>
          )}
          <div className="caf-field">
            <label className="caf-label">From Date</label>
            <input className="caf-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="caf-field">
            <label className="caf-label">To Date</label>
            <input className="caf-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <div className="flex items-end">
            <button type="button" className="caf-btn caf-btn-primary w-full" onClick={() => void loadData()} disabled={loading}>
              Run Query
            </button>
          </div>
        </div>
      </Panel>

      {loading ? (
        <Panel title="Running query">
          <LoadingBlock />
        </Panel>
      ) : tab === "reports" ? (
        <Panel
          title={REPORT_LABELS[reportKind]}
          subtitle={`Period: ${fromDate} to ${toDate}`}
          actions={
            <button
              type="button"
              className="caf-btn caf-btn-sm caf-btn-gold"
              disabled={rows.length === 0}
              onClick={handleExportReportCsv}
            >
              Export Formula-Safe CSV
            </button>
          }
        >
          {rows.length > 0 ? (
            <div className="caf-table-wrap">
              <table className="caf-table">
                <thead>
                  <tr>
                    {columns.map((col) => (
                      <th key={col}>{col.replace(/_/g, " ")}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => (
                    <tr key={idx}>
                      {columns.map((col) => (
                        <td key={col} className="caf-num text-xs">
                          {typeof r[col] === "object" && r[col] !== null
                            ? JSON.stringify(r[col])
                            : String(r[col] ?? "—")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : reportData ? (
            <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
              {JSON.stringify(reportData, null, 2)}
            </pre>
          ) : (
            <EmptyState title="No report rows returned" description="Adjust filters or date range and run again." />
          )}
        </Panel>
      ) : (
        <Panel
          title="Immutable Cafeteria Audit Log"
          subtitle={`${auditEntries.length} events shown (${fromDate} to ${toDate})`}
          actions={
            <button
              type="button"
              className="caf-btn caf-btn-sm caf-btn-gold"
              disabled={auditEntries.length === 0}
              onClick={handleExportAuditCsv}
            >
              Export Audit CSV
            </button>
          }
        >
          {auditEntries.length === 0 ? (
            <EmptyState title="No audit entries found" description="Try broadening the date range or clearing the action prefix." />
          ) : (
            <div className="caf-table-wrap">
              <table className="caf-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Entity</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEntries.map((a) => (
                    <tr key={a.id}>
                      <td className="caf-num text-xs">{formatDateTimeIst(a.created_at)}</td>
                      <td className="font-mono text-xs font-semibold text-[#10243D]">{a.action}</td>
                      <td className="font-mono text-xs">{a.actor_id ?? "—"}</td>
                      <td className="font-mono text-xs">{a.entity_type ?? "—"} {a.entity_id ? `(${a.entity_id.slice(0, 8)})` : ""}</td>
                      <td className="text-xs max-w-md truncate">{a.detail ? JSON.stringify(a.detail) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

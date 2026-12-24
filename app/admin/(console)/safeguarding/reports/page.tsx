"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  deriveM34Capabilities,
  formatDateTime,
  formatLabel,
  m34SafeguardingApi,
  m34SupportApi,
  M34ApiError,
  shortId,
  toFormulaSafeCsv,
  type MyDuty,
  type SafeguardingAuditRow,
  type SafeguardingReport,
  type SpOption,
} from "../../student-support/_lib/api";
import {
  SgDutyStrip,
  SgEmptyState,
  SgErrorBanner,
  SgKpi,
  SgNoticeBanner,
  SgPanel,
} from "../_components/SafeguardingUI";

export default function SafeguardingReportsAuditOptionsPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [campusId, setCampusId] = useState("");
  const [report, setReport] = useState<SafeguardingReport | null>(null);
  const [auditRows, setAuditRows] = useState<SafeguardingAuditRow[]>([]);
  const [auditCaseId, setAuditCaseId] = useState("");
  const [auditAction, setAuditAction] = useState("");
  const [concernCats, setConcernCats] = useState<SpOption[]>([]);
  const [riskLevels, setRiskLevels] = useState<SpOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Configurable option form
  const [optKind, setOptKind] = useState<"concern_category" | "risk_level">("concern_category");
  const [optCode, setOptCode] = useState("");
  const [optName, setOptName] = useState("");
  const [optRank, setOptRank] = useState(50);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await m34SupportApi.myDuties();
      setDuties(me);
      const caps = deriveM34Capabilities(me);
      const [repRes, audRes, catRes, riskRes] = await Promise.allSettled([
        caps.canViewSafeguardingReports
          ? m34SafeguardingApi.report(campusId.trim() || undefined)
          : Promise.resolve(null),
        caps.canViewSafeguardingAudit
          ? m34SafeguardingApi.audit({
              case_id: auditCaseId.trim() || undefined,
              action: auditAction.trim() || undefined,
              limit: 200,
            })
          : Promise.resolve([]),
        m34SupportApi.listOptions("concern_category"),
        m34SupportApi.listOptions("risk_level"),
      ]);
      setReport(repRes.status === "fulfilled" ? repRes.value : null);
      setAuditRows(audRes.status === "fulfilled" ? audRes.value : []);
      setConcernCats(catRes.status === "fulfilled" ? catRes.value : []);
      setRiskLevels(riskRes.status === "fulfilled" ? riskRes.value : []);
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load safeguarding reports and audit.");
    } finally {
      setLoading(false);
    }
  }, [campusId, auditCaseId, auditAction]);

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
      ["overdue_actions", report.overdue_actions],
      ["reviews_due", report.reviews_due],
      ["escalated_open", report.escalated_open],
      ["closed_total", report.closed_total],
      ["median_hours_to_triage", report.median_hours_to_triage ?? "<5"],
      ...Object.entries(report.by_status).map(([k, v]) => [`status:${k}`, v]),
      ...Object.entries(report.by_urgency).map(([k, v]) => [`urgency:${k}`, v]),
    ];
    const csv = toFormulaSafeCsv(["metric", "value"], rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dronaiq-m34-safeguarding-aggregates.csv";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Aggregate-only CSV exported (zero narratives, zero names, <5 small-group suppression preserved).");
  }

  async function saveOption(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.saveOption({
        kind: optKind,
        code: optCode.trim().toLowerCase(),
        name: optName.trim(),
        rank: Number(optRank),
        active: true,
      });
      setNotice(`Saved ${formatLabel(optKind)} option "${optName.trim()}".`);
      setOptCode("");
      setOptName("");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to save option.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sg-stack">
      <SgDutyStrip duties={duties} />
      <SgErrorBanner message={error} />
      <SgNoticeBanner message={notice} />

      <SgPanel
        title="Safeguarding Aggregate Report (Counts Only)"
        subtitle="Groups under 5 are suppressed as '<5'. No case narratives, student names, or reporter identities ever appear. Viewing this report is recorded in sg_audit."
        actions={
          <div className="sg-row-actions">
            <input
              className="sg-input"
              style={{ width: "210px" }}
              placeholder="Campus UUID (optional)"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
            />
            <button type="button" className="sg-btn sg-btn-outline sg-btn-sm" onClick={() => void load()}>
              Refresh
            </button>
            {report ? (
              <button type="button" className="sg-btn sg-btn-gold sg-btn-sm" onClick={exportAggregateCsv}>
                Export Aggregate CSV
              </button>
            ) : null}
          </div>
        }
      >
        {loading ? (
          <SgEmptyState message="Loading safeguarding aggregates…" />
        ) : !report ? (
          <SgEmptyState message="Safeguarding aggregate reports require the safeguarding_lead or safeguarding_auditor duty." />
        ) : (
          <div className="sg-stack">
            <div className="sg-kpi-grid">
              <SgKpi label="Escalated Open" value={report.escalated_open} />
              <SgKpi label="Overdue Actions" value={report.overdue_actions} />
              <SgKpi label="Reviews Due" value={report.reviews_due} />
              <SgKpi label="Closed Total" value={report.closed_total} />
              <SgKpi
                label="Median Hours to Triage"
                value={report.median_hours_to_triage ?? "<5 cases"}
              />
            </div>

            <div className="sg-grid-2">
              <div>
                <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.88rem" }}>Cases by Status</h3>
                {Object.keys(report.by_status).length === 0 ? (
                  <SgEmptyState message="No status counts in scope." />
                ) : (
                  <table className="sg-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(report.by_status).map(([k, v]) => (
                        <tr key={k}>
                          <td>{formatLabel(k)}</td>
                          <td className="sg-tabular">{String(v)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.88rem" }}>Open Cases by Urgency</h3>
                {Object.keys(report.by_urgency).length === 0 ? (
                  <SgEmptyState message="No open urgency counts in scope." />
                ) : (
                  <table className="sg-table">
                    <thead>
                      <tr>
                        <th>Urgency</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(report.by_urgency).map(([k, v]) => (
                        <tr key={k}>
                          <td>{formatLabel(k)}</td>
                          <td className="sg-tabular">{String(v)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </SgPanel>

      <SgPanel
        title="Immutable Safeguarding Access Audit Trail"
        subtitle="Restricted strictly to safeguarding_auditor. Records every read, denied read, break-glass event, and decision without exposing case narratives."
        actions={
          caps.canViewSafeguardingAudit ? (
            <div className="sg-row-actions">
              <input
                className="sg-input"
                style={{ width: "180px" }}
                placeholder="Case UUID"
                value={auditCaseId}
                onChange={(e) => setAuditCaseId(e.target.value)}
              />
              <input
                className="sg-input"
                style={{ width: "180px" }}
                placeholder="Action (e.g. case.read)"
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
              />
            </div>
          ) : null
        }
      >
        {!caps.canViewSafeguardingAudit ? (
          <SgEmptyState message="Safeguarding audit history is restricted to users holding the safeguarding_auditor duty." />
        ) : auditRows.length === 0 ? (
          <SgEmptyState message="No safeguarding audit entries match the current filter." />
        ) : (
          <div className="sg-table-wrap">
            <table className="sg-table">
              <thead>
                <tr>
                  <th>Occurred At</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Case</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((a) => (
                  <tr key={a.id}>
                    <td className="sg-tabular">{formatDateTime(a.occurred_at)}</td>
                    <td className="sg-mono">{a.action}</td>
                    <td className="sg-mono">{shortId(a.actor_user_id)}</td>
                    <td>{a.actor_role || "—"}</td>
                    <td className="sg-mono">{shortId(a.case_id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SgPanel>

      <SgPanel
        title="School-Configured Concern Categories & Risk Levels"
        subtitle="Editable by Safeguarding Lead or Principal/Super Admin. Risk levels with rank >= 70 automatically enforce Lead-Only High-Priority Closure."
      >
        <form onSubmit={(e) => void saveOption(e)} className="sg-form-grid" style={{ marginBottom: "1rem" }}>
          <div className="sg-field">
            <label className="sg-label">Option Kind</label>
            <select
              className="sg-select"
              value={optKind}
              onChange={(e) => setOptKind(e.target.value as "concern_category" | "risk_level")}
            >
              <option value="concern_category">Concern Category</option>
              <option value="risk_level">Risk Level</option>
            </select>
          </div>
          <div className="sg-field">
            <label className="sg-label">Code (slug) *</label>
            <input required className="sg-input" value={optCode} onChange={(e) => setOptCode(e.target.value)} placeholder="high_risk" />
          </div>
          <div className="sg-field">
            <label className="sg-label">Name *</label>
            <input required className="sg-input" value={optName} onChange={(e) => setOptName(e.target.value)} placeholder="High Priority" />
          </div>
          <div className="sg-field">
            <label className="sg-label">Rank (0–100; 70+ = High Priority)</label>
            <input type="number" min={0} max={100} className="sg-input" value={optRank} onChange={(e) => setOptRank(Number(e.target.value))} />
          </div>
          <div className="sg-field" style={{ justifyContent: "flex-end" }}>
            <button type="submit" className="sg-btn sg-btn-primary" disabled={busy}>
              Save Option
            </button>
          </div>
        </form>

        <div className="sg-grid-2">
          <div>
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.88rem" }}>Concern Categories ({concernCats.length})</h3>
            {concernCats.length === 0 ? (
              <SgEmptyState message="No concern categories configured." />
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {concernCats.map((o) => (
                  <span key={o.id} className="sg-badge sg-badge-deep">
                    {o.name} ({o.code})
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.88rem" }}>Risk Levels ({riskLevels.length})</h3>
            {riskLevels.length === 0 ? (
              <SgEmptyState message="No risk levels configured." />
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {riskLevels.map((o) => (
                  <span key={o.id} className={`sg-badge ${o.rank >= 70 ? "sg-badge-immediate" : "sg-badge-deep"}`}>
                    {o.name} · rank {o.rank}
                    {o.rank >= 70 ? " (High Priority)" : ""}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </SgPanel>
    </div>
  );
}

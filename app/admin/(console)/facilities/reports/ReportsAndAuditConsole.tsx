"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Printer, RefreshCw, Settings, ShieldCheck, Users } from "lucide-react";
import {
  downloadCsv,
  facilitiesApi,
  formatPaiseInr,
  isUuid,
  rupeesToPaise,
  type FacilitiesReportResponse,
  type FacilityAuditEvent,
  type FacilityStaffRow,
  type FacilityTeam,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  FacKpiCard,
  formatFacDateTime,
} from "../_components/FacilitiesUI";

type ReportsTab = "analytics" | "audit" | "setup";

export default function ReportsAndAuditConsole() {
  const [tab, setTab] = useState<ReportsTab>("analytics");
  const [report, setReport] = useState<FacilitiesReportResponse | null>(null);
  const [auditEvents, setAuditEvents] = useState<FacilityAuditEvent[]>([]);
  const [thresholdRs, setThresholdRs] = useState("10000");
  const [staff, setStaff] = useState<FacilityStaffRow[]>([]);
  const [teams, setTeams] = useState<FacilityTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [auditEntityKind, setAuditEntityKind] = useState("");

  // Staff designation form
  const [staffUserId, setStaffUserId] = useState("");
  const [staffRole, setStaffRole] = useState<FacilityStaffRow["role"]>("technician");
  const [staffTeamId, setStaffTeamId] = useState("");
  const [staffSkills, setStaffSkills] = useState("");

  // Team creation form
  const [teamName, setTeamName] = useState("");
  const [teamLeadId, setTeamLeadId] = useState("");

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilitiesApi.reports({
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setReport(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilitiesApi.audit({
        entity_kind: auditEntityKind || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        limit: 100,
      });
      setAuditEvents(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [auditEntityKind, fromDate, toDate]);

  const loadSetup = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [setRes, staffRes, teamRes] = await Promise.all([
        facilitiesApi.settings.get(),
        facilitiesApi.staff.list(),
        facilitiesApi.teams.list(),
      ]);
      setThresholdRs(String((setRes.approval_threshold_paise ?? 1000000) / 100));
      setStaff(staffRes.items ?? []);
      setTeams(teamRes.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [repRes, audRes, setRes, staffRes, teamRes] = await Promise.all([
          facilitiesApi.reports().catch(() => null),
          facilitiesApi.audit({ limit: 100 }).catch(() => ({ items: [] as FacilityAuditEvent[] })),
          facilitiesApi.settings.get().catch(() => ({ approval_threshold_paise: 1000000 })),
          facilitiesApi.staff.list().catch(() => ({ items: [] as FacilityStaffRow[] })),
          facilitiesApi.teams.list().catch(() => ({ items: [] as FacilityTeam[] })),
        ]);
        if (!active) return;
        setReport(repRes);
        setAuditEvents(audRes.items ?? []);
        setThresholdRs(String((setRes.approval_threshold_paise ?? 1000000) / 100));
        setStaff(staffRes.items ?? []);
        setTeams(teamRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const exportAnalyticsCsv = () => {
    if (!report) return;
    downloadCsv(
      `facilities-analytics-${report.from}-to-${report.to}.csv`,
      ["Category", "Opened", "Completed", "Emergencies", "Preventive", "Corrective", "Avg Hours"],
      report.by_category.map((r) => [
        r.category,
        r.opened,
        r.completed,
        r.emergencies,
        r.preventive,
        r.corrective,
        r.avg_hours_to_complete ?? "",
      ]),
    );
  };

  const exportAuditCsv = () => {
    downloadCsv(
      "facilities-audit-history.csv",
      ["Seq", "Timestamp", "Entity Kind", "Entity ID", "Event", "Actor"],
      auditEvents.map((ev) => [ev.seq, ev.at, ev.entity_kind, ev.entity_id, ev.kind, ev.actor_user_id]),
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await facilitiesApi.settings.save(rupeesToPaise(thresholdRs));
      setNotice(`Principal approval threshold updated to ${formatPaiseInr(saved.approval_threshold_paise)}.`);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(staffUserId)) {
      setError(new Error("Enter a valid Staff User UUID."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        user_id: staffUserId.trim(),
        role: staffRole,
        active: true,
      };
      if (staffTeamId.trim() && isUuid(staffTeamId)) body.team_id = staffTeamId.trim();
      const parsedSkills = staffSkills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (parsedSkills.length > 0) body.skills = parsedSkills;

      await facilitiesApi.staff.save(body);
      setNotice("Facility staff designation saved.");
      setStaffUserId("");
      setStaffSkills("");
      await loadSetup();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        name: teamName.trim(),
      };
      if (teamLeadId.trim() && isUuid(teamLeadId)) body.lead_user_id = teamLeadId.trim();
      await facilitiesApi.teams.create(body);
      setNotice(`Maintenance team "${teamName.trim()}" created.`);
      setTeamName("");
      setTeamLeadId("");
      await loadSetup();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTeam = async (team: FacilityTeam) => {
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.teams.update(team.id, { active: !team.active });
      await loadSetup();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <BarChart3 size={13} aria-hidden />
              Analytics, Audit Trail &amp; Governance
            </span>
            <h1 className="fac-hero-title fac-display">Reports, Audit &amp; Facilities Setup</h1>
            <p className="fac-hero-subtitle">
              Inspect category turnaround, vendor spend, repeat asset breakdowns, immutable audit logs, formula-safe
              CSV exports, and principal approval thresholds.
            </p>
          </div>
          <div className="fac-hero-actions">
            <button type="button" className="fac-btn fac-btn-ghost" onClick={() => window.print()}>
              <Printer size={15} aria-hidden />
              Print Report
            </button>
          </div>
        </div>
      </section>

      <div className="fac-tabs fac-no-print" role="tablist" aria-label="Reports and setup tabs">
        <button type="button" className="fac-tab" data-active={tab === "analytics"} onClick={() => setTab("analytics")}>
          <BarChart3 size={15} aria-hidden />
          Analytics
        </button>
        <button type="button" className="fac-tab" data-active={tab === "audit"} onClick={() => setTab("audit")}>
          <ShieldCheck size={15} aria-hidden />
          Audit History ({auditEvents.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "setup"} onClick={() => setTab("setup")}>
          <Settings size={15} aria-hidden />
          Setup, Staff &amp; Teams
        </button>
      </div>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice
        error={error}
        onRetry={() => {
          if (tab === "analytics") void loadAnalytics();
          else if (tab === "audit") void loadAudit();
          else void loadSetup();
        }}
      />

      {tab === "analytics" ? (
        <>
          <div className="fac-card fac-no-print" style={{ padding: "0.9rem 1.2rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem" }}>
              <input type="date" className="fac-input" style={{ width: "auto" }} aria-label="From date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <input type="date" className="fac-input" style={{ width: "auto" }} aria-label="To date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadAnalytics()}>
                <RefreshCw size={14} aria-hidden />
                Refresh Window
              </button>
              <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" disabled={!report} onClick={exportAnalyticsCsv}>
                <Download size={14} aria-hidden />
                Export CSV
              </button>
            </div>
          </div>

          {loading ? (
            <div className="fac-skeleton" style={{ height: 180 }} />
          ) : report ? (
            <>
              <div className="fac-kpi-grid">
                <FacKpiCard label="Total Maintenance Spend" value={formatPaiseInr(report.cost_total_paise)} hint={`${report.from} to ${report.to}`} tone="navy" />
                <FacKpiCard label="Categories Tracked" value={report.by_category.length} hint="Work orders by discipline" tone="blue" />
                <FacKpiCard label="Active Vendors" value={report.by_vendor.length} hint="External contractor spend" tone="teal" />
                <FacKpiCard label="Repeat Breakdowns" value={report.repeat_breakdowns.length} hint="Assets requiring replacement review" tone={report.repeat_breakdowns.length > 0 ? "coral" : "teal"} />
              </div>

              <div className="fac-grid-2">
                <section className="fac-card">
                  <div className="fac-card-header">
                    <div>
                      <h2 className="fac-card-title fac-display">Work Orders by Category</h2>
                    </div>
                  </div>
                  {report.by_category.length === 0 ? (
                    <FacEmptyState title="No category data" description="No work orders fell inside the selected date window." />
                  ) : (
                    <div className="fac-table-wrap">
                      <table className="fac-table">
                        <thead>
                          <tr>
                            <th>Category</th>
                            <th>Opened</th>
                            <th>Completed</th>
                            <th>Emerg.</th>
                            <th>Avg Hrs</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.by_category.map((r) => (
                            <tr key={r.category}>
                              <td style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{r.category.replace(/_/g, " ")}</td>
                              <td className="fac-tabular">{r.opened}</td>
                              <td className="fac-tabular">{r.completed}</td>
                              <td className="fac-tabular">{r.emergencies}</td>
                              <td className="fac-tabular">{r.avg_hours_to_complete != null ? r.avg_hours_to_complete.toFixed(1) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="fac-card">
                  <div className="fac-card-header">
                    <div>
                      <h2 className="fac-card-title fac-display">Vendor Spend &amp; Repeat Breakdowns</h2>
                    </div>
                  </div>
                  {report.by_vendor.length > 0 ? (
                    <div className="fac-table-wrap">
                      <table className="fac-table">
                        <thead>
                          <tr>
                            <th>Vendor</th>
                            <th>Work Orders</th>
                            <th>Spend</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.by_vendor.map((v) => (
                            <tr key={v.vendor_id}>
                              <td style={{ fontWeight: 700 }}>{v.name}</td>
                              <td className="fac-tabular">{v.work_orders}</td>
                              <td className="fac-tabular">{formatPaiseInr(v.spend_paise)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <FacEmptyState title="No vendor spend in window" description="Vendor spend will appear once contractor costs are approved." />
                  )}

                  {report.repeat_breakdowns.length > 0 ? (
                    <div style={{ marginTop: "0.75rem" }}>
                      <div className="fac-label" style={{ marginBottom: "0.4rem" }}>
                        Repeat Asset Breakdowns
                      </div>
                      {report.repeat_breakdowns.map((rb) => (
                        <div key={rb.asset_id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.83rem", padding: "0.3rem 0" }}>
                          <span>
                            <strong>{rb.asset_tag}</strong> — {rb.name}
                          </span>
                          <FacBadge tone="coral">{rb.breakdowns} breakdowns</FacBadge>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </section>
              </div>
            </>
          ) : (
            <FacEmptyState title="Analytics unavailable" description="Load analytics with manager or principal facilities access." />
          )}
        </>
      ) : null}

      {tab === "audit" ? (
        <section className="fac-card">
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display">Immutable Facilities Audit Trail</h2>
              <p className="fac-card-desc">Sequential event log across requests, work orders, parts, costs, and compliance.</p>
            </div>
            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <input
                className="fac-input"
                style={{ width: "170px" }}
                placeholder="Entity kind (optional)"
                value={auditEntityKind}
                onChange={(e) => setAuditEntityKind(e.target.value)}
              />
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadAudit()}>
                Filter
              </button>
              <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" onClick={exportAuditCsv}>
                <Download size={14} aria-hidden />
                Export CSV
              </button>
            </div>
          </div>
          {auditEvents.length === 0 ? (
            <FacEmptyState title="No audit events found" description="Try clearing your entity or date filters." />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>Seq</th>
                    <th>Timestamp</th>
                    <th>Entity</th>
                    <th>Event</th>
                    <th>Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEvents.map((ev) => (
                    <tr key={ev.seq}>
                      <td className="fac-tabular">#{ev.seq}</td>
                      <td className="fac-tabular" style={{ whiteSpace: "nowrap" }}>
                        {formatFacDateTime(ev.at)}
                      </td>
                      <td>
                        <FacBadge tone="navy">{ev.entity_kind}</FacBadge>
                      </td>
                      <td style={{ fontWeight: 600 }}>{ev.kind.replace(/_/g, " ")}</td>
                      <td style={{ fontSize: "0.78rem", color: "var(--fac-muted)" }}>{ev.actor_user_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "setup" ? (
        <div className="fac-grid-2">
          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Principal Approval Threshold</h2>
                  <p className="fac-card-desc">Work orders estimated above this amount automatically require principal approval.</p>
                </div>
              </div>
              <form onSubmit={(e) => void handleSaveSettings(e)} style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end", flexWrap: "wrap" }}>
                <div className="fac-field" style={{ flex: "1 1 180px" }}>
                  <label className="fac-label" htmlFor="set-thresh">
                    Threshold Amount (₹)
                  </label>
                  <input id="set-thresh" type="number" min={0} step="1" className="fac-input" required value={thresholdRs} onChange={(e) => setThresholdRs(e.target.value)} />
                </div>
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Threshold
                </button>
              </form>
            </section>

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">
                    <Users size={16} aria-hidden />
                    Facility Staff Designations ({staff.length})
                  </h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleSaveStaff(e)} className="fac-form-grid">
                <div className="fac-field">
                  <label className="fac-label" htmlFor="st-user">
                    User UUID *
                  </label>
                  <input id="st-user" className="fac-input" required placeholder="Staff user UUID" value={staffUserId} onChange={(e) => setStaffUserId(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="st-role">
                    Facility Role
                  </label>
                  <select id="st-role" className="fac-select" value={staffRole} onChange={(e) => setStaffRole(e.target.value as FacilityStaffRow["role"])}>
                    <option value="manager">Manager</option>
                    <option value="technician">Technician</option>
                    <option value="inspector">Inspector</option>
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="st-team">
                    Team
                  </label>
                  <select id="st-team" className="fac-select" value={staffTeamId} onChange={(e) => setStaffTeamId(e.target.value)}>
                    <option value="">Optional team</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="st-skills">
                    Skills (comma-separated)
                  </label>
                  <input id="st-skills" className="fac-input" placeholder="electrical, hvac" value={staffSkills} onChange={(e) => setStaffSkills(e.target.value)} />
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Save Designation
                  </button>
                </div>
              </form>
            </section>
          </div>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Maintenance Teams ({teams.length})</h2>
                <p className="fac-card-desc">Organize internal technicians into specialized campus maintenance teams.</p>
              </div>
            </div>
            {teams.length > 0 ? (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Team</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((t) => (
                      <tr key={t.id}>
                        <td style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{t.name}</td>
                        <td>
                          <FacBadge tone={t.active ? "teal" : "neutral"}>{t.active ? "active" : "inactive"}</FacBadge>
                        </td>
                        <td>
                          <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void handleToggleTeam(t)}>
                            {t.active ? "Deactivate" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <form onSubmit={(e) => void handleCreateTeam(e)} className="fac-form-grid" style={{ borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.85rem" }}>
              <div className="fac-field">
                <label className="fac-label" htmlFor="tm-name">
                  New Team Name *
                </label>
                <input id="tm-name" className="fac-input" required placeholder="Electrical & HVAC Squad" value={teamName} onChange={(e) => setTeamName(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="tm-lead">
                  Lead User UUID (optional)
                </label>
                <input id="tm-lead" className="fac-input" placeholder="User UUID" value={teamLeadId} onChange={(e) => setTeamLeadId(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Create Team
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}

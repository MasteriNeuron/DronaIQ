"use client";

import { useCallback, useEffect, useState } from "react";
import {
  IT_DUTY_ROLES,
  ItApiError,
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  itApi,
  type ItAuditTrailEntry,
  type ItDuty,
  type ItDutyRole,
  type ItReportData,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ItAssetsUI";

function KeyValueList({ data, emptyMessage }: { data: Record<string, number>; emptyMessage: string }) {
  const entries = Object.entries(data);
  if (entries.length === 0) return <EmptyState message={emptyMessage} />;
  return (
    <div className="itm-table-wrap">
      <table className="itm-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Count</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <td>{formatLabel(k)}</td>
              <td className="itm-tabular">
                <strong>{v}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ItReportsAndGovernancePage() {
  const [myDuties, setMyDuties] = useState<ItDuty[]>([]);
  const [campusFilter, setCampusFilter] = useState("");
  const [report, setReport] = useState<ItReportData | null>(null);
  const [reportDenied, setReportDenied] = useState(false);

  // Audit trail
  const [trail, setTrail] = useState<ItAuditTrailEntry[]>([]);
  const [trailAssetId, setTrailAssetId] = useState("");
  const [trailLimit, setTrailLimit] = useState("50");
  const [trailLoaded, setTrailLoaded] = useState(false);

  // Duties governance (principal / super admin)
  const [allDuties, setAllDuties] = useState<ItDuty[] | null>(null);
  const [dutiesDenied, setDutiesDenied] = useState(false);
  const [grantUserId, setGrantUserId] = useState("");
  const [grantRole, setGrantRole] = useState<ItDutyRole>("technician");
  const [grantCampusId, setGrantCampusId] = useState("");
  const [grantExpiresAt, setGrantExpiresAt] = useState("");

  // Settings (IT admin or principal)
  const [allowStudentAssignment, setAllowStudentAssignment] = useState<boolean | null>(null);
  const [settingsDenied, setSettingsDenied] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveItCapabilities(myDuties);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setReportDenied(false);
    setDutiesDenied(false);
    setSettingsDenied(false);
    try {
      const dutiesRes = await itApi.myDuties().catch(() => [] as ItDuty[]);
      setMyDuties(dutiesRes);
      const c = deriveItCapabilities(dutiesRes);

      if (c.canViewReports) {
        try {
          const rep = await itApi.report(campusFilter.trim() || undefined);
          setReport(rep);
        } catch (err) {
          if (err instanceof ItApiError && err.status === 403) {
            setReportDenied(true);
            setReport(null);
          } else {
            throw err;
          }
        }
      } else {
        setReportDenied(true);
        setReport(null);
      }

      // Principal / super admin may manage IT duties even without an IT duty
      try {
        const list = await itApi.duties();
        setAllDuties(list);
      } catch (err) {
        if (err instanceof ItApiError && err.status === 403) {
          setDutiesDenied(true);
          setAllDuties(null);
        }
      }

      // Settings (IT admin or principal)
      try {
        const s = await itApi.settings();
        setAllowStudentAssignment(s.allow_student_assignment);
      } catch (err) {
        if (err instanceof ItApiError && err.status === 403) {
          setSettingsDenied(true);
          setAllowStudentAssignment(null);
        }
      }
    } catch (e) {
      setError(e instanceof ItApiError ? e.message : "Failed to load IT reports.");
    } finally {
      setLoading(false);
    }
  }, [campusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  async function handleLoadAuditTrail(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const rows = await itApi.auditTrail({
        asset_id: trailAssetId.trim() || undefined,
        limit: Number(trailLimit) || 50,
      });
      setTrail(rows);
      setTrailLoaded(true);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not load IT audit trail.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGrantDuty(e: React.FormEvent) {
    e.preventDefault();
    if (!grantUserId.trim()) {
      setError("User ID (UUID) is required to grant an IT duty.");
      return;
    }
    if (grantRole === "external_technician" && !grantExpiresAt.trim()) {
      setError("External technician duties require an expiry timestamp (ISO datetime).");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.assignDuty({
        user_id: grantUserId.trim(),
        role: grantRole,
        campus_id: grantCampusId.trim() || undefined,
        expires_at: grantExpiresAt.trim() ? new Date(grantExpiresAt).toISOString() : undefined,
      });
      setNotice(`Granted ${formatLabel(grantRole)} duty.`);
      setGrantUserId("");
      setGrantCampusId("");
      setGrantExpiresAt("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not grant IT duty.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEndDuty(dutyId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.endDuty(dutyId);
      setNotice("IT duty ended.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not end IT duty.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStudentAssignment() {
    if (allowStudentAssignment === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await itApi.saveSettings(!allowStudentAssignment);
      setAllowStudentAssignment(updated.allow_student_assignment);
      setNotice(
        updated.allow_student_assignment
          ? "Student device assignment policy enabled."
          : "Student device assignment policy disabled.",
      );
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not update module settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="IT Reports, Audit Trail & Governance"
        subtitle="Operational metrics across inventory, warranties, repairs, classroom readiness, immutable audit trail access, and explicit IT duty assignments."
        actions={
          <div className="itm-actions">
            <input
              className="itm-input"
              aria-label="Filter report by Campus ID"
              placeholder="Campus UUID (optional)"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
            <button type="button" className="itm-btn itm-btn-primary" onClick={() => void loadAll()} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh Report"}
            </button>
          </div>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <IntegrationBoundaryNote message="Integration boundaries: M17 does not expose stock-to-asset or spare-part issuance; M30 has no connected MDM/endpoint provider (manual posture is never reported as provider-verified); M29 has no IT asset action adapter; M26 and M38 are not integrated; there is deliberately no public QR route." />

      {reportDenied ? (
        <Banner
          kind="info"
          message="IT operational reports require an explicit IT duty (IT Admin, Campus IT Admin, Asset Manager, Finance Viewer, or Auditor). Principal and general school admin roles do not carry implicit IT reporting access."
        />
      ) : report ? (
        <>
          <div className="itm-kpi-grid">
            <KpiCard label="Total Assets" value={report.total} note={`${report.assigned} assigned · ${report.available} available`} />
            <KpiCard
              label="Damaged / Restricted"
              value={`${report.damaged} / ${report.restricted}`}
              accent={report.damaged > 0 || report.restricted > 0 ? "danger" : "default"}
              note="Active condition or security holds"
            />
            <KpiCard
              label="Repairs (Open / Total)"
              value={`${report.repairs.open} / ${report.repairs.total}`}
              accent={report.repairs.open > 0 ? "gold" : "success"}
              note={
                report.repairs.median_turnaround_hours !== null
                  ? `Median turnaround ${report.repairs.median_turnaround_hours}h · ${report.repairs.downtime_hours}h downtime`
                  : `${report.repairs.downtime_hours}h recorded downtime`
              }
            />
            <KpiCard
              label="Classroom Readiness"
              value={`${report.classroom_readiness.ready} / ${report.classroom_readiness.rooms}`}
              accent="success"
              note="Rooms passing 4-point check"
            />
            <KpiCard
              label="Warranty Expiring (60d)"
              value={report.warranty_expiring_60d}
              accent={report.warranty_expiring_60d > 0 ? "gold" : "default"}
              note={`${report.warranty_expired} already expired`}
            />
            <KpiCard
              label="Contracts Expiring (60d)"
              value={report.contracts_expiring_60d}
              accent={report.contracts_expiring_60d > 0 ? "gold" : "default"}
              note="AMC & extended warranties"
            />
          </div>

          <div className="itm-split">
            <GlassCard title="Assets by Type">
              <KeyValueList data={report.by_type} emptyMessage="No assets registered." />
            </GlassCard>
            <GlassCard title="Assets by Lifecycle State">
              <KeyValueList data={report.by_lifecycle} emptyMessage="No lifecycle data." />
            </GlassCard>
          </div>

          <div className="itm-split">
            <GlassCard title="M17 Procurement Linkage">
              <div className="itm-kpi-grid">
                <KpiCard label="Linked to M17 Fixed Asset" value={report.procurement_links.with_finance_record} accent="success" />
                <KpiCard label="Purchase Ref Only" value={report.procurement_links.with_purchase_ref_only} accent="gold" />
                <KpiCard label="Unlinked" value={report.procurement_links.unlinked} />
              </div>
            </GlassCard>

            <GlassCard title="Provider Security Compliance">
              {report.compliance ? (
                <div className="itm-kpi-grid">
                  <KpiCard label="Provider Compliant" value={report.compliance.provider_compliant} accent="success" />
                  <KpiCard
                    label="Provider Non-Compliant"
                    value={report.compliance.provider_non_compliant}
                    accent={report.compliance.provider_non_compliant > 0 ? "danger" : "default"}
                  />
                  <KpiCard
                    label="No Provider Data"
                    value={report.compliance.no_provider_data}
                    accent="gold"
                    note="Manual records excluded from verified count"
                  />
                </div>
              ) : (
                <EmptyState message="Provider compliance figures are restricted to security-permitted duties or unavailable without a connected MDM provider." />
              )}
            </GlassCard>
          </div>

          <div className="itm-split">
            <GlassCard title="Audit Campaigns by Status">
              <KeyValueList data={report.audits} emptyMessage="No audit campaigns recorded yet." />
            </GlassCard>
            <GlassCard title="Software Licence Utilisation">
              {report.licences.length === 0 ? (
                <EmptyState message="No software licences recorded." />
              ) : (
                <div className="itm-table-wrap">
                  <table className="itm-table">
                    <thead>
                      <tr>
                        <th>Software ID</th>
                        <th>Seats Used / Total</th>
                        <th>Valid To</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.licences.map((lic, idx) => (
                        <tr key={`${lic.software_id}-${idx}`}>
                          <td className="itm-mono">{formatShortId(lic.software_id)}</td>
                          <td className="itm-tabular">
                            {lic.in_use} / {lic.seats ?? "Unlimited"}
                          </td>
                          <td className="itm-tabular">{lic.valid_to ?? "Perpetual"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </div>
        </>
      ) : null}

      <GlassCard
        title="Immutable IT Audit Trail"
        actions={
          caps.canViewAuditTrail ? (
            <button
              type="button"
              className="itm-btn itm-btn-primary itm-btn-sm"
              disabled={busy}
              onClick={() => void handleLoadAuditTrail()}
            >
              {trailLoaded ? "Reload Trail" : "Load Audit Trail"}
            </button>
          ) : null
        }
      >
        {!caps.canViewAuditTrail ? (
          <EmptyState message="Audit trail access is restricted strictly to IT Admin and Auditor duties." />
        ) : (
          <div className="itm-stack">
            <Banner
              kind="warn"
              message="Audit trail reads are themselves recorded in the immutable log. Load only when needed for review or investigation."
            />
            <form className="itm-form-grid" onSubmit={(e) => void handleLoadAuditTrail(e)}>
              <label className="itm-field">
                <span>Filter by Asset ID (optional UUID)</span>
                <input
                  className="itm-input"
                  value={trailAssetId}
                  onChange={(e) => setTrailAssetId(e.target.value)}
                  placeholder="Asset UUID"
                />
              </label>
              <label className="itm-field">
                <span>Row Limit</span>
                <select className="itm-select" value={trailLimit} onChange={(e) => setTrailLimit(e.target.value)}>
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="200">200</option>
                </select>
              </label>
            </form>

            {!trailLoaded ? (
              <EmptyState message="Click 'Load Audit Trail' to query immutable M36 events." />
            ) : trail.length === 0 ? (
              <EmptyState message="No audit trail entries matched this filter." />
            ) : (
              <div className="itm-table-wrap">
                <table className="itm-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>Asset</th>
                      <th>Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trail.map((row, i) => (
                      <tr key={`${row.at}-${row.action}-${i}`}>
                        <td className="itm-tabular">{formatDateTime(row.at)}</td>
                        <td>
                          <strong>{row.action}</strong>
                        </td>
                        <td className="itm-mono">{formatShortId(row.actor_user_id)}</td>
                        <td className="itm-mono">{formatShortId(row.asset_id)}</td>
                        <td className="itm-mono">
                          {row.ref_type ? `${row.ref_type}:${formatShortId(row.ref_id)}` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      <div className="itm-split">
        <GlassCard title="IT Duty Governance (Principal / Super Admin)">
          {dutiesDenied || allDuties === null ? (
            <EmptyState message="Only Principal or Super Admin accounts can view and grant M36 IT duties." />
          ) : (
            <div className="itm-stack">
              <Banner
                kind="info"
                message="Zero implicit IT powers: every IT operator must hold an explicit active duty. Principals cannot self-grant IT Admin or Campus IT Admin; external technicians require an expiry timestamp."
              />
              <form className="itm-subpanel" onSubmit={(e) => void handleGrantDuty(e)}>
                <div className="itm-form-grid">
                  <label className="itm-field">
                    <span>User ID (UUID) *</span>
                    <input
                      className="itm-input"
                      value={grantUserId}
                      onChange={(e) => setGrantUserId(e.target.value)}
                      placeholder="Target staff/technician UUID"
                      required
                    />
                  </label>
                  <label className="itm-field">
                    <span>IT Duty Role *</span>
                    <select
                      className="itm-select"
                      value={grantRole}
                      onChange={(e) => setGrantRole(e.target.value as ItDutyRole)}
                    >
                      {IT_DUTY_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="itm-field">
                    <span>Campus ID (optional UUID)</span>
                    <input
                      className="itm-input"
                      value={grantCampusId}
                      onChange={(e) => setGrantCampusId(e.target.value)}
                      placeholder="Scope duty to one campus"
                    />
                  </label>
                  <label className="itm-field">
                    <span>
                      Expires At {grantRole === "external_technician" ? "(Required)" : "(Optional)"}
                    </span>
                    <input
                      className="itm-input"
                      type="datetime-local"
                      value={grantExpiresAt}
                      onChange={(e) => setGrantExpiresAt(e.target.value)}
                      required={grantRole === "external_technician"}
                    />
                  </label>
                </div>
                <button type="submit" className="itm-btn itm-btn-primary itm-btn-sm" disabled={busy}>
                  Grant IT Duty
                </button>
              </form>

              {allDuties.length === 0 ? (
                <EmptyState message="No IT duties have been granted yet." />
              ) : (
                <div className="itm-table-wrap">
                  <table className="itm-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Role</th>
                        <th>Campus</th>
                        <th>Status</th>
                        <th>Expires</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allDuties.map((d) => (
                        <tr key={d.id}>
                          <td className="itm-mono">{formatShortId(d.user_id)}</td>
                          <td>
                            <strong>{formatLabel(d.role)}</strong>
                          </td>
                          <td className="itm-mono">{d.campus_id ? formatShortId(d.campus_id) : "School-wide"}</td>
                          <td>
                            <StatusPill status={d.status} />
                          </td>
                          <td className="itm-tabular">{d.expires_at ? formatDateTime(d.expires_at) : "None"}</td>
                          <td>
                            {d.status === "active" ? (
                              <button
                                type="button"
                                className="itm-btn itm-btn-danger itm-btn-sm"
                                disabled={busy}
                                onClick={() => void handleEndDuty(d.id)}
                              >
                                End Duty
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </GlassCard>

        <GlassCard title="Module Policy Settings">
          {settingsDenied || allowStudentAssignment === null ? (
            <EmptyState message="Module policy settings are restricted to IT Admin and Principal accounts." />
          ) : (
            <div className="itm-stack">
              <div className="itm-meta-row">
                <span>
                  Student Device Assignment:{" "}
                  <StatusPill status={allowStudentAssignment ? "active" : "unavailable"} />
                </span>
              </div>
              <p className="itm-muted">
                When disabled, assigning IT devices directly to students is blocked at the database layer. Only staff,
                classroom, and lab assignments are permitted.
              </p>
              <div className="itm-actions">
                <button
                  type="button"
                  className={allowStudentAssignment ? "itm-btn itm-btn-danger" : "itm-btn itm-btn-primary"}
                  disabled={busy}
                  onClick={() => void handleToggleStudentAssignment()}
                >
                  {allowStudentAssignment ? "Disable Student Assignments" : "Enable Student Assignments"}
                </button>
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}

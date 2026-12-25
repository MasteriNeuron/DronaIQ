"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CMP_DUTY_ROLES,
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  type CmpDuty,
  type CmpDutyRole,
} from "../../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../../_components/ComplianceUI";

interface AccountabilityData {
  departments: Array<{ department: string; obligations: number; evidence: number; open_findings: number }>;
  duty_holders: Array<{ role: string; campus_id?: string | null; department?: string | null; user_id: string }>;
}

export default function ResponsibilitiesPage() {
  const [myDuties, setMyDuties] = useState<CmpDuty[]>([]);
  const [allDuties, setAllDuties] = useState<CmpDuty[] | null>(null);
  const [dutiesDenied, setDutiesDenied] = useState(false);
  const [accountability, setAccountability] = useState<AccountabilityData | null>(null);
  const [campusFilter, setCampusFilter] = useState("");

  // Grant duty form (Principal / Super Admin)
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<CmpDutyRole>("reviewer");
  const [campusId, setCampusId] = useState("");
  const [department, setDepartment] = useState("");
  const [frameworkId, setFrameworkId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(myDuties);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDutiesDenied(false);
    try {
      const mine = await cmpApi.myDuties().catch(() => [] as CmpDuty[]);
      setMyDuties(mine);
      const c = deriveCmpCapabilities(mine);

      if (c.canViewReports) {
        const rep = await cmpApi
          .report({ kind: "accountability", campus_id: campusFilter.trim() || undefined })
          .catch(() => null);
        setAccountability((rep?.data as AccountabilityData | undefined) ?? null);
      } else {
        setAccountability(null);
      }

      try {
        const list = await cmpApi.duties();
        setAllDuties(list);
      } catch (err) {
        if (err instanceof CmpApiError && err.status === 403) {
          setDutiesDenied(true);
          setAllDuties(null);
        }
      }
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load accountability data.");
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

  async function handleGrantDuty(e: React.FormEvent) {
    e.preventDefault();
    if (!userId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.assignDuty({
        user_id: userId.trim(),
        role,
        campus_id: campusId.trim() || undefined,
        department: department.trim() || undefined,
        framework_id: frameworkId.trim() || undefined,
        expires_at: expiresAt.trim() ? new Date(expiresAt).toISOString() : undefined,
      });
      setNotice(`Granted ${formatLabel(role)} duty.`);
      setUserId("");
      setCampusId("");
      setDepartment("");
      setFrameworkId("");
      setExpiresAt("");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not grant compliance duty.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEndDuty(dutyId: string) {
    setBusy(true);
    setError(null);
    try {
      await cmpApi.endDuty(dutyId);
      setNotice("Compliance duty ended.");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not end duty.");
    } finally {
      setBusy(false);
    }
  }

  const depts = accountability?.departments ?? [];
  const holders = accountability?.duty_holders ?? [];

  return (
    <div className="cmp-stack">
      <PageHero
        title="Department & Campus Accountability"
        subtitle="Track compliance duties, department obligation and evidence ownership, campus compliance coordinators, reviewers, and authorised signatories using existing M13 staff and M28 campus references."
        actions={
          <div className="cmp-actions">
            <input
              className="cmp-input"
              aria-label="Filter accountability by campus UUID"
              placeholder="Campus UUID (optional)"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
            <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => void loadAll()} disabled={loading}>
              Refresh
            </button>
          </div>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Departments Tracked" value={depts.length} />
        <KpiCard label="Active Duty Holders" value={holders.length || (allDuties?.filter((d) => d.status === "active").length ?? 0)} accent="gold" />
        <KpiCard label="My Active Duties" value={myDuties.filter((d) => d.status === "active").length} accent="success" />
      </div>

      <div className="cmp-split">
        <GlassCard title="Department Responsibility Summary">
          {!caps.canViewReports ? (
            <EmptyState message="Department accountability reports require a reporting-permitted compliance duty." />
          ) : depts.length === 0 ? (
            <EmptyState message="No department obligation, evidence, or finding load recorded yet." />
          ) : (
            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Obligations</th>
                    <th>Active Evidence</th>
                    <th>Open Findings</th>
                  </tr>
                </thead>
                <tbody>
                  {depts.map((d) => (
                    <tr key={d.department}>
                      <td><strong>{formatLabel(d.department)}</strong></td>
                      <td className="cmp-tabular">{d.obligations}</td>
                      <td className="cmp-tabular">{d.evidence}</td>
                      <td className="cmp-tabular">{d.open_findings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="M37 Duty Governance (Principal / Super Admin)">
          {dutiesDenied || allDuties === null ? (
            <EmptyState message="Viewing or managing the full M37 duty register requires Principal, Super Admin, Compliance Admin, or Internal Auditor access." />
          ) : (
            <div className="cmp-stack">
              <Banner
                kind="info"
                message="Zero implicit access: principals, admins, and teachers have no compliance powers without an explicit M37 duty. Nobody can self-grant Compliance Admin, Accreditation Coordinator, Signatory, or Trust Admin. External Assessor duties expire within 120 days."
              />
              <form className="cmp-subpanel" onSubmit={(e) => void handleGrantDuty(e)}>
                <h3 className="cmp-subtitle">Grant Compliance Duty</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Staff User UUID (M13) *</span>
                    <input className="cmp-input" value={userId} onChange={(e) => setUserId(e.target.value)} required />
                  </label>
                  <label className="cmp-field">
                    <span>Duty Role *</span>
                    <select className="cmp-select" value={role} onChange={(e) => setRole(e.target.value as CmpDutyRole)}>
                      {CMP_DUTY_ROLES.map((r) => (
                        <option key={r} value={r}>{formatLabel(r)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Campus UUID {role === "campus_coordinator" ? "(Required)" : "(Optional)"}</span>
                    <input className="cmp-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} required={role === "campus_coordinator"} />
                  </label>
                  <label className="cmp-field">
                    <span>Department {role === "evidence_owner" ? "(Required)" : "(Optional)"}</span>
                    <input className="cmp-input" value={department} onChange={(e) => setDepartment(e.target.value)} required={role === "evidence_owner"} />
                  </label>
                  {role === "external_assessor" ? (
                    <>
                      <label className="cmp-field">
                        <span>Framework UUID (Required) *</span>
                        <input className="cmp-input" value={frameworkId} onChange={(e) => setFrameworkId(e.target.value)} required />
                      </label>
                      <label className="cmp-field">
                        <span>Expires At (≤120 days) *</span>
                        <input className="cmp-input" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
                      </label>
                    </>
                  ) : null}
                </div>
                <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                  Grant Duty
                </button>
              </form>

              {allDuties.length === 0 ? (
                <EmptyState message="No compliance duties have been granted yet." />
              ) : (
                <div className="cmp-table-wrap">
                  <table className="cmp-table">
                    <thead>
                      <tr>
                        <th>Staff</th>
                        <th>Role</th>
                        <th>Scope</th>
                        <th>Status</th>
                        <th>Expires</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allDuties.map((d) => (
                        <tr key={d.id}>
                          <td className="cmp-mono">{formatShortId(d.user_id)}</td>
                          <td><strong>{formatLabel(d.role)}</strong></td>
                          <td className="cmp-mono">
                            {d.campus_id ? `Campus ${formatShortId(d.campus_id)}` : d.department ? `Dept: ${d.department}` : "School-wide"}
                          </td>
                          <td><StatusPill status={d.status} /></td>
                          <td className="cmp-tabular">{d.expires_at ? formatDateTime(d.expires_at) : "—"}</td>
                          <td>
                            {d.status === "active" ? (
                              <button type="button" className="cmp-btn cmp-btn-danger cmp-btn-sm" disabled={busy} onClick={() => void handleEndDuty(d.id)}>
                                End
                              </button>
                            ) : "—"}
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
      </div>
    </div>
  );
}

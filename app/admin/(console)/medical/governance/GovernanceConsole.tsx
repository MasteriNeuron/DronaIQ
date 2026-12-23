"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Download,
  FileSearch,
  Printer,
  RefreshCw,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import {
  downloadCsv,
  isUuid,
  medicalApi,
  type AccessLogEntry,
  type MedicalDesignation,
  type MedicalReportResponse,
} from "../_lib/api";
import {
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
} from "../_components/MedicalUI";

type GovTab = "designations" | "reports" | "audit";

export function GovernanceConsole() {
  const [tab, setTab] = useState<GovTab>("designations");
  const [designations, setDesignations] = useState<MedicalDesignation[]>([]);
  const [reportKind, setReportKind] = useState<"visits" | "incidents" | "immunization" | "welfare" | "inventory">("visits");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportData, setReportData] = useState<MedicalReportResponse | null>(null);
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [logCategory, setLogCategory] = useState("");
  const [logEmergencyOnly, setLogEmergencyOnly] = useState(false);

  const [desUserId, setDesUserId] = useState("");
  const [desRole, setDesRole] = useState<"medical" | "counsellor" | "safeguarding">("medical");
  const [desCampusId, setDesCampusId] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDesignations = useCallback(async () => {
    setError(null);
    try {
      const res = await medicalApi.designations.list();
      setDesignations(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReport = useCallback(
    async (kind = reportKind, from = reportFrom, to = reportTo) => {
      setBusy(true);
      setError(null);
      try {
        const res = await medicalApi.reports({
          report: kind,
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
        });
        setReportData(res);
      } catch (err) {
        setError(err);
      } finally {
        setBusy(false);
      }
    },
    [reportKind, reportFrom, reportTo],
  );

  const loadAuditLogs = useCallback(
    async (cat = logCategory, emerg = logEmergencyOnly) => {
      setBusy(true);
      setError(null);
      try {
        const res = await medicalApi.accessLog({
          limit: 100,
          ...(cat ? { category: cat } : {}),
          ...(emerg ? { emergency: "true" } : {}),
        });
        setLogs(res.items ?? []);
      } catch (err) {
        setError(err);
      } finally {
        setBusy(false);
      }
    },
    [logCategory, logEmergencyOnly],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await medicalApi.designations.list();
        if (active) setDesignations(res.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveDesignation = async (
    userId: string,
    role: "medical" | "counsellor" | "safeguarding",
    campusId: string | null,
    action: "grant" | "revoke",
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await medicalApi.designations.save({
        user_id: userId,
        role,
        campus_id: campusId,
        action,
      });
      setNotice(`Designation ${action === "grant" ? "granted" : "revoked"} (${role}).`);
      await loadDesignations();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <ShieldCheck size={13} aria-hidden />
              Principal Governance &amp; Privacy Oversight
            </span>
            <h1 className="med-hero-title med-display">Designations, Analytics &amp; Restricted Access Audit</h1>
            <p className="med-hero-subtitle">
              Manage designated medical staff, counsellors, and safeguarding officers; review privacy-suppressed
              health &amp; safety reports (&lt;5 suppression); and audit every clinical and emergency access.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="Principal-Only Audit Log" />
            <button type="button" className="med-btn med-btn-ghost med-no-print" onClick={() => window.print()}>
              <Printer size={15} aria-hidden />
              Print Report
            </button>
          </div>
        </div>
      </section>

      <div className="med-tabs" role="tablist" aria-label="Governance sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "designations"}
          data-active={tab === "designations" ? "true" : "false"}
          className="med-tab"
          onClick={() => setTab("designations")}
        >
          <UserCog size={15} aria-hidden />
          Staff Designations ({designations.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reports"}
          data-active={tab === "reports" ? "true" : "false"}
          className="med-tab"
          onClick={() => {
            setTab("reports");
            if (!reportData) void loadReport();
          }}
        >
          <BarChart3 size={15} aria-hidden />
          Health &amp; Safety Analytics
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "audit"}
          data-active={tab === "audit" ? "true" : "false"}
          className="med-tab"
          onClick={() => {
            setTab("audit");
            if (logs.length === 0) void loadAuditLogs();
          }}
        >
          <FileSearch size={15} aria-hidden />
          Restricted Access Audit Log
        </button>
      </div>

      {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
      {error ? <MedErrorNotice error={error} /> : null}

      {tab === "designations" ? (
        <div className="med-grid-2">
          <section className="med-card">
            <div className="med-card-header">
              <div>
                <h2 className="med-card-title med-display">Active M22 Staff Designations</h2>
                <p className="med-card-desc">
                  Designations control access to clinical records, counselling cases, and safeguarding queues.
                </p>
              </div>
              <button type="button" className="med-btn med-btn-secondary med-btn-sm" onClick={() => void loadDesignations()}>
                <RefreshCw size={14} aria-hidden />
                Refresh
              </button>
            </div>
            {loading ? (
              <div className="med-skeleton" style={{ height: 140 }} />
            ) : designations.length === 0 ? (
              <MedEmptyState
                icon={<UserCog size={26} />}
                title="No designations listed"
                description="Grant medical, counsellor, or safeguarding designations to authorized staff on the right."
              />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Staff Member</th>
                      <th>Role</th>
                      <th>Scope</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {designations.map((d) => (
                      <tr key={d.id}>
                        <td className="med-tabular">
                          <div style={{ fontWeight: 600 }}>{d.user_name ?? d.user_id.slice(0, 8)}</div>
                          <div style={{ fontSize: "0.73rem", color: "var(--med-muted)" }}>{d.user_id}</div>
                        </td>
                        <td>
                          <MedBadge tone={d.role === "safeguarding" ? "coral" : d.role === "medical" ? "teal" : "blue"}>
                            {d.role}
                          </MedBadge>
                        </td>
                        <td className="med-tabular" style={{ fontSize: "0.78rem" }}>
                          {d.campus_id ? d.campus_id.slice(0, 8) : "All campuses"}
                        </td>
                        <td>
                          <MedBadge tone={d.active ? "teal" : "neutral"}>{d.active ? "Active" : "Revoked"}</MedBadge>
                        </td>
                        <td>
                          {d.active ? (
                            <button
                              type="button"
                              className="med-btn med-btn-secondary med-btn-sm"
                              disabled={busy}
                              onClick={() => void handleSaveDesignation(d.user_id, d.role, d.campus_id ?? null, "revoke")}
                            >
                              Revoke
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
          </section>

          <form
            className="med-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isUuid(desUserId)) {
                setError(new Error("Enter a valid Staff User UUID."));
                return;
              }
              if (desCampusId.trim() && !isUuid(desCampusId)) {
                setError(new Error("Campus ID must be a valid UUID or left blank for school-wide scope."));
                return;
              }
              void handleSaveDesignation(desUserId.trim(), desRole, desCampusId.trim() || null, "grant");
            }}
          >
            <h2 className="med-card-title med-display">Grant Staff Designation</h2>
            <p className="med-card-desc">
              Only principals and school owners may grant or revoke medical, counsellor, and safeguarding designations.
            </p>
            <div className="med-field">
              <label className="med-label">Staff User UUID</label>
              <input className="med-input med-tabular" value={desUserId} onChange={(e) => setDesUserId(e.target.value)} required />
            </div>
            <div className="med-field">
              <label className="med-label">Designation Role</label>
              <select className="med-select" value={desRole} onChange={(e) => setDesRole(e.target.value as typeof desRole)}>
                <option value="medical">Medical Staff (Nurse / Doctor)</option>
                <option value="counsellor">Counsellor</option>
                <option value="safeguarding">Safeguarding Officer</option>
              </select>
            </div>
            <div className="med-field">
              <label className="med-label">Campus UUID (leave blank for all campuses)</label>
              <input className="med-input med-tabular" value={desCampusId} onChange={(e) => setDesCampusId(e.target.value)} placeholder="Optional campus UUID" />
            </div>
            <div>
              <button type="submit" className="med-btn med-btn-primary" disabled={busy}>
                Grant Designation
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {tab === "reports" ? (
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">Privacy-Suppressed Health &amp; Safety Analytics</h2>
              <p className="med-card-desc">
                Groups with fewer than 5 students are automatically suppressed as <code>&lt;5</code> to prevent re-identification.
              </p>
            </div>
            {reportData ? (
              <button
                type="button"
                className="med-btn med-btn-secondary med-btn-sm med-no-print"
                onClick={() =>
                  downloadCsv(
                    `m22-report-${reportData.report}-${reportData.from}-to-${reportData.to}.csv`,
                    ["Bucket", "Count"],
                    reportData.rows.map((r) => [r.bucket, r.count]),
                  )
                }
              >
                <Download size={14} aria-hidden />
                Export CSV
              </button>
            ) : null}
          </div>

          <form
            className="med-form-grid"
            style={{ alignItems: "end" }}
            onSubmit={(e) => {
              e.preventDefault();
              void loadReport();
            }}
          >
            <div className="med-field">
              <label className="med-label">Report</label>
              <select className="med-select" value={reportKind} onChange={(e) => setReportKind(e.target.value as typeof reportKind)}>
                <option value="visits">Clinic Visits by Outcome</option>
                <option value="incidents">Incidents by Kind &amp; Severity</option>
                <option value="immunization">Immunization Coverage</option>
                <option value="welfare">Welfare Cases by Kind &amp; Status</option>
                <option value="inventory">Inventory Batches by Status</option>
              </select>
            </div>
            <div className="med-field">
              <label className="med-label">From</label>
              <input className="med-input" type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} />
            </div>
            <div className="med-field">
              <label className="med-label">To</label>
              <input className="med-input" type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} />
            </div>
            <div>
              <button type="submit" className="med-btn med-btn-primary" disabled={busy} style={{ width: "100%" }}>
                {busy ? "Running…" : "Run Report"}
              </button>
            </div>
          </form>

          {reportData ? (
            reportData.rows.length === 0 ? (
              <MedEmptyState
                icon={<BarChart3 size={26} />}
                title="No rows for this date window"
                description={`Period ${reportData.from} to ${reportData.to} returned zero records.`}
              />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Category / Bucket</th>
                      <th>Count (Small Groups Suppressed)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.rows.map((row) => (
                      <tr key={row.bucket}>
                        <td style={{ fontWeight: 600 }}>{row.bucket}</td>
                        <td className="med-tabular">
                          {row.count === "<5" ? <MedBadge tone="gold">&lt;5 (privacy suppressed)</MedBadge> : row.count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
        </section>
      ) : null}

      {tab === "audit" ? (
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">Restricted Access Audit Trail</h2>
              <p className="med-card-desc">
                Immutable log of every read, write, disclosure, document open, and emergency access across M22.
              </p>
            </div>
            {logs.length > 0 ? (
              <button
                type="button"
                className="med-btn med-btn-secondary med-btn-sm med-no-print"
                onClick={() =>
                  downloadCsv(
                    "m22-access-audit-log.csv",
                    ["Seq", "Timestamp", "Actor", "Role", "Category", "Action", "Emergency", "Student ID"],
                    logs.map((l) => [l.seq, l.at, l.actor_user_id, l.actor_role, l.category, l.action, l.emergency ? "Yes" : "No", l.student_id ?? ""]),
                  )
                }
              >
                <Download size={14} aria-hidden />
                Export CSV
              </button>
            ) : null}
          </div>

          <form
            className="med-form-grid"
            style={{ alignItems: "end" }}
            onSubmit={(e) => {
              e.preventDefault();
              void loadAuditLogs();
            }}
          >
            <div className="med-field">
              <label className="med-label">Category</label>
              <select className="med-select" value={logCategory} onChange={(e) => setLogCategory(e.target.value)}>
                <option value="">All Categories</option>
                <option value="medical">Medical</option>
                <option value="emergency">Emergency</option>
                <option value="welfare">Welfare</option>
                <option value="safeguarding">Safeguarding</option>
                <option value="family">Family / Parent</option>
                <option value="inventory">Inventory</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="med-field" style={{ justifyContent: "flex-end" }}>
              <label className="med-checkbox-row">
                <input type="checkbox" checked={logEmergencyOnly} onChange={(e) => setLogEmergencyOnly(e.target.checked)} />
                Emergency break-glass only
              </label>
            </div>
            <div>
              <button type="submit" className="med-btn med-btn-primary" disabled={busy} style={{ width: "100%" }}>
                Filter Audit Log
              </button>
            </div>
          </form>

          {logs.length === 0 ? (
            <MedEmptyState
              icon={<FileSearch size={26} />}
              title="No audit events matched"
              description="Only principals and school owners may inspect the restricted access log."
            />
          ) : (
            <div className="med-table-wrap">
              <table className="med-table">
                <thead>
                  <tr>
                    <th>Seq / Time</th>
                    <th>Actor &amp; Role</th>
                    <th>Category</th>
                    <th>Action</th>
                    <th>Emergency</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.seq}>
                      <td className="med-tabular">
                        <strong>#{l.seq}</strong>
                        <div style={{ fontSize: "0.73rem", color: "var(--med-muted)" }}>{formatMedicalDateTime(l.at)}</div>
                      </td>
                      <td className="med-tabular">
                        <div>{l.actor_role}</div>
                        <div style={{ fontSize: "0.73rem", color: "var(--med-muted)" }}>{l.actor_user_id.slice(0, 8)}…</div>
                      </td>
                      <td>
                        <MedBadge tone={l.category === "emergency" || l.category === "safeguarding" ? "coral" : "navy"}>
                          {l.category}
                        </MedBadge>
                      </td>
                      <td className="med-tabular">{l.action}</td>
                      <td>
                        {l.emergency ? <MedBadge tone="coral">Break-Glass</MedBadge> : <MedBadge tone="neutral">Standard</MedBadge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}

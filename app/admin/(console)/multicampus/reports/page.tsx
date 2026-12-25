import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { createMulticampusService } from "@/lib/modules/multicampus/service";
import { campusStatusTone, formatMcDateTime } from "../_lib/helpers";

export const metadata: Metadata = {
  title: "Reports & Audit · Multi-Campus · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface AuditRow {
  id?: string;
  action?: string;
  actor_id?: string;
  campus_id?: string | null;
  created_at?: string;
  meta?: Record<string, unknown>;
}

interface AlertRow {
  code?: string;
  severity?: string;
  message?: string;
  campus_id?: string | null;
}

export default async function MulticampusReportsPage() {
  const ctx = await requireAdmin("/admin/multicampus/reports");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);

  const [reportRes, compRes, alertsRes, benchRes, auditRes] = await Promise.allSettled([
    mc.report(tenantCtx),
    mc.comparison(tenantCtx),
    mc.alerts(tenantCtx),
    mc.schoolBenchmark(tenantCtx, "attendance_rate_pct"),
    mc.audit(tenantCtx),
  ]);

  const report = reportRes.status === "fulfilled" ? reportRes.value : null;
  const comparison = compRes.status === "fulfilled" ? compRes.value : null;
  const alerts = alertsRes.status === "fulfilled" ? (alertsRes.value as AlertRow[]) : [];
  const benchmark = benchRes.status === "fulfilled" ? benchRes.value : null;
  const audit = auditRes.status === "fulfilled" ? (auditRes.value as AuditRow[]) : [];

  return (
    <div className="mc-stack">
      <div className="mc-grid-2">
        <section className="mc-card" aria-labelledby="mc-rep-summary">
          <h2 id="mc-rep-summary" className="mc-card-title">Campus Operational Report</h2>
          <p className="mc-card-sub">
            Scoped strictly to your authorized campuses via <span className="mc-mono">campus_report_v1</span>.
          </p>
          {report ? (
            <pre className="mc-mono">{JSON.stringify(report, null, 2)}</pre>
          ) : (
            <div className="mc-empty">Campus report unavailable for your current scope.</div>
          )}
        </section>

        <section className="mc-card" aria-labelledby="mc-rep-comp">
          <h2 id="mc-rep-comp" className="mc-card-title">Cross-Campus Comparison &amp; Benchmark</h2>
          <p className="mc-card-sub">
            Derived from <span className="mc-mono">campus_comparison_v1</span> and banded peer
            benchmark (<span className="mc-mono">attendance_rate_pct</span>).
          </p>
          {comparison ? (
            <pre className="mc-mono">{JSON.stringify(comparison, null, 2)}</pre>
          ) : (
            <div className="mc-empty">Campus comparison requires access to active campuses.</div>
          )}
          {benchmark ? (
            <div className="mc-banner mc-banner-info" role="status">
              <span className="mc-mono">Peer Benchmark: {JSON.stringify(benchmark)}</span>
            </div>
          ) : null}
        </section>
      </div>

      <section className="mc-card" aria-labelledby="mc-rep-alerts">
        <h2 id="mc-rep-alerts" className="mc-card-title">Data Quality &amp; Scope Alerts ({alerts.length})</h2>
        {alerts.length === 0 ? (
          <div className="mc-empty">No campus quality alerts active.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Code</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a, idx) => (
                  <tr key={idx}>
                    <td>
                      <span className={`mc-pill mc-pill-${campusStatusTone(a.severity)}`}>
                        {a.severity ?? "info"}
                      </span>
                    </td>
                    <td className="mc-mono">{a.code ?? "—"}</td>
                    <td>{a.message ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mc-card" aria-labelledby="mc-rep-audit">
        <h2 id="mc-rep-audit" className="mc-card-title">
          Immutable Multi-Campus Audit Log ({audit.length})
        </h2>
        <p className="mc-card-sub">
          Read-only governance trail from <span className="mc-mono">campus_audit_list_v1</span>.
        </p>
        {audit.length === 0 ? (
          <div className="mc-empty">No multi-campus audit events recorded yet.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Campus</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((ev, idx) => (
                  <tr key={ev.id ?? idx}>
                    <td>{formatMcDateTime(ev.created_at)}</td>
                    <td className="mc-mono">{ev.action ?? "—"}</td>
                    <td className="mc-mono">{ev.actor_id ? `${ev.actor_id.slice(0, 8)}…` : "—"}</td>
                    <td className="mc-mono">{ev.campus_id ? `${ev.campus_id.slice(0, 8)}…` : "school-wide"}</td>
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

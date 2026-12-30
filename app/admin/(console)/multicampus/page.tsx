import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { getCampusAccess } from "@/lib/modules/multicampus/access";
import { createMulticampusService, createTrustService } from "@/lib/modules/multicampus/service";
import { campusStatusTone, describeCampusMode } from "./_lib/helpers";

export const metadata: Metadata = {
  title: "Multi-Campus Overview · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface CampusRow {
  id: string;
  code: string;
  name: string;
  status: string;
  is_primary?: boolean;
}

export default async function MulticampusOverviewPage() {
  const ctx = await requireAdmin("/admin/multicampus");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);
  const trustSvc = createTrustService(db);

  const [accessRes, campusesRes, alertsRes, requestsRes, trustStatusRes, myTrustsRes] =
    await Promise.allSettled([
      getCampusAccess(db, ctx.tenantId, ctx.userId),
      mc.campuses(tenantCtx),
      mc.alerts(tenantCtx),
      mc.requests(tenantCtx, "pending"),
      mc.trustStatus(tenantCtx),
      trustSvc.mine(ctx.userId),
    ]);

  const access = accessRes.status === "fulfilled" ? accessRes.value : null;
  const modeInfo = access ? describeCampusMode(access) : null;
  const campuses = campusesRes.status === "fulfilled" ? (campusesRes.value as CampusRow[]) : [];
  const alerts = alertsRes.status === "fulfilled" ? alertsRes.value : [];
  const pendingRequests = requestsRes.status === "fulfilled" ? requestsRes.value : [];
  const trustStatus =
    trustStatusRes.status === "fulfilled"
      ? (trustStatusRes.value as Record<string, unknown> | null)
      : null;
  const myTrusts = myTrustsRes.status === "fulfilled" ? myTrustsRes.value : [];

  const activeCampuses = campuses.filter((c) => c.status === "active").length;

  return (
    <div className="mc-stack">
      <div className="mc-grid-4">
        <div className="mc-kpi mc-kpi-navy">
          <div className="mc-kpi-label">Visible Campuses</div>
          <div className="mc-kpi-val">{campuses.length}</div>
          <div className="mc-kpi-hint">{activeCampuses} active in your authorized scope</div>
        </div>
        <div className="mc-kpi mc-kpi-gold">
          <div className="mc-kpi-label">Pending Requests</div>
          <div className="mc-kpi-val">{pendingRequests.length}</div>
          <div className="mc-kpi-hint">Transfers, reassignments &amp; closures</div>
        </div>
        <div className="mc-kpi mc-kpi-coral">
          <div className="mc-kpi-label">Quality Alerts</div>
          <div className="mc-kpi-val">{alerts.length}</div>
          <div className="mc-kpi-hint">Unresolved codes &amp; scope anomalies</div>
        </div>
        <div className="mc-kpi mc-kpi-teal">
          <div className="mc-kpi-label">Trust Memberships</div>
          <div className="mc-kpi-val">{myTrusts.length}</div>
          <div className="mc-kpi-hint">
            School link: {String(trustStatus?.status ?? "unlinked")}
          </div>
        </div>
      </div>

      <section className="mc-card" aria-labelledby="mc-scope-heading">
        <div className="mc-card-head">
          <div>
            <h2 id="mc-scope-heading" className="mc-card-title">
              Your Live Campus Scope Authority
            </h2>
            <p className="mc-card-sub">
              Evaluated server-side on every request via <span className="mc-mono">campus_access_v1</span>.
              Client-supplied tenant or campus headers are never trusted.
            </p>
          </div>
          {modeInfo ? <span className={`mc-pill mc-pill-${modeInfo.tone}`}>{modeInfo.label}</span> : null}
        </div>
        {modeInfo ? <p className="mc-muted">{modeInfo.explanation}</p> : null}
        {access && access.suspended_ids.length > 0 ? (
          <div className="mc-banner mc-banner-warn" role="status">
            <span>
              {access.suspended_ids.length} assigned campus(es) are suspended: read-only access
              applies and write actions are blocked by backend RLS.
            </span>
          </div>
        ) : null}
      </section>

      <section className="mc-card" aria-labelledby="mc-campuses-snap">
        <div className="mc-card-head">
          <div>
            <h2 id="mc-campuses-snap" className="mc-card-title">
              Campuses in Your Authorized Scope
            </h2>
            <p className="mc-card-sub">Only campuses permitted by your membership appear below.</p>
          </div>
          <Link href="/admin/multicampus/campuses" className="mc-btn mc-btn-secondary mc-btn-sm">
            Manage Campuses
          </Link>
        </div>
        {campuses.length === 0 ? (
          <div className="mc-empty">
            No campuses are visible in your current scope (either none created yet, or your campus
            scope is unassigned/unresolved).
          </div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Campus Name</th>
                  <th>Status</th>
                  <th>Primary</th>
                </tr>
              </thead>
              <tbody>
                {campuses.map((c) => (
                  <tr key={c.id}>
                    <td className="mc-mono">{c.code}</td>
                    <td><strong>{c.name}</strong></td>
                    <td>
                      <span className={`mc-pill mc-pill-${campusStatusTone(c.status)}`}>
                        {c.status}
                      </span>
                    </td>
                    <td>{c.is_primary ? <span className="mc-pill mc-pill-gold">Primary</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mc-card" aria-labelledby="mc-nav-cards">
        <h2 id="mc-nav-cards" className="mc-card-title">Multi-Campus &amp; Trust Workspaces</h2>
        <div className="mc-grid-3">
          <Link href="/admin/multicampus/campuses" className="mc-link-card">
            <span className="mc-link-card-title">Campus Directory &amp; Aliases</span>
            <span className="mc-link-card-desc">
              Create/update campuses, manage status transitions, set primary campus, and map legacy
              campus codes.
            </span>
          </Link>
          <Link href="/admin/multicampus/scopes" className="mc-link-card">
            <span className="mc-link-card-title">Staff Scopes &amp; Student Placements</span>
            <span className="mc-link-card-desc">
              Assign or clear staff campus scopes, resolve unmapped legacy scopes, and place
              students into campuses.
            </span>
          </Link>
          <Link href="/admin/multicampus/governance" className="mc-link-card">
            <span className="mc-link-card-title">Cross-Campus Change Requests</span>
            <span className="mc-link-card-desc">
              Submit and decide staff reassignments, student transfers, campus closures, and strict
              scoping toggles.
            </span>
          </Link>
          <Link href="/admin/multicampus/trust" className="mc-link-card">
            <span className="mc-link-card-title">Trust Link, Grants &amp; Benchmarking</span>
            <span className="mc-link-card-desc">
              Manage bilateral school–trust links, time-boxed aggregate grants (zero student PII),
              and trust oversight.
            </span>
          </Link>
          <Link href="/admin/multicampus/reports" className="mc-link-card">
            <span className="mc-link-card-title">Campus Reports &amp; Audit Trail</span>
            <span className="mc-link-card-desc">
              Review campus comparison metrics, quality alerts, peer benchmarks, and immutable
              governance audit logs.
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { MIN_GROUP_SIZE_FLOOR, TRUST_LEVELS } from "@/lib/modules/multicampus/contract";
import { createMulticampusService, createTrustService } from "@/lib/modules/multicampus/service";
import {
  createTrustGrantAction,
  createTrustRequestAction,
  decideTrustLinkAction,
  decideTrustRequestAction,
  proposeTrustSchoolAction,
  revokeTrustGrantAction,
  setBenchmarkOptInAction,
  setTrustMemberAction,
  unlinkTrustAction,
} from "../actions";
import { McActionForm } from "../_components/McForm";
import {
  campusStatusTone,
  formatMcDateTime,
  isAggregateTrustReportSafe,
} from "../_lib/helpers";

export const metadata: Metadata = {
  title: "Trust Governance & Grants · Multi-Campus · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface TrustMembershipRow {
  trust_id: string;
  trust_name?: string;
  role: string;
  status: string;
}

interface TrustAccessEvent {
  id?: string;
  action?: string;
  trust_user_id?: string;
  outcome?: string;
  created_at?: string;
}

interface TrustReportData {
  schools?: { tenant_id: string; suppressed: boolean; students?: number; level?: string }[];
  suppressed_schools?: number;
  totals?: Record<string, number>;
  min_group_size?: number;
}

export default async function MulticampusTrustPage() {
  const ctx = await requireAdmin("/admin/multicampus/trust");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);
  const trustSvc = createTrustService(db);

  const [statusRes, accessLogRes, myTrustsRes] = await Promise.allSettled([
    mc.trustStatus(tenantCtx),
    mc.trustAccessLog(tenantCtx),
    trustSvc.mine(ctx.userId),
  ]);

  const trustStatus =
    statusRes.status === "fulfilled"
      ? (statusRes.value as Record<string, unknown> | null)
      : null;
  const accessLog =
    accessLogRes.status === "fulfilled" ? (accessLogRes.value as TrustAccessEvent[]) : [];
  const myTrusts =
    myTrustsRes.status === "fulfilled" ? (myTrustsRes.value as TrustMembershipRow[]) : [];

  const primaryTrust = myTrusts.find((t) => t.status === "active") ?? null;
  let trustOverview: Record<string, unknown> | null = null;
  let trustReport: TrustReportData | null = null;
  if (primaryTrust) {
    const [ovRes, repRes] = await Promise.allSettled([
      trustSvc.overview(ctx.userId, primaryTrust.trust_id),
      trustSvc.report(ctx.userId, primaryTrust.trust_id),
    ]);
    if (ovRes.status === "fulfilled") trustOverview = ovRes.value as Record<string, unknown>;
    if (repRes.status === "fulfilled") trustReport = repRes.value as TrustReportData;
  }

  const reportSafe = trustReport ? isAggregateTrustReportSafe(trustReport) : true;

  return (
    <div className="mc-stack">
      <div className="mc-banner mc-banner-info" role="status">
        <span>
          <strong>Strict School Ownership &amp; Privacy Boundary:</strong> Being a trust member
          never opens school records automatically. Every school controls its own bilateral trust
          link and time-boxed aggregate grants (<span className="mc-mono">school_summary</span> /{" "}
          <span className="mc-mono">campus_summary</span>). Trust reports enforce complementary
          suppression (minimum cell size &ge; {MIN_GROUP_SIZE_FLOOR}) and never expose individual
          student records.
        </span>
      </div>

      {/* PART 1: SCHOOL-SIDE TRUST GOVERNANCE */}
      <section className="mc-card" aria-labelledby="mc-school-trust">
        <div className="mc-card-head">
          <div>
            <h2 id="mc-school-trust" className="mc-card-title">
              School-Side Trust Link &amp; Consent ({ctx.tenantName})
            </h2>
            <p className="mc-card-sub">
              Only a school-wide principal can accept/reject a trust proposal, unlink, or issue
              aggregate reporting grants.
            </p>
          </div>
          <span className={`mc-pill mc-pill-${campusStatusTone(String(trustStatus?.status ?? "unlinked"))}`}>
            {String(trustStatus?.status ?? "unlinked")}
          </span>
        </div>

        <div className="mc-row">
          {String(trustStatus?.status ?? "") === "proposed" ? (
            <>
              <McActionForm action={decideTrustLinkAction} submitLabel="Accept trust proposal" buttonClassName="mc-btn mc-btn-primary mc-btn-sm" resetOnSuccess={false} className="mc-row">
                <input type="hidden" name="accept" value="true" />
              </McActionForm>
              <McActionForm action={decideTrustLinkAction} submitLabel="Reject proposal" buttonClassName="mc-btn mc-btn-danger mc-btn-sm" resetOnSuccess={false} className="mc-row">
                <input type="hidden" name="accept" value="false" />
              </McActionForm>
            </>
          ) : null}
          {String(trustStatus?.status ?? "") === "active" ? (
            <McActionForm action={unlinkTrustAction} submitLabel="Unlink school from trust" buttonClassName="mc-btn mc-btn-danger mc-btn-sm" resetOnSuccess={false} className="mc-row" />
          ) : null}
          <McActionForm action={setBenchmarkOptInAction} submitLabel="Enable peer benchmarking" buttonClassName="mc-btn mc-btn-secondary mc-btn-sm" resetOnSuccess={false} className="mc-row">
            <input type="hidden" name="enabled" value="true" />
          </McActionForm>
          <McActionForm action={setBenchmarkOptInAction} submitLabel="Disable peer benchmarking" buttonClassName="mc-btn mc-btn-secondary mc-btn-sm" resetOnSuccess={false} className="mc-row">
            <input type="hidden" name="enabled" value="false" />
          </McActionForm>
        </div>
      </section>

      <div className="mc-grid-2">
        <section className="mc-card" aria-labelledby="mc-grant-create">
          <h2 id="mc-grant-create" className="mc-card-title">Issue Time-Boxed Trust Access Grant</h2>
          <p className="mc-card-sub">School-controlled, aggregate-only reporting grant with mandatory expiry.</p>
          <McActionForm action={createTrustGrantAction} submitLabel="Issue trust grant">
            <div className="mc-form-grid">
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-tg-mem">Trust Membership UUID</label>
                <input id="mc-tg-mem" name="trust_membership_id" className="mc-input mc-mono" required />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tg-lvl">Aggregate level</label>
                <select id="mc-tg-lvl" name="level" className="mc-select">
                  {TRUST_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tg-exp">Expires at</label>
                <input id="mc-tg-exp" name="expires_at" type="datetime-local" className="mc-input" required />
              </div>
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-tg-cids">Campus UUIDs (optional, comma-separated)</label>
                <input id="mc-tg-cids" name="campus_ids" className="mc-input mc-mono" placeholder="Leave blank for all campuses" />
              </div>
            </div>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-grant-revoke">
          <h2 id="mc-grant-revoke" className="mc-card-title">Revoke Trust Access Grant</h2>
          <p className="mc-card-sub">Revocation takes effect immediately on the very next database call.</p>
          <McActionForm action={revokeTrustGrantAction} submitLabel="Revoke grant" buttonClassName="mc-btn mc-btn-danger">
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-tg-rev">Grant UUID</label>
              <input id="mc-tg-rev" name="grant_id" className="mc-input mc-mono" required />
            </div>
          </McActionForm>
        </section>
      </div>

      <section className="mc-card" aria-labelledby="mc-trust-trail">
        <h2 id="mc-trust-trail" className="mc-card-title">
          School-Visible Trust Access Trail ({accessLog.length})
        </h2>
        <p className="mc-card-sub">
          Every authorized read and every refused attempt by trust personnel on {ctx.tenantName} is
          recorded below.
        </p>
        {accessLog.length === 0 ? (
          <div className="mc-empty">No trust access events recorded for this school yet.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Outcome</th>
                  <th>Trust Actor</th>
                </tr>
              </thead>
              <tbody>
                {accessLog.map((ev, idx) => (
                  <tr key={ev.id ?? idx}>
                    <td>{formatMcDateTime(ev.created_at)}</td>
                    <td className="mc-mono">{ev.action ?? "trust.read"}</td>
                    <td>
                      <span className={`mc-pill mc-pill-${campusStatusTone(ev.outcome)}`}>
                        {ev.outcome ?? "recorded"}
                      </span>
                    </td>
                    <td className="mc-mono">{ev.trust_user_id ? `${ev.trust_user_id.slice(0, 8)}…` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* PART 2: TRUST-SIDE COMMAND VIEW (ONLY IF CALLER IS AN ACTIVE TRUST MEMBER) */}
      {primaryTrust ? (
        <section className="mc-card" aria-labelledby="mc-trust-hq">
          <div className="mc-card-head">
            <div>
              <h2 id="mc-trust-hq" className="mc-card-title">
                Trust Oversight: {primaryTrust.trust_name ?? primaryTrust.trust_id.slice(0, 8)}
              </h2>
              <p className="mc-card-sub">
                Your Trust Role: <strong>{primaryTrust.role}</strong> · Aggregate-only reporting
                (min cell size: {trustReport?.min_group_size ?? MIN_GROUP_SIZE_FLOOR}).
              </p>
            </div>
            <span className="mc-pill mc-pill-gold">{primaryTrust.role}</span>
          </div>

          {!reportSafe ? (
            <div className="mc-banner mc-banner-danger" role="alert">
              <span>Report blocked by client privacy boundary guard: unexpected non-aggregate payload.</span>
            </div>
          ) : trustReport ? (
            <div className="mc-stack">
              <div className="mc-row">
                <span className="mc-pill mc-pill-navy">
                  Granted Schools: {trustReport.schools?.length ?? 0}
                </span>
                <span className="mc-pill mc-pill-amber">
                  Suppressed Schools: {trustReport.suppressed_schools ?? 0}
                </span>
                <span className="mc-pill mc-pill-teal">
                  Total Students (Aggregate): {trustReport.totals?.students ?? 0}
                </span>
              </div>
              {trustOverview ? (
                <div className="mc-muted">
                  Trust overview role: <span className="mc-mono">{String(trustOverview.role ?? primaryTrust.role)}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mc-empty">No active school grants available for this trust yet.</div>
          )}

          <div className="mc-grid-2">
            <McActionForm action={proposeTrustSchoolAction} submitLabel="Propose school link" buttonClassName="mc-btn mc-btn-secondary">
              <input type="hidden" name="trust_id" value={primaryTrust.trust_id} />
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tp-tid">School Tenant UUID to propose</label>
                <input id="mc-tp-tid" name="tenant_id" className="mc-input mc-mono" required />
              </div>
            </McActionForm>

            <McActionForm action={setTrustMemberAction} submitLabel="Save trust member" buttonClassName="mc-btn mc-btn-secondary">
              <input type="hidden" name="trust_id" value={primaryTrust.trust_id} />
              <div className="mc-form-grid">
                <div className="mc-field">
                  <label className="mc-label" htmlFor="mc-tm-uid">User UUID</label>
                  <input id="mc-tm-uid" name="user_id" className="mc-input mc-mono" required />
                </div>
                <div className="mc-field">
                  <label className="mc-label" htmlFor="mc-tm-role">Trust role</label>
                  <select id="mc-tm-role" name="role" className="mc-select">
                    <option value="trust_analyst">trust_analyst</option>
                    <option value="trust_admin">trust_admin</option>
                  </select>
                </div>
              </div>
            </McActionForm>

            <McActionForm action={createTrustRequestAction} submitLabel="Submit privacy policy request" buttonClassName="mc-btn mc-btn-secondary">
              <input type="hidden" name="trust_id" value={primaryTrust.trust_id} />
              <input type="hidden" name="kind" value="privacy_policy" />
              <div className="mc-form-grid">
                <div className="mc-field">
                  <label className="mc-label" htmlFor="mc-trp-min">Min cell size (&ge; 5)</label>
                  <input id="mc-trp-min" name="min_cell_size" type="number" min={5} max={1000} defaultValue={5} className="mc-input" required />
                </div>
                <div className="mc-field">
                  <label className="mc-label" htmlFor="mc-trp-vis">Peer benchmark visible</label>
                  <select id="mc-trp-vis" name="peer_benchmark_visible" className="mc-select">
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </div>
              </div>
            </McActionForm>

            <McActionForm action={decideTrustRequestAction} submitLabel="Approve trust request" buttonClassName="mc-btn mc-btn-primary">
              <input type="hidden" name="trust_id" value={primaryTrust.trust_id} />
              <input type="hidden" name="approve" value="true" />
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tdr-id">Trust Request UUID</label>
                <input id="mc-tdr-id" name="request_id" className="mc-input mc-mono" required />
              </div>
            </McActionForm>
          </div>
        </section>
      ) : null}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck } from "lucide-react";
import {
  iamApi,
  IamApiError,
  type IamInactiveResponse,
  type IamMeResponse,
  type IamMemberListResponse,
  type IamPolicy,
  type IamReviewSummary,
  type IamAccessRequestRow,
} from "../_lib/api";
import {
  formatIamDate,
  IamBanner,
  IamErrorNotice,
  IamKpi,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";

export function IamOverviewClient({
  actorUserId,
  tenantName,
}: {
  actorUserId: string;
  tenantName: string;
}) {
  const [me, setMe] = useState<IamMeResponse | null>(null);
  const [members, setMembers] = useState<IamMemberListResponse | null>(null);
  const [requests, setRequests] = useState<IamAccessRequestRow[] | null>(null);
  const [reviews, setReviews] = useState<IamReviewSummary[] | null>(null);
  const [inactive, setInactive] = useState<IamInactiveResponse | null>(null);
  const [policy, setPolicy] = useState<IamPolicy | null>(null);
  const [restrictedAdmin, setRestrictedAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRestrictedAdmin(false);
    try {
      const meData = await iamApi.me();
      setMe(meData);
      const settled = await Promise.allSettled([
        iamApi.listMembers({ limit: 5 }),
        iamApi.listRequests({ status: "pending" }),
        iamApi.listReviews(),
        iamApi.listInactive(),
        iamApi.getPolicy(),
      ]);
      const any403 = settled.some(
        (r) => r.status === "rejected" && r.reason instanceof IamApiError && r.reason.status === 403,
      );
      setRestrictedAdmin(any403);
      if (settled[0].status === "fulfilled") setMembers(settled[0].value);
      if (settled[1].status === "fulfilled") setRequests(settled[1].value);
      if (settled[2].status === "fulfilled") setReviews(settled[2].value);
      if (settled[3].status === "fulfilled") setInactive(settled[3].value);
      if (settled[4].status === "fulfilled") setPolicy(settled[4].value);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const openReviews = (reviews ?? []).filter((r) => r.status === "open").length;
  const pendingReqs = (requests ?? []).length;
  const inactiveCount = inactive?.items.length ?? 0;

  return (
    <div className="iam-stack">
      <div className="iam-between">
        <div className="iam-muted">
          Signed-in principal/staff context for <strong>{tenantName}</strong> (User ID:{" "}
          <span className="iam-mono">{actorUserId.slice(0, 8)}…</span>)
        </div>
        <button
          type="button"
          className="iam-btn iam-btn-secondary iam-btn-sm"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden />
          <span>{loading ? "Refreshing…" : "Refresh posture"}</span>
        </button>
      </div>

      <IamErrorNotice error={error} onRetry={() => void load()} />

      <IamBanner tone="info" title="Sensitive-module isolation boundary">
        IAM governs school memberships, roles, campus scopes, and temporary grants. Restricted
        safeguarding cases (M34) and clinical/welfare records (M22) enforce dedicated break-glass
        and duty checks independent of general IAM administration.
      </IamBanner>

      {restrictedAdmin ? (
        <IamPermissionDenied
          area="School-wide IAM administration metrics"
          detail="Some IAM administrative feeds returned 403 for your role or campus scope. Your own effective access summary and self-service access requests remain available below."
        />
      ) : null}

      <div className="iam-grid-4">
        <IamKpi
          label="Directory Identities"
          value={members ? members.total : loading ? "…" : "—"}
          hint="Active, invited & suspended school memberships"
          tone="navy"
        />
        <IamKpi
          label="Pending Requests"
          value={requests ? pendingReqs : loading ? "…" : "—"}
          hint="Maker-checker approval queue"
          tone="gold"
        />
        <IamKpi
          label="Open Access Reviews"
          value={reviews ? openReviews : loading ? "…" : "—"}
          hint={policy ? `Policy cadence: every ${policy.review_interval_days}d` : "Periodic attestation"}
          tone="teal"
        />
        <IamKpi
          label="Inactive Accounts"
          value={inactive ? inactiveCount : loading ? "…" : "—"}
          hint={inactive ? `Threshold: ${inactive.days} days inactive` : "Dormant accounts"}
          tone={inactiveCount > 0 ? "coral" : "blue"}
        />
      </div>

      <div className="iam-grid-2">
        <section className="iam-card" aria-labelledby="iam-me-heading">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-me-heading" className="iam-card-title">
                Your Authoritative Session Posture
              </h2>
              <p className="iam-card-sub">
                Live server resolution from <span className="iam-mono">/api/v1/iam/me</span>
              </p>
            </div>
            <ShieldCheck size={18} aria-hidden />
          </div>
          {me?.current ? (
            <div className="iam-stack">
              <div className="iam-row">
                <IamPill tone="navy">Role: {me.current.role}</IamPill>
                {me.current.designation ? (
                  <IamPill tone="gold">Designation: {me.current.designation}</IamPill>
                ) : null}
                <IamPill tone={statusTone(me.current.status)}>{me.current.status ?? "active"}</IamPill>
                <IamPill tone={me.current.mfa_required ? "amber" : "neutral"}>
                  MFA: {me.current.mfa_required ? "Required by policy" : "Optional"}
                </IamPill>
              </div>
              <div className="iam-muted">
                <strong>Campus scope:</strong>{" "}
                {me.current.campus_scope?.mode ?? "school_wide"}
                {me.current.campus_scope?.campus_ids?.length
                  ? ` (${me.current.campus_scope.campus_ids.length} campus IDs)`
                  : ""}
              </div>
              <div className="iam-row">
                <span className="iam-muted">Extra roles:</span>
                {me.current.extra_roles?.length ? (
                  me.current.extra_roles.map((r) => (
                    <IamPill key={r} tone="blue">
                      {r}
                    </IamPill>
                  ))
                ) : (
                  <span className="iam-muted">None</span>
                )}
              </div>
              <div className="iam-row">
                <span className="iam-muted">Active temporary grants:</span>
                {me.current.grants?.length ? (
                  me.current.grants.map((g) => (
                    <IamPill key={g} tone="teal">
                      {g}
                    </IamPill>
                  ))
                ) : (
                  <span className="iam-muted">None</span>
                )}
              </div>
              {me.trusts?.length ? (
                <div className="iam-stack">
                  <div className="iam-label">Trust / HQ Memberships</div>
                  <div className="iam-row">
                    {me.trusts.map((t) => (
                      <IamPill key={t.trust_id} tone="gold">
                        {t.trust_name ?? t.trust_id.slice(0, 8)} · {t.role} ({t.status})
                      </IamPill>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="iam-empty">{loading ? "Loading session posture…" : "No active IAM context returned."}</div>
          )}
        </section>

        <section className="iam-card" aria-labelledby="iam-policy-heading">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-policy-heading" className="iam-card-title">
                School Security &amp; Governance Policy
              </h2>
              <p className="iam-card-sub">
                Enforced thresholds from <span className="iam-mono">/api/v1/iam/policy</span>
              </p>
            </div>
            {policy ? <IamPill tone="navy">v{policy.version}</IamPill> : null}
          </div>
          {policy ? (
            <div className="iam-stack">
              <div className="iam-row">
                <span className="iam-muted">MFA-enforced roles:</span>
                {policy.mfa_required_roles.length ? (
                  policy.mfa_required_roles.map((r) => (
                    <IamPill key={r} tone="amber">
                      {r}
                    </IamPill>
                  ))
                ) : (
                  <span className="iam-muted">None configured</span>
                )}
              </div>
              <div className="iam-muted">
                Inactivity threshold: <strong>{policy.inactive_days} days</strong> · Max temporary
                grant: <strong>{policy.max_grant_days} days</strong> · Review interval:{" "}
                <strong>{policy.review_interval_days} days</strong>
              </div>
              <div className="iam-muted">Last updated: {formatIamDate(policy.updated_at)}</div>
              <div>
                <Link href="/admin/iam/security" className="iam-btn iam-btn-secondary iam-btn-sm">
                  Manage Policy, MFA &amp; Audit Log
                </Link>
              </div>
            </div>
          ) : (
            <div className="iam-empty">
              {loading ? "Loading policy…" : "Policy details unavailable for your current scope."}
            </div>
          )}
        </section>
      </div>

      <section className="iam-card" aria-labelledby="iam-workspaces-heading">
        <h2 id="iam-workspaces-heading" className="iam-card-title">
          IAM Operational Workspaces
        </h2>
        <div className="iam-grid-3">
          <Link href="/admin/iam/members" className="iam-link-card">
            <span className="iam-link-card-title">Identity Directory</span>
            <span className="iam-link-card-desc">
              Search memberships by role, status, campus, or inactivity; inspect effective access
              and lifecycle history.
            </span>
          </Link>
          <Link href="/admin/iam/roles" className="iam-link-card">
            <span className="iam-link-card-title">Roles &amp; Temporary Grants</span>
            <span className="iam-link-card-desc">
              Review the authoritative RBAC permission catalogue and issue or revoke time-boxed
              permission grants.
            </span>
          </Link>
          <Link href="/admin/iam/requests" className="iam-link-card">
            <span className="iam-link-card-title">Access Requests (Maker-Checker)</span>
            <span className="iam-link-card-desc">
              Request extra roles, campus scopes, or temporary permissions; approve or reject peer
              requests with self-approval blocked.
            </span>
          </Link>
          <Link href="/admin/iam/reviews" className="iam-link-card">
            <span className="iam-link-card-title">Periodic Access Reviews</span>
            <span className="iam-link-card-desc">
              Launch school-wide attestation campaigns, record keep/suspend decisions per member,
              and close completed reviews.
            </span>
          </Link>
          <Link href="/admin/iam/security" className="iam-link-card">
            <span className="iam-link-card-title">Policy, MFA &amp; Immutable Audit</span>
            <span className="iam-link-card-desc">
              Configure MFA role mandates, inactivity and grant caps, inspect dormant accounts, and
              export formula-safe audit CSVs.
            </span>
          </Link>
          <Link href="/admin/roles" className="iam-link-card">
            <span className="iam-link-card-title">Legacy Designation View</span>
            <span className="iam-link-card-desc">
              Quick school designation narrowing screen integrated with the same server RBAC engine.
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}

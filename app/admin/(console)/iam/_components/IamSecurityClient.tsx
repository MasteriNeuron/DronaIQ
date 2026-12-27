"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import {
  iamApi,
  IamApiError,
  MANAGED_ROLES,
  toFormulaSafeCsv,
  type IamEventRow,
  type IamInactiveResponse,
  type IamPolicy,
} from "../_lib/api";
import {
  formatIamDate,
  formatIamDateTime,
  IamBanner,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";
import { istToday } from "@/lib/admin/format";

const MFA_CANDIDATE_ROLES = ["super_admin", "trustee", ...MANAGED_ROLES] as const;

export function IamSecurityClient({ actorUserId }: { actorUserId: string }) {
  const [policy, setPolicy] = useState<IamPolicy | null>(null);
  const [mfaRoles, setMfaRoles] = useState<string[]>([]);
  const [inactiveDays, setInactiveDays] = useState("90");
  const [maxGrantDays, setMaxGrantDays] = useState("30");
  const [reviewIntervalDays, setReviewIntervalDays] = useState("90");

  const [inactive, setInactive] = useState<IamInactiveResponse | null>(null);
  const [events, setEvents] = useState<IamEventRow[]>([]);
  const [evCategory, setEvCategory] = useState("");
  const [evAction, setEvAction] = useState("");
  const [evTarget, setEvTarget] = useState("");

  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const [p, inact, evs] = await Promise.all([
        iamApi.getPolicy(),
        iamApi.listInactive(),
        iamApi.listEvents({
          category: evCategory.trim() || undefined,
          action: evAction.trim() || undefined,
          target_user_id: evTarget.trim() || undefined,
          limit: 100,
        }),
      ]);
      setPolicy(p);
      setMfaRoles(p.mfa_required_roles ?? []);
      setInactiveDays(String(p.inactive_days));
      setMaxGrantDays(String(p.max_grant_days));
      setReviewIntervalDays(String(p.review_interval_days));
      setInactive(inact);
      setEvents(Array.isArray(evs) ? evs : []);
    } catch (err) {
      if (err instanceof IamApiError && err.status === 403) {
        setDenied(true);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [evCategory, evAction, evTarget]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  function toggleMfaRole(role: string) {
    setMfaRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  }

  async function onSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await iamApi.setPolicy({
        mfa_required_roles: mfaRoles,
        inactive_days: Number(inactiveDays),
        max_grant_days: Number(maxGrantDays),
        review_interval_days: Number(reviewIntervalDays),
        expected_version: policy?.version,
      });
      setPolicy(updated);
      setNotice(`Security policy updated to version ${updated.version}.`);
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function onExportAuditCsv() {
    const csv = toFormulaSafeCsv(
      ["Timestamp", "Category", "Action", "Actor Role", "Actor User ID", "Target User ID", "Reason"],
      events.map((ev) => [
        ev.created_at ?? "",
        ev.category ?? "",
        ev.action,
        ev.actor_role ?? "",
        ev.actor_user_id ?? "",
        ev.target_user_id ?? "",
        ev.reason ?? "",
      ]),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dronaiq-iam-audit-${istToday()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (denied) {
    return <IamPermissionDenied area="Security Policy, MFA & Audit Log" />;
  }

  return (
    <div className="iam-stack">
      <IamErrorNotice error={error} onRetry={() => void load()} />
      {notice ? <IamBanner tone="success">{notice}</IamBanner> : null}

      <div className="iam-grid-2">
        <section className="iam-card" aria-labelledby="iam-sec-policy">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-sec-policy" className="iam-card-title">
                MFA &amp; Governance Thresholds
              </h2>
              <p className="iam-card-sub">
                Optimistic version locking (<span className="iam-mono">expected_version</span>)
                prevents conflicting policy overwrites.
              </p>
            </div>
            {policy ? <IamPill tone="navy">v{policy.version}</IamPill> : null}
          </div>

          <form className="iam-stack" onSubmit={onSavePolicy}>
            <fieldset className="iam-stack">
              <legend className="iam-label">Roles requiring MFA (AAL2)</legend>
              <div className="iam-check-grid">
                {MFA_CANDIDATE_ROLES.map((role) => (
                  <label key={role} className="iam-check-pill">
                    <input
                      type="checkbox"
                      checked={mfaRoles.includes(role)}
                      onChange={() => toggleMfaRole(role)}
                      disabled={busy}
                    />
                    <span>{role}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="iam-form-grid">
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-p-inact">
                  Inactivity threshold (14–730d)
                </label>
                <input
                  id="iam-p-inact"
                  type="number"
                  min={14}
                  max={730}
                  required
                  className="iam-input"
                  value={inactiveDays}
                  onChange={(e) => setInactiveDays(e.target.value)}
                />
              </div>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-p-grant">
                  Max grant duration (1–90d)
                </label>
                <input
                  id="iam-p-grant"
                  type="number"
                  min={1}
                  max={90}
                  required
                  className="iam-input"
                  value={maxGrantDays}
                  onChange={(e) => setMaxGrantDays(e.target.value)}
                />
              </div>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-p-rev">
                  Review cadence (30–730d)
                </label>
                <input
                  id="iam-p-rev"
                  type="number"
                  min={30}
                  max={730}
                  required
                  className="iam-input"
                  value={reviewIntervalDays}
                  onChange={(e) => setReviewIntervalDays(e.target.value)}
                />
              </div>
            </div>

            <div className="iam-between">
              <span className="iam-muted">
                Actor: <span className="iam-mono">{actorUserId.slice(0, 8)}…</span>
              </span>
              <button type="submit" className="iam-btn iam-btn-primary" disabled={busy || loading}>
                Save policy
              </button>
            </div>
          </form>
        </section>

        <section className="iam-card" aria-labelledby="iam-sec-inactive">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-sec-inactive" className="iam-card-title">
                Dormant / Inactive Accounts
              </h2>
              <p className="iam-card-sub">
                Accounts inactive for &ge; {inactive?.days ?? inactiveDays} days.
              </p>
            </div>
            <IamPill tone={inactive?.items.length ? "coral" : "teal"}>
              {inactive?.items.length ?? 0} flagged
            </IamPill>
          </div>
          {!inactive || inactive.items.length === 0 ? (
            <div className="iam-empty">
              {loading ? "Checking dormant accounts…" : "No inactive accounts detected."}
            </div>
          ) : (
            <div className="iam-table-wrap">
              <table className="iam-table">
                <thead>
                  <tr>
                    <th>Identity</th>
                    <th>Role</th>
                    <th>Last Active</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {inactive.items.map((m) => (
                    <tr key={m.membership_id}>
                      <td>{m.person?.name ?? m.user_id.slice(0, 8)}</td>
                      <td>
                        <IamPill tone="navy">{m.role}</IamPill>
                      </td>
                      <td>{formatIamDate(m.last_active_at)}</td>
                      <td>
                        <Link
                          href={`/admin/iam/members/${encodeURIComponent(m.membership_id)}`}
                          className="iam-btn iam-btn-secondary iam-btn-sm"
                        >
                          Review
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="iam-card" aria-labelledby="iam-sec-audit">
        <div className="iam-card-head">
          <div>
            <h2 id="iam-sec-audit" className="iam-card-title">
              Immutable IAM Audit Stream
            </h2>
            <p className="iam-card-sub">
              Read-only event log from <span className="iam-mono">/api/v1/iam/events</span>.
              Credentials and secrets are scrubbed server-side.
            </p>
          </div>
          <button
            type="button"
            className="iam-btn iam-btn-secondary iam-btn-sm"
            onClick={onExportAuditCsv}
            disabled={events.length === 0}
          >
            <Download size={14} aria-hidden />
            <span>Export CSV (formula-safe)</span>
          </button>
        </div>

        <form
          className="iam-form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-ev-cat">
              Category
            </label>
            <input
              id="iam-ev-cat"
              className="iam-input"
              value={evCategory}
              onChange={(e) => setEvCategory(e.target.value)}
              placeholder="e.g. role, policy, review"
            />
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-ev-act">
              Action
            </label>
            <input
              id="iam-ev-act"
              className="iam-input"
              value={evAction}
              onChange={(e) => setEvAction(e.target.value)}
              placeholder="e.g. member.status"
            />
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-ev-tgt">
              Target user UUID
            </label>
            <input
              id="iam-ev-tgt"
              className="iam-input iam-mono"
              value={evTarget}
              onChange={(e) => setEvTarget(e.target.value)}
              placeholder="Optional UUID"
            />
          </div>
          <div className="iam-field">
            <button type="submit" className="iam-btn iam-btn-primary" disabled={loading}>
              Filter audit log
            </button>
          </div>
        </form>

        {events.length === 0 ? (
          <div className="iam-empty">
            {loading ? "Loading audit events…" : "No audit events matched your filter."}
          </div>
        ) : (
          <div className="iam-table-wrap">
            <table className="iam-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Category</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev, idx) => (
                  <tr key={ev.id ?? idx}>
                    <td>{formatIamDateTime(ev.created_at)}</td>
                    <td>
                      <IamPill tone={statusTone(ev.category)}>{ev.category ?? "iam"}</IamPill>
                    </td>
                    <td className="iam-mono">{ev.action}</td>
                    <td>{ev.actor_role ?? ev.actor_user_id?.slice(0, 8) ?? "—"}</td>
                    <td>{ev.reason ?? "—"}</td>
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
